import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { RowError } from '@/modules/catalog-imports/utils/import-validation';

export type ImportRowOutcome = 'pending' | 'created' | 'failed';

/** One CSV record of an import job. The job row lives in background_jobs; this holds its records. */
@Entity('catalog_import_rows')
@Index('IDX_catalog_import_rows_job_row', ['jobId', 'rowNumber'])
export class CatalogImportRow {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'job_id' })
  jobId: string;

  /** Record number in the file (header is 1). */
  @Column({ type: 'int', name: 'row_number' })
  rowNumber: number;

  /** The record's cells, in file order. */
  @Column({ type: 'jsonb' })
  raw: string[];

  @Column({ type: 'boolean', default: false })
  valid: boolean;

  @Column({ type: 'jsonb', default: [] })
  errors: RowError[];

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  outcome: ImportRowOutcome;

  @Column({ type: 'text', name: 'error_text', nullable: true })
  errorText: string | null;

  @Column({ type: 'uuid', name: 'product_id', nullable: true })
  productId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
