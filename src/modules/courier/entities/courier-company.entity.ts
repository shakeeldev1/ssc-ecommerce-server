import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** A courier company that carries SSCP parcels. Its API connection, if any, is added per company later. */
@Entity('courier_companies')
export class CourierCompany {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_courier_companies_name', { unique: true })
  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** Short upper-case code used on labels and reports, for example TCS. */
  @Index('UQ_courier_companies_code', { unique: true })
  @Column({ type: 'varchar', length: 32 })
  code: string;

  @Column({ type: 'varchar', length: 32, name: 'contact_phone', nullable: true })
  contactPhone: string | null;

  @Column({ type: 'varchar', length: 255, name: 'contact_email', nullable: true })
  contactEmail: string | null;

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status: 'active' | 'inactive';

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
