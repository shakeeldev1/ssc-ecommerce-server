import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CreateCourierLoginDto } from '@/modules/courier/dto/courier-login.dto';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';

const BCRYPT_SALT_ROUNDS = 10;

/** What an admin sees of a courier login. The password hash never leaves the server. */
export interface CourierLoginView {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: UserStatus;
  isEmailVerified: boolean;
  isPasswordSet: boolean;
  isCourierAdmin: boolean;
  createdAt: Date;
}

export const toLoginView = (user: User): CourierLoginView => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  phone: user.phone ?? null,
  status: user.status,
  isEmailVerified: user.isEmailVerified,
  isPasswordSet: user.isPasswordSet,
  isCourierAdmin: user.isCourierAdmin,
  createdAt: user.createdAt,
});

/**
 * Logins for courier company users. A login is created under a courier company with a random password and an
 * email OTP, so the courier verifies their address and then sets their own password. Courier admins manage the
 * logins of their own company from the portal; only a super admin grants or removes the courier admin flag.
 */
@Injectable()
export class CourierAccountsService {
  constructor(
    @InjectRepository(CourierCompany)
    private readonly couriersRepository: Repository<CourierCompany>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async listLogins(courierId: string): Promise<CourierLoginView[]> {
    await this.findCourier(courierId);
    const users = await this.usersRepository.find({
      where: { courierId, role: UserRole.COURIER },
      order: { fullName: 'ASC' },
    });
    return users.map(toLoginView);
  }

  async createLogin(
    actor: AuthenticatedUser,
    courierId: string,
    dto: CreateCourierLoginDto,
  ): Promise<CourierLoginView> {
    const courier = await this.findCourier(courierId);
    if (courier.status !== 'active') {
      throw new BadRequestException('Activate the courier before adding logins');
    }

    // Unusable random password; the courier sets their own after verifying the email OTP.
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      email: dto.email,
      phone: dto.phone,
      passwordHash,
      fullName: dto.fullName,
      role: UserRole.COURIER,
      isPasswordSet: false,
      courierId,
    });

    try {
      await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);
    } catch (error) {
      // Roll back so the admin can retry with the same email.
      await this.usersService.removeById(user.id);
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'courier.login_created',
      entityName: 'User',
      entityId: user.id,
      newValue: { courierId, email: user.email, role: UserRole.COURIER },
    });
    return toLoginView(user);
  }

  async setLoginStatus(
    actor: AuthenticatedUser,
    courierId: string,
    userId: string,
    status: 'active' | 'suspended',
  ): Promise<CourierLoginView> {
    await this.findLogin(courierId, userId);
    const updated = await this.usersService.setStatus(
      userId,
      status === 'active' ? UserStatus.ACTIVE : UserStatus.SUSPENDED,
      actor,
    );
    return toLoginView(updated);
  }

  /** Super admin only. Grants or removes the courier admin flag on a login of the given courier company. */
  async setCourierAdmin(
    actor: AuthenticatedUser,
    courierId: string,
    userId: string,
    isCourierAdmin: boolean,
  ): Promise<CourierLoginView> {
    const user = await this.findLogin(courierId, userId);
    if (user.isCourierAdmin === isCourierAdmin) {
      return toLoginView(user);
    }
    await this.usersRepository.update(userId, { isCourierAdmin });
    await this.auditLogService.record({
      actorUserId: actor.id,
      action: isCourierAdmin ? 'courier.admin_granted' : 'courier.admin_removed',
      entityName: 'User',
      entityId: userId,
      previousValue: { isCourierAdmin: user.isCourierAdmin },
      newValue: { isCourierAdmin, courierId },
    });
    return toLoginView({ ...user, isCourierAdmin });
  }

  /** A login of this courier company. Logins of other companies, and other roles, read as not found. */
  private async findLogin(courierId: string, userId: string): Promise<User> {
    const user = await this.usersRepository.findOne({
      where: { id: userId, courierId, role: UserRole.COURIER },
    });
    if (!user) {
      throw new NotFoundException('Courier login not found');
    }
    return user;
  }

  private async findCourier(courierId: string): Promise<CourierCompany> {
    const courier = await this.couriersRepository.findOne({ where: { id: courierId } });
    if (!courier) {
      throw new NotFoundException('Courier not found');
    }
    return courier;
  }
}
