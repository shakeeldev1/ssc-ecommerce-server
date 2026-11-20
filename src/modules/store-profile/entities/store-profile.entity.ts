import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** The store's own business details. There is one record; its `key` is always "store". */
@Entity('store_profiles')
export class StoreProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('UQ_store_profiles_key', { unique: true })
  @Column({ type: 'varchar', length: 32 })
  key: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 32 })
  phone: string;

  /** Where couriers collect the store's own parcels from. */
  @Column({ type: 'varchar', length: 255, name: 'address_line1' })
  addressLine1: string;

  @Column({ type: 'varchar', length: 255, name: 'address_line2', nullable: true })
  addressLine2: string | null;

  @Column({ type: 'varchar', length: 100 })
  city: string;

  @Column({ type: 'varchar', length: 100 })
  state: string;

  @Column({ type: 'varchar', length: 20, name: 'postal_code', nullable: true })
  postalCode: string | null;

  @Column({ type: 'varchar', length: 100, default: 'Pakistan' })
  country: string;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
