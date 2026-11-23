import { Exclude } from 'class-transformer';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BloodGroup, DEFAULT_BLOOD_GROUP } from '@/common/blood-group';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  phone: string | null;

  @Exclude()
  @Column({ type: 'varchar', length: 255, name: 'password_hash' })
  passwordHash: string;

  @Column({ type: 'varchar', length: 255, name: 'full_name' })
  fullName: string;

  @Column({ type: 'enum', enum: UserRole })
  role: UserRole;

  @Column({ type: 'varchar', length: 16, name: 'blood_group', default: DEFAULT_BLOOD_GROUP })
  bloodGroup: BloodGroup;

  /** Granted only to staff accounts. Empty for every other role. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  permissions: Permission[];

  /** The courier company this account works for. Set only for courier accounts. */
  @Index('IDX_users_courier_id')
  @Column({ type: 'uuid', name: 'courier_id', nullable: true })
  courierId: string | null;

  /** When the account agreed to the Terms and Privacy Policy, and which version. */
  @Column({ type: 'timestamptz', name: 'terms_accepted_at', nullable: true })
  termsAcceptedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'privacy_accepted_at', nullable: true })
  privacyAcceptedAt: Date | null;

  @Column({ type: 'varchar', length: 16, name: 'legal_version', nullable: true })
  legalVersion: string | null;

  /** A courier admin can manage the logins of their own courier company. Set only by a super admin. */
  @Column({ type: 'boolean', name: 'is_courier_admin', default: false })
  isCourierAdmin: boolean;

  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.PENDING_VERIFICATION })
  status: UserStatus;

  @Column({ type: 'boolean', name: 'is_email_verified', default: false })
  isEmailVerified: boolean;

  @Column({ type: 'boolean', name: 'is_phone_verified', default: false })
  isPhoneVerified: boolean;

  /**
   * False for accounts created via card activation, which sets an unusable
   * random password so the holder is logged in immediately via the tokens
   * issued at activation time, then prompted to set a real one afterward
   * (see AuthService.setPassword)  no separate email round-trip needed.
   */
  @Column({ type: 'boolean', name: 'is_password_set', default: true })
  isPasswordSet: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
