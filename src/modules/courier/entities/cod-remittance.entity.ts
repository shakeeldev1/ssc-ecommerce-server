import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { CodRemittanceAllocation } from '@/modules/courier/entities/cod-remittance-allocation.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

/** Cash a courier has paid over to SSCP. It is split across the shipments it settles. */
@Entity('cod_remittances')
export class CodRemittance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_cod_remittances_courier_id')
  @Column({ type: 'uuid', name: 'courier_id' })
  courierId: string;

  @ManyToOne(() => CourierCompany, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'courier_id', foreignKeyConstraintName: 'FK_cod_remittances_courier' })
  courier: CourierCompany;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  /** The courier's transfer or statement reference, if they gave one. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  reference: string | null;

  @Column({ type: 'timestamptz', name: 'remitted_at' })
  remittedAt: Date;

  @Column({ type: 'uuid', name: 'recorded_by_user_id', nullable: true })
  recordedByUserId: string | null;

  @OneToMany(() => CodRemittanceAllocation, (allocation) => allocation.remittance)
  allocations: CodRemittanceAllocation[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
