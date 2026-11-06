import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Configuration } from '@/config/configuration';
import { AuthenticatedUser, JwtPayload } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';

@Injectable()
export class JwtAccessStrategy extends PassportStrategy(Strategy, 'jwt-access') {
  constructor(
    configService: ConfigService<Configuration, true>,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('jwt', { infer: true }).accessSecret,
    });
  }

  /**
   * Re-reads the account on every request, so a suspension, block or role change takes effect
   * immediately rather than when the 15-minute access token expires.
   */
  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.usersService.findById(payload.sub).catch(() => null);
    if (!user || user.status === UserStatus.SUSPENDED || user.status === UserStatus.BLOCKED) {
      throw new UnauthorizedException('This account is not active');
    }
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      permissions: user.role === UserRole.STAFF ? (user.permissions ?? []) : [],
    };
  }
}
