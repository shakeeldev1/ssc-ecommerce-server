import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';

/**
 * A physical location of a vendor. Each branch will hold its own stock and staff. Names are unique
 * per vendor, and at most one branch per vendor is the main branch.
 */
@Entity('vendor_branches')
@Index('UQ_vendor_branches_vendor_name', ['vendorId', 'name'], { unique: true })
@Index('UQ_vendor_branches_primary', ['vendorId'], { unique: true, where: '"is_primary"' })
export class VendorBranch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'vendor_id' })
  vendorId: string;

  @ManyToOne(() => Vendor, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vendor_id', foreignKeyConstraintName: 'FK_vendor_branches_vendor' })
  vendor: Vendor;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** Nullable only for the main branch created before the vendor completes its details. */
  @Column({ type: 'varchar', length: 255, name: 'address_line1', nullable: true })
  addressLine1: string | null;

  @Column({ type: 'varchar', length: 255, name: 'address_line2', nullable: true })
  addressLine2: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  state: string | null;

  @Column({ type: 'varchar', length: 20, name: 'postal_code', nullable: true })
  postalCode: string | null;

  @Column({ type: 'varchar', length: 100, default: 'Pakistan' })
  country: string;

  @Column({ type: 'varchar', length: 32 })
  phone: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string | null;

  /** Free text, for example "Mon–Sat 10:00–20:00". */
  @Column({ type: 'varchar', length: 255, name: 'operating_hours', nullable: true })
  operatingHours: string | null;

  @Column({ type: 'boolean', name: 'is_primary', default: false })
  isPrimary: boolean;

  @Column({ type: 'varchar', length: 16, default: VendorBranchStatus.ACTIVE })
  status: VendorBranchStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
