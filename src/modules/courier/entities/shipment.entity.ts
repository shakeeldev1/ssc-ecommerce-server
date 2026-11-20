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
import { Order } from '@/modules/orders/entities/order.entity';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';

const decimalTransformer = {
  to: (value?: number) => value,
  from: (value?: string) => (value === undefined || value === null ? value : parseFloat(value)),
};

/**
 * One parcel (or group of parcels) for part of an order: the store's own lines, or one vendor branch's
 * lines. An order can have several shipments, one per group.
 */
@Entity('shipments')
export class Shipment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_shipments_number', { unique: true })
  @Column({ type: 'varchar', length: 32, name: 'shipment_number' })
  shipmentNumber: string;

  @Index('IDX_shipments_order_id')
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne(() => Order, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'FK_shipments_order' })
  order: Order;

  /** The vendor branch whose lines this shipment carries. Null for the store's own lines. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => VendorBranch, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_shipments_branch' })
  branch: VendorBranch | null;

  @Index('IDX_shipments_courier_id')
  @Column({ type: 'uuid', name: 'courier_id' })
  courierId: string;

  @ManyToOne(() => CourierCompany, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'courier_id', foreignKeyConstraintName: 'FK_shipments_courier' })
  courier: CourierCompany;

  @Column({ type: 'varchar', length: 64, name: 'tracking_number', nullable: true })
  trackingNumber: string | null;

  @Column({ type: 'varchar', length: 24, default: ShipmentStatus.BOOKED })
  status: ShipmentStatus;

  @Column({ type: 'int', name: 'piece_count', default: 1 })
  pieceCount: number;

  @Column({
    type: 'numeric',
    precision: 8,
    scale: 2,
    name: 'weight_kg',
    nullable: true,
    transformer: decimalTransformer,
  })
  weightKg: number | null;

  /** Cash the courier must collect from the customer. Zero for prepaid orders. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'cod_amount',
    default: 0,
    transformer: decimalTransformer,
  })
  codAmount: number;

  /** Cash already remitted to SSCP for this shipment, across all remittances. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'cod_received_amount',
    default: 0,
    transformer: decimalTransformer,
  })
  codReceivedAmount: number;

  @Column({ type: 'timestamptz', name: 'booked_at', default: () => 'now()' })
  bookedAt: Date;

  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'uuid', name: 'created_by_user_id', nullable: true })
  createdByUserId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
