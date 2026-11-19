import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '@/modules/users/entities/user.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';

/** Links a partner-role user account to a partner. A user belongs to at most one partner. */
@Entity('partner_members')
@Index('IDX_partner_members_partner_id', ['partnerId'])
export class PartnerMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'partner_id' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'partner_id', foreignKeyConstraintName: 'FK_partner_members_partner_id' })
  partner: Partner;

  @Index('UQ_partner_members_user_id', { unique: true })
  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_partner_members_user_id' })
  user: User;

  @Column({ type: 'enum', enum: PartnerMemberRole, name: 'member_role' })
  memberRole: PartnerMemberRole;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  /** For a branch-assigned member: the only branch they may sell at. Null means all branches. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => PartnerBranch, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_partner_members_branch_id' })
  branch: PartnerBranch | null;
}
