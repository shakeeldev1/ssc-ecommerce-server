import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UsersService } from '@/modules/users/users.service';
import { AddPartnerMemberDto } from '@/modules/partners/dto/add-partner-member.dto';
import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import {
  AddPartnerMemberResultView,
  PartnerMemberView,
} from '@/modules/partners/interfaces/partner-views.interface';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { toMemberView } from '@/modules/partners/utils/partner-views.util';

const BCRYPT_SALT_ROUNDS = 10;

@Injectable()
export class PartnerTeamService {
  constructor(
    @InjectRepository(PartnerMember)
    private readonly membersRepository: Repository<PartnerMember>,
    private readonly partnersService: PartnersService,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async list(userId: string): Promise<PartnerMemberView[]> {
    const { partner } = await this.partnersService.getMembership(userId);
    return this.partnersService.listMembers(partner.id);
  }

  /**
   * Admin adds a manager by email. An existing partner-role account is linked directly. For an
   * unknown email, an account is created with an unusable password. The manager verifies the OTP
   * (which signs them in) and then sets their own password, as card-activated accounts do.
   */
  async addManager(userId: string, dto: AddPartnerMemberDto): Promise<AddPartnerMemberResultView> {
    const membership = await this.partnersService.getMembership(userId);
    this.partnersService.assertAdminMember(membership);
    const partnerId = membership.partner.id;

    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      if (existing.role !== UserRole.PARTNER) {
        throw new ConflictException(
          'This email belongs to an account that cannot be added to a partner team',
        );
      }
      const linked = await this.membersRepository.findOne({ where: { userId: existing.id } });
      if (linked) {
        throw new ConflictException(
          linked.partnerId === partnerId
            ? 'This person is already on your team'
            : 'This account already belongs to another partner',
        );
      }

      const member = await this.membersRepository.save(
        this.membersRepository.create({
          partnerId,
          userId: existing.id,
          memberRole: PartnerMemberRole.MANAGER,
        }),
      );
      await this.recordAdded(userId, partnerId, existing.id, existing.email, false);
      return {
        member: await this.loadMemberView(member.id),
        accountCreated: false,
        message: 'Manager added to the team.',
      };
    }

    const fullName = dto.fullName?.trim();
    if (!fullName) {
      throw new BadRequestException('fullName is required to create a manager account');
    }

    // Unusable random password. The manager cannot sign in until the OTP verifies the email, and then
    // they set their own password through the set-password endpoint.
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      email: dto.email,
      phone: dto.phone,
      passwordHash,
      fullName,
      role: UserRole.PARTNER,
      isPasswordSet: false,
    });

    let member: PartnerMember;
    try {
      member = await this.membersRepository.save(
        this.membersRepository.create({
          partnerId,
          userId: user.id,
          memberRole: PartnerMemberRole.MANAGER,
        }),
      );
      await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);
    } catch (error) {
      await this.usersService.removeById(user.id);
      throw error;
    }

    await this.recordAdded(userId, partnerId, user.id, user.email, true);
    return {
      member: await this.loadMemberView(member.id),
      accountCreated: true,
      message:
        'Manager account created. An OTP was sent to their email; they verify it, then set their own password.',
    };
  }

  /** Admin removes a manager. The owner (admin) cannot be removed, and nobody can remove themselves. */
  async removeManager(userId: string, memberId: string): Promise<void> {
    const membership = await this.partnersService.getMembership(userId);
    this.partnersService.assertAdminMember(membership);

    const member = await this.membersRepository.findOne({
      where: { id: memberId, partnerId: membership.partner.id },
    });
    if (!member) {
      throw new NotFoundException('Team member not found');
    }
    if (member.userId === userId) {
      throw new BadRequestException('You cannot remove yourself from the team');
    }
    if (member.memberRole === PartnerMemberRole.ADMIN) {
      throw new BadRequestException('Admin members cannot be removed');
    }

    await this.membersRepository.delete({ id: member.id });
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'partner.member_removed',
      entityName: 'Partner',
      entityId: membership.partner.id,
      previousValue: { userId: member.userId, memberRole: member.memberRole },
    });
  }

  private async loadMemberView(memberId: string): Promise<PartnerMemberView> {
    const member = await this.membersRepository
      .createQueryBuilder('member')
      .innerJoin('member.user', 'user')
      .addSelect(['user.id', 'user.fullName', 'user.email'])
      .where('member.id = :memberId', { memberId })
      .getOne();
    if (!member) {
      throw new NotFoundException('Team member not found');
    }
    return toMemberView(member);
  }

  private recordAdded(
    actorUserId: string,
    partnerId: string,
    memberUserId: string,
    email: string,
    accountCreated: boolean,
  ): Promise<void> {
    return this.auditLogService.record({
      actorUserId,
      action: 'partner.member_added',
      entityName: 'Partner',
      entityId: partnerId,
      newValue: {
        userId: memberUserId,
        email,
        memberRole: PartnerMemberRole.MANAGER,
        accountCreated,
      },
    });
  }
}
