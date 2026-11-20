import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

/** How much of one remittance settles one shipment. The sum per shipment never exceeds its COD amount. */
@Entity('cod_remittance_allocations')
export class CodRemittanceAllocation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_cod_remittance_allocations_remittance_id')
  @Column({ type: 'uuid', name: 'remittance_id' })
  remittanceId: string;

  @ManyToOne(() => CodRemittance, (remittance) => remittance.allocations, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'remittance_id',
    foreignKeyConstraintName: 'FK_cod_remittance_allocations_remittance',
  })
  remittance: CodRemittance;

  @Index('IDX_cod_remittance_allocations_shipment_id')
  @Column({ type: 'uuid', name: 'shipment_id' })
  shipmentId: string;

  @ManyToOne(() => Shipment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'shipment_id',
    foreignKeyConstraintName: 'FK_cod_remittance_allocations_shipment',
  })
  shipment: Shipment;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
