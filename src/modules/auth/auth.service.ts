import { consentRecord } from '@/common/legal/legal-consent';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { IsNull, Repository } from 'typeorm';
import { parseDurationToMs } from '@/common/utils/duration.util';
import { Configuration } from '@/config/configuration';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthTokensDto } from '@/modules/auth/dto/auth-tokens.dto';
import { LoginDto } from '@/modules/auth/dto/login.dto';
import { RegisterDto } from '@/modules/auth/dto/register.dto';
import { RegisterResponseDto } from '@/modules/auth/dto/register-response.dto';
import { RefreshToken } from '@/modules/auth/entities/refresh-token.entity';
import { JwtPayload } from '@/modules/auth/types/jwt-payload.interface';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { User } from '@/modules/users/entities/user.entity';
import { SELF_REGISTERABLE_ROLES } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';

const BCRYPT_SALT_ROUNDS = 10;

interface RefreshTokenPayload extends JwtPayload {
  jti: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly auditLogService: AuditLogService,
    private readonly otpService: OtpService,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
  ) {}

  async register(dto: RegisterDto, ipAddress?: string): Promise<RegisterResponseDto> {
    if (!SELF_REGISTERABLE_ROLES.includes(dto.role)) {
      throw new BadRequestException(
        `Role "${dto.role}" cannot be self-registered; it is provisioned separately`,
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      ...consentRecord(),
      email: dto.email,
      phone: dto.phone,
      passwordHash,
      fullName: dto.fullName,
      role: dto.role,
      bloodGroup: dto.bloodGroup,
    });

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.register',
      entityName: 'User',
      entityId: user.id,
      ipAddress,
    });

    await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);

    return {
      email: user.email,
      message: 'Registration successful. An OTP has been sent to your email.',
    };
  }

  async verifyEmail(email: string, code: string): Promise<AuthTokensDto> {
    await this.otpService.verifyOtp(email, code, OtpPurpose.EMAIL_VERIFICATION);

    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new BadRequestException('No account found for this email');
    }

    await this.usersService.markEmailVerified(user.id);
    const current = await this.usersService.findById(user.id);
    this.assertAccountUsable(current.status);

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.email_verified',
      entityName: 'User',
      entityId: user.id,
    });

    return this.issueTokens(current);
  }

  async login(dto: LoginDto, ipAddress?: string): Promise<AuthTokensDto> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status === UserStatus.PENDING_VERIFICATION) {
      throw new ForbiddenException('Please verify your email before signing in');
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.BLOCKED) {
      throw new ForbiddenException('This account is not permitted to sign in');
    }

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.login',
      entityName: 'User',
      entityId: user.id,
      ipAddress,
    });

    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthTokensDto> {
    const payload = await this.verifyRefreshToken(refreshToken);

    const storedToken = await this.refreshTokenRepository.findOne({
      where: { id: payload.jti },
    });

    if (
      !storedToken ||
      storedToken.userId !== payload.sub ||
      storedToken.revokedAt !== null ||
      storedToken.expiresAt.getTime() < Date.now()
    ) {
      throw new UnauthorizedException('Refresh token is invalid or has expired');
    }

    // Check the account before rotating the token, so a suspended user cannot mint new tokens.
    const user = await this.usersService.findById(payload.sub);
    this.assertAccountUsable(user.status);

    // Claim the token atomically: of two concurrent refreshes using the same token, only one may succeed.
    const claimed = await this.refreshTokenRepository.update(
      { id: storedToken.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (!claimed.affected) {
      throw new UnauthorizedException('Refresh token is invalid or has expired');
    }
    return this.issueTokens(user);
  }

  /** Suspended and blocked accounts may not sign in, verify, or refresh tokens. */
  private assertAccountUsable(status: UserStatus): void {
    if (status === UserStatus.SUSPENDED || status === UserStatus.BLOCKED) {
      throw new UnauthorizedException('This account is not active. Please contact support.');
    }
  }

  async logout(refreshToken: string): Promise<void> {
    const payload = await this.verifyRefreshToken(refreshToken);
    await this.refreshTokenRepository.update(payload.jti, { revokedAt: new Date() });
  }

  private async verifyRefreshToken(refreshToken: string): Promise<RefreshTokenPayload> {
    try {
      return await this.jwtService.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.configService.get('jwt', { infer: true }).refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Refresh token is invalid or has expired');
    }
  }

  /** Public entry point for other flows (e.g. card activation) that create a user and need to log them in immediately. */
  issueTokensForUser(user: User): Promise<AuthTokensDto> {
    return this.issueTokens(user);
  }

  /**
   * Completes the "set your password" step after card activation, which
   * logs the holder in with an unusable random password rather than
   * requiring one up front  see PROJECT_PLAN.md's card-activation notes.
   * Not a general password-reset endpoint: rejects if a real password is
   * already set (that'll be its own OTP-verified flow later).
   */
  async setPassword(userId: string, password: string): Promise<void> {
    const user = await this.usersService.findById(userId);
    if (user.isPasswordSet) {
      throw new ConflictException('A password is already set for this account');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    await this.usersService.setPassword(userId, passwordHash);

    await this.auditLogService.record({
      actorUserId: userId,
      action: 'auth.password_set',
      entityName: 'User',
      entityId: userId,
    });
  }

  /**
   * Re-sends the email-verification code for an unverified account. Unknown,
   * already-verified and suspended/blocked emails return quietly (no send), so
   * this can't be used to enumerate accounts. For a genuine unverified account
   * the provider/cooldown error IS surfaced, so the person gets honest feedback
   * ("couldn't send, try again" / "please wait before requesting another code").
   */
  async resendEmailVerification(email: string, ipAddress?: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (
      !user ||
      user.isEmailVerified ||
      user.status === UserStatus.SUSPENDED ||
      user.status === UserStatus.BLOCKED
    ) {
      return;
    }
    await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);
    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.verification_resent',
      entityName: 'User',
      entityId: user.id,
      ipAddress,
    });
  }

  /**
   * Sends a password reset code if the account exists. The caller gets the same response either way,
   * so this cannot be used to find out which emails have accounts. A send failure or a cooldown is
   * logged here, never shown to the caller.
   */
  async requestPasswordReset(email: string, ipAddress?: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.BLOCKED) {
      return;
    }
    try {
      await this.otpService.requestOtp(user.email, OtpPurpose.PASSWORD_RESET);
    } catch (error) {
      // The code was not sent (cooldown or provider failure). The caller still gets the same answer.
      this.logger.warn(
        `Password reset code not sent (${error instanceof Error ? error.name : 'unknown'})`,
      );
    }
    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.password_reset_requested',
      entityName: 'User',
      entityId: user.id,
      ipAddress,
    });
  }

  /** Sets a new password with the emailed code, then signs the account out everywhere. */
  async resetPassword(email: string, code: string, newPassword: string, ipAddress?: string): Promise<void> {
    await this.otpService.verifyOtp(email, code, OtpPurpose.PASSWORD_RESET);

    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new BadRequestException('OTP is invalid or has expired');
    }
    this.assertAccountUsable(user.status);

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    await this.usersService.setPassword(user.id, passwordHash);
    // A reset is often a response to a compromised password, so existing sessions end now.
    await this.refreshTokenRepository.update(
      { userId: user.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'auth.password_reset',
      entityName: 'User',
      entityId: user.id,
      ipAddress,
    });
  }

  private async issueTokens(user: User): Promise<AuthTokensDto> {
    const jwtConfig = this.configService.get('jwt', { infer: true });
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };

    const refreshTokenEntity = await this.refreshTokenRepository.save(
      this.refreshTokenRepository.create({
        userId: user.id,
        expiresAt: new Date(Date.now() + parseDurationToMs(jwtConfig.refreshExpiresIn)),
      }),
    );

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: jwtConfig.accessSecret,
        expiresIn: jwtConfig.accessExpiresIn,
      }),
      this.jwtService.signAsync(
        { ...payload, jti: refreshTokenEntity.id },
        { secret: jwtConfig.refreshSecret, expiresIn: jwtConfig.refreshExpiresIn },
      ),
    ]);

    return { accessToken, refreshToken };
  }
}
