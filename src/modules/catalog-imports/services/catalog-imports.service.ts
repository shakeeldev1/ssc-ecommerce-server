import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { CreateProductDto } from '@/modules/catalog/dto/create-product.dto';
import { CreateProductVariantDto } from '@/modules/catalog/dto/create-product-variant.dto';
import { ProductsService } from '@/modules/catalog/products.service';
import { Category } from '@/modules/catalog/entities/category.entity';
import { Brand } from '@/modules/catalog/entities/brand.entity';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { BackgroundJobsService } from '@/modules/background-jobs/services/background-jobs.service';
import { BackgroundJob } from '@/modules/background-jobs/entities/background-job.entity';
import {
  BackgroundJobStatus,
  BackgroundJobType,
} from '@/modules/background-jobs/enums/background-job.enum';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { VendorsService } from '@/modules/vendors/vendors.service';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CatalogImportRow } from '@/modules/catalog-imports/entities/catalog-import-row.entity';
import { CsvRecord, parseCsv } from '@/modules/catalog-imports/utils/csv';
import {
  VENDOR_IMPORT_COLUMNS,
  importTemplateCsv,
} from '@/modules/catalog-imports/utils/import-template';
import {
  ImportLookups,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  missingColumns,
  parseAttributes,
  validateImportRecords,
} from '@/modules/catalog-imports/utils/import-validation';

/** Rows committed per batch. Each product is created with its own calls; a batch only groups progress updates. */
const COMMIT_BATCH_ROWS = 500;
const ERRORS_IN_RESPONSE = 500;
const SKU_LOOKUP_CHUNK = 1000;

export type ImportStatusView = 'validating' | 'ready' | 'committing' | 'done' | 'failed';

interface ImportJobPayload {
  header: string[];
  admin: boolean;
  vendorId: string;
  vendorUserId: string;
}

interface VendorContext {
  vendorId: string;
  vendorUserId: string;
  vendorEmail: string;
  /** Actor used for product writes: the vendor's own account, so ownership rules apply as for the vendor. */
  actor: AuthenticatedUser;
}

@Injectable()
export class CatalogImportsService implements OnModuleInit {
  constructor(
    private readonly jobs: BackgroundJobsService,
    private readonly products: ProductsService,
    private readonly vendors: VendorsService,
    private readonly branches: VendorBranchesService,
    private readonly dataSource: DataSource,
    @InjectRepository(CatalogImportRow)
    private readonly rowsRepository: Repository<CatalogImportRow>,
    @InjectRepository(Category)
    private readonly categoriesRepository: Repository<Category>,
    @InjectRepository(Brand)
    private readonly brandsRepository: Repository<Brand>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(Vendor)
    private readonly vendorsRepository: Repository<Vendor>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  onModuleInit(): void {
    this.jobs.registerHandler(BackgroundJobType.CATALOG_IMPORT_VALIDATE, (job) => this.validateJob(job));
    this.jobs.registerHandler(BackgroundJobType.CATALOG_IMPORT_COMMIT, (job) => this.commitJob(job));
  }

  // ---- Templates ------------------------------------------------------------------------

  template(admin: boolean): string {
    return importTemplateCsv(admin);
  }

  // ---- Upload ---------------------------------------------------------------------------

  /** Vendor uploads its own file. */
  async uploadAsVendor(actor: AuthenticatedUser, file: Buffer): Promise<{ jobId: string; status: 'validating' }> {
    const vendorId = await this.vendors.getApprovedVendorIdForUser(actor.id);
    return this.upload(actor, vendorId, file, false);
  }

  /** Admin uploads a file for a chosen vendor. */
  async uploadForVendor(
    actor: AuthenticatedUser,
    vendorId: string,
    file: Buffer,
  ): Promise<{ jobId: string; status: 'validating' }> {
    return this.upload(actor, vendorId, file, true);
  }

  private async upload(
    actor: AuthenticatedUser,
    vendorId: string,
    file: Buffer,
    admin: boolean,
  ): Promise<{ jobId: string; status: 'validating' }> {
    if (file.length > MAX_IMPORT_BYTES) {
      throw new BadRequestException('The CSV is larger than 5 MB');
    }
    let records: CsvRecord[];
    try {
      records = parseCsv(file.toString('utf8'));
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'The CSV could not be read');
    }
    if (records.length === 0) throw new BadRequestException('The CSV is empty');

    const header = records[0].cells.map((cell) => cell.trim());
    // vendor_email is optional in admin files; when present it is checked against the chosen vendor.
    const missing = missingColumns(header, VENDOR_IMPORT_COLUMNS);
    if (missing.length > 0) {
      throw new BadRequestException(`The CSV is missing required columns: ${missing.join(', ')}`);
    }
    const dataRecords = records.slice(1);
    if (dataRecords.length === 0) throw new BadRequestException('The CSV has no product rows');
    if (dataRecords.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(`A file can hold at most ${MAX_IMPORT_ROWS} rows`);
    }

    const vendorUser = await this.vendorsRepository.findOne({ where: { id: vendorId } });
    if (!vendorUser) throw new NotFoundException('Vendor not found');

    const job = await this.jobs.enqueue({
      type: BackgroundJobType.CATALOG_IMPORT_VALIDATE,
      payload: { header, admin, vendorId, vendorUserId: vendorUser.userId } satisfies ImportJobPayload,
      createdByUserId: actor.id,
      vendorId,
      total: dataRecords.length,
    });

    for (let start = 0; start < dataRecords.length; start += 1000) {
      const chunk = dataRecords.slice(start, start + 1000).map((record) => ({
        jobId: job.id,
        rowNumber: record.row,
        raw: record.cells,
        valid: false,
        errors: [],
        outcome: 'pending' as const,
        errorText: null,
        productId: null,
      }));
      await this.rowsRepository.insert(chunk);
    }

    this.jobs.kick();
    return { jobId: job.id, status: 'validating' };
  }

  // ---- Validation job -------------------------------------------------------------------

  private async validateJob(job: BackgroundJob): Promise<BackgroundJobStatus> {
    const payload = job.payload as unknown as ImportJobPayload;
    const rows = await this.rowsRepository.find({
      where: { jobId: job.id },
      order: { rowNumber: 'ASC' },
    });
    const records: CsvRecord[] = rows.map((row) => ({ row: row.rowNumber, cells: row.raw }));

    const lookups = await this.buildLookups(payload, records);
    const validated = validateImportRecords(payload.header, records, lookups);

    const rowIdByNumber = new Map(rows.map((row) => [row.rowNumber, row.id]));
    for (let start = 0; start < validated.length; start += COMMIT_BATCH_ROWS) {
      const batch = validated.slice(start, start + COMMIT_BATCH_ROWS);
      await this.dataSource.transaction(async (em) => {
        for (const item of batch) {
          const rowId = rowIdByNumber.get(item.row);
          if (!rowId) continue;
          await em.getRepository(CatalogImportRow).update(rowId, {
            valid: item.errors.length === 0,
            errors: item.errors,
          });
        }
      });
      await this.jobs.updateProgress(job.id, Math.min(start + COMMIT_BATCH_ROWS, validated.length));
    }
    return BackgroundJobStatus.READY;
  }

  private async buildLookups(payload: ImportJobPayload, records: CsvRecord[]): Promise<ImportLookups> {
    const [categories, brands, branchList] = await Promise.all([
      this.categoriesRepository.find({ select: { slug: true } }),
      this.brandsRepository.find({ select: { name: true } }),
      this.branches.listMine(payload.vendorUserId),
    ]);

    const skuIndex = payload.header.findIndex((column) => column.trim().toLowerCase() === 'sku');
    const skus = [...new Set(records.map((record) => (record.cells[skuIndex] ?? '').trim()).filter(Boolean))];
    const existingSkus = new Set<string>();
    for (let start = 0; start < skus.length; start += SKU_LOOKUP_CHUNK) {
      const found = await this.variantsRepository.find({
        where: { sku: In(skus.slice(start, start + SKU_LOOKUP_CHUNK)) },
        select: { sku: true },
      });
      for (const variant of found) existingSkus.add(variant.sku);
    }

    let vendorEmail: string | undefined;
    if (payload.admin) {
      const user = await this.usersRepository.findOne({ where: { id: payload.vendorUserId } });
      vendorEmail = (user?.email ?? '').toLowerCase();
    }

    return {
      categorySlugs: new Set(categories.map((category) => category.slug)),
      brandNames: new Set(brands.map((brand) => brand.name.toLowerCase())),
      branchNames: new Set(branchList.map((branch) => branch.name.toLowerCase())),
      existingSkus,
      vendorEmail,
    };
  }

  // ---- Status ---------------------------------------------------------------------------

  async status(jobId: string, actor: AuthenticatedUser, admin: boolean) {
    const job = await this.ownedImportJob(jobId, actor, admin);
    const [total, valid, created] = await Promise.all([
      this.rowsRepository.count({ where: { jobId } }),
      this.rowsRepository.count({ where: { jobId, valid: true } }),
      this.rowsRepository.count({ where: { jobId, outcome: 'created' } }),
    ]);
    const invalidRows = await this.rowsRepository.find({
      where: { jobId, valid: false },
      order: { rowNumber: 'ASC' },
      take: ERRORS_IN_RESPONSE,
      select: { rowNumber: true, errors: true },
    });
    const errors = invalidRows
      .flatMap((row) => row.errors.map((error) => ({ row: row.rowNumber, field: error.field, message: error.message })))
      .slice(0, ERRORS_IN_RESPONSE);

    return {
      jobId: job.id,
      status: this.statusView(job.status),
      total,
      valid,
      invalid: total - valid,
      created,
      errors,
      error: job.error,
    };
  }

  private statusView(status: BackgroundJobStatus): ImportStatusView {
    switch (status) {
      case BackgroundJobStatus.QUEUED:
      case BackgroundJobStatus.RUNNING:
        return 'validating';
      case BackgroundJobStatus.READY:
        return 'ready';
      case BackgroundJobStatus.COMMITTING:
        return 'committing';
      case BackgroundJobStatus.DONE:
        return 'done';
      default:
        return 'failed';
    }
  }

  private async ownedImportJob(jobId: string, actor: AuthenticatedUser, admin: boolean): Promise<BackgroundJob> {
    const job = await this.jobs.findById(jobId);
    const isImport =
      job.type === BackgroundJobType.CATALOG_IMPORT_VALIDATE || job.type === BackgroundJobType.CATALOG_IMPORT_COMMIT;
    if (!isImport) throw new NotFoundException('Import not found');
    if (admin) return job;
    const ownVendorId = await this.vendors.getApprovedVendorIdForUser(actor.id).catch(() => null);
    if (!ownVendorId || job.vendorId !== ownVendorId) {
      throw new ForbiddenException('This import belongs to another vendor');
    }
    return job;
  }

  // ---- Commit ---------------------------------------------------------------------------

  async commit(jobId: string, actor: AuthenticatedUser, admin: boolean): Promise<{ jobId: string; status: 'committing' }> {
    const source = await this.ownedImportJob(jobId, actor, admin);
    if (source.type !== BackgroundJobType.CATALOG_IMPORT_VALIDATE) {
      throw new ConflictException('Only an upload can be committed');
    }
    if (source.status !== BackgroundJobStatus.READY) {
      throw new ConflictException(`This import is ${this.statusView(source.status)}; it can be committed when ready`);
    }
    const [total, valid] = await Promise.all([
      this.rowsRepository.count({ where: { jobId } }),
      this.rowsRepository.count({ where: { jobId, valid: true } }),
    ]);
    if (valid === 0) throw new BadRequestException('No valid rows to commit');
    if (valid < total) {
      throw new BadRequestException(`${total - valid} row(s) have errors. Fix them in the file and upload again`);
    }

    await this.jobs.setStatus(source.id, BackgroundJobStatus.COMMITTING);
    await this.jobs.enqueue({
      type: BackgroundJobType.CATALOG_IMPORT_COMMIT,
      payload: { sourceJobId: source.id },
      createdByUserId: actor.id,
      vendorId: source.vendorId,
      total: valid,
    });
    this.jobs.kick();
    return { jobId: source.id, status: 'committing' };
  }

  private async commitJob(job: BackgroundJob): Promise<BackgroundJobStatus> {
    const sourceId = String((job.payload as { sourceJobId: string }).sourceJobId);
    const source = await this.jobs.findById(sourceId);
    const payload = source.payload as unknown as ImportJobPayload;
    const vendorContext = await this.vendorContext(payload.vendorId, payload.vendorUserId);

    try {
      const rows = await this.rowsRepository.find({
        where: { jobId: sourceId, valid: true, outcome: 'pending' },
        order: { rowNumber: 'ASC' },
      });
      const categoryIds = new Map(
        (await this.categoriesRepository.find({ select: { id: true, slug: true } })).map((c) => [c.slug, c.id]),
      );
      const brandIds = new Map(
        (await this.brandsRepository.find({ select: { id: true, name: true } })).map((b) => [b.name.toLowerCase(), b.id]),
      );
      const vendorBranches = await this.branches.listMine(payload.vendorUserId);
      const branchIds = new Map(vendorBranches.map((b) => [b.name.toLowerCase(), b.id]));
      // A blank branch_name (as in the template example row) stocks the vendor's primary branch.
      const primaryBranchId = vendorBranches.find((b) => b.isPrimary)?.id ?? vendorBranches[0]?.id;

      const groups = this.groupByProduct(rows, payload.header);
      let processed = 0;
      for (const group of groups) {
        await this.commitProductGroup(group, vendorContext, categoryIds, brandIds, branchIds, primaryBranchId);
        processed += group.rows.length;
        await this.jobs.updateProgress(job.id, processed);
      }
      await this.jobs.setStatus(sourceId, BackgroundJobStatus.DONE);
      return BackgroundJobStatus.DONE;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.jobs.setStatus(sourceId, BackgroundJobStatus.FAILED, message);
      throw error;
    }
  }

  private async vendorContext(vendorId: string, vendorUserId: string): Promise<VendorContext> {
    const user = await this.usersRepository.findOne({ where: { id: vendorUserId } });
    if (!user) throw new NotFoundException('Vendor account not found');
    return {
      vendorId,
      vendorUserId,
      vendorEmail: user.email,
      actor: { id: user.id, email: user.email, role: UserRole.VENDOR, permissions: [] },
    };
  }

  /** Rows grouped by product_slug, in the order each product first appears. */
  private groupByProduct(
    rows: CatalogImportRow[],
    header: string[],
  ): Array<{ slug: string; rows: Array<{ row: CatalogImportRow; cells: Record<string, string> }> }> {
    const columns = header.map((column) => column.trim().toLowerCase());
    const groups = new Map<string, { slug: string; rows: Array<{ row: CatalogImportRow; cells: Record<string, string> }> }>();
    for (const row of rows) {
      const cells: Record<string, string> = {};
      columns.forEach((column, index) => {
        cells[column] = (row.raw[index] ?? '').trim();
      });
      const slug = cells.product_slug;
      const group = groups.get(slug) ?? { slug, rows: [] };
      group.rows.push({ row, cells });
      groups.set(slug, group);
    }
    return [...groups.values()];
  }

  /**
   * Creates one product and its variants. A failure is recorded against this product's rows
   * only; the other products in the import continue.
   */
  private async commitProductGroup(
    group: { slug: string; rows: Array<{ row: CatalogImportRow; cells: Record<string, string> }> },
    vendor: VendorContext,
    categoryIds: Map<string, string>,
    brandIds: Map<string, string>,
    branchIds: Map<string, string>,
    primaryBranchId: string | undefined,
  ): Promise<void> {
    const first = group.rows[0].cells;
    let createdProductId: string | null = null;
    const outcomes: Array<{ rowId: string; ok: boolean; errorText?: string }> = [];
    try {
      const product = await this.products.create(
        {
          name: first.product_name,
          description: first.description || undefined,
          categoryId: categoryIds.get(first.category_slug) ?? '',
          brandId: first.brand_name ? brandIds.get(first.brand_name.toLowerCase()) : undefined,
          isStudentDiscountEligible: ['true', 'yes', '1'].includes(first.is_student_discount_eligible.toLowerCase()),
          vendorCardDiscountPercent: first.vendor_card_discount_percent
            ? Number(first.vendor_card_discount_percent)
            : undefined,
        } as CreateProductDto,
        vendor.actor,
      );

      createdProductId = product.id;
      for (const { row, cells } of group.rows) {
        try {
          const attributes = parseAttributes(cells.variant_attributes);
          if (!attributes.ok) throw new BadRequestException(attributes.message);
          const variant = await this.products.createVariant(
            product.id,
            {
              sku: cells.sku,
              attributes: attributes.attributes,
              price: Number(cells.price),
              compareAtPrice: cells.compare_at_price ? Number(cells.compare_at_price) : undefined,
            } as CreateProductVariantDto,
            vendor.actor,
          );
          const quantity = Number(cells.quantity || '0');
          if (quantity > 0) {
            await this.products.setVariantStock(
              product.id,
              variant.id,
              cells.branch_name ? branchIds.get(cells.branch_name.toLowerCase()) : primaryBranchId,
              quantity,
              vendor.actor,
              'Initial stock (catalog import)',
            );
          }
          outcomes.push({ rowId: row.id, ok: true });
        } catch (error) {
          outcomes.push({
            rowId: row.id,
            ok: false,
            errorText: error instanceof Error ? error.message : String(error),
          });
        }
      }

      // A product is all-or-nothing: if any of its rows failed, remove the product so no partial
      // product is left. Variants, stock and images cascade with it. Other products still commit.
      const failure = outcomes.find((o) => !o.ok);
      if (failure) {
        await this.dataSource.getRepository(Product).delete(product.id);
        for (const outcome of outcomes) {
          await this.rowsRepository.update(outcome.rowId, {
            outcome: 'failed',
            errorText: outcome.ok
              ? `Not created: another row of this product failed (${failure.errorText})`
              : outcome.errorText,
          });
        }
        return;
      }
      for (const outcome of outcomes) {
        await this.rowsRepository.update(outcome.rowId, { outcome: 'created', productId: product.id });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (createdProductId) {
        await this.dataSource.getRepository(Product).delete(createdProductId);
      }
      for (const { row } of group.rows) {
        await this.rowsRepository.update(row.id, {
          outcome: 'failed',
          errorText: `Product could not be created: ${message}`,
        });
      }
    }
  }
}
