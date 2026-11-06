import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { CreateStaffDto, UpdateStaffDto } from '@/modules/team/dto/create-staff.dto';
import { StaffMember } from '@/modules/team/interfaces/staff-member.interface';
import { Permission } from '@/modules/team/enums/permission.enum';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

const BCRYPT_SALT_ROUNDS = 10;

/** Admin-managed staff accounts: created by a super admin, granted specific permissions. */
@Injectable()
export class TeamService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(): Promise<StaffMember[]> {
    const staff = await this.usersRepository.find({
      where: { role: UserRole.STAFF },
      order: { createdAt: 'DESC' },
    });
    return staff.map((member) => this.toMember(member));
  }

  async create(dto: CreateStaffDto, actorId: string): Promise<StaffMember> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const user = await this.usersRepository.save(
      this.usersRepository.create({
        email,
        fullName: dto.fullName.trim(),
        phone: null,
        passwordHash: await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS),
        role: UserRole.STAFF,
        status: UserStatus.ACTIVE,
        permissions: [...new Set(dto.permissions)],
        isEmailVerified: true,
        isPhoneVerified: false,
        isPasswordSet: true,
      }),
    );

    await this.auditLog.record({
      actorUserId: actorId,
      action: 'staff.created',
      entityName: 'user',
      entityId: user.id,
      newValue: { email, permissions: user.permissions },
    });
    return this.toMember(user);
  }

  async update(id: string, dto: UpdateStaffDto, actorId: string): Promise<StaffMember> {
    const member = await this.usersRepository.findOne({ where: { id, role: UserRole.STAFF } });
    if (!member) {
      throw new NotFoundException('Staff member not found');
    }

    const previous = { permissions: member.permissions, status: member.status };
    const changes: Partial<User> = {};
    if (dto.permissions) changes.permissions = [...new Set(dto.permissions)] as Permission[];
    if (dto.status)
      changes.status = dto.status === 'active' ? UserStatus.ACTIVE : UserStatus.SUSPENDED;

    if (Object.keys(changes).length > 0) {
      await this.usersRepository.update(id, changes);
      await this.auditLog.record({
        actorUserId: actorId,
        action: 'staff.updated',
        entityName: 'user',
        entityId: id,
        previousValue: previous,
        newValue: {
          permissions: changes.permissions ?? member.permissions,
          status: changes.status ?? member.status,
        },
      });
    }

    return this.toMember(await this.usersRepository.findOneOrFail({ where: { id } }));
  }

  private toMember(user: User): StaffMember {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      permissions: user.permissions ?? [],
      createdAt: user.createdAt,
    };
  }
}
