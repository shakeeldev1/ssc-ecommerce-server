import { randomBytes } from 'crypto';
import { hasPermission, isStoreManager } from '@/modules/auth/access/permissions';
import { CommissionAgreementsService } from '@/modules/commission-engine/services/commission-agreements.service';
import { canEditDirectly } from '@/modules/catalog/utils/product-change-request.util';
import { Permission } from '@/modules/team/enums/permission.enum';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  FindOptionsWhere,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import {
  nameSearchParams,
  nameSearchSql,
  nameSearchWhere,
} from '@/common/utils/name-search.util';
import { slugify } from '@/common/utils/slug.util';
import { Configuration } from '@/config/configuration';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { ProductApprovalHistory } from '@/modules/catalog/entities/product-approval-history.entity';
import { assertProductApprovalTransition } from '@/modules/catalog/enums/product-approval-status.enum';
import {
  isMaterialPriceChange,
  materialProductChanges,
} from '@/modules/catalog/utils/reapproval.util';
import { CreateProductVariantDto } from '@/modules/catalog/dto/create-product-variant.dto';
import { UpdateProductPricingDto } from '@/modules/catalog/dto/update-product-pricing.dto';
import { ProductPriceTier } from '@/modules/pricing/entities/product-price-tier.entity';
import { tierProblem, tierWarnings } from '@/modules/pricing/utils/retail-price.util';
import { CreateProductDto, SubmitProductDto } from '@/modules/catalog/dto/create-product.dto';
import {
  ListMyProductsQueryDto,
  ListProductsQueryDto,
  DuplicateVariantGroup,
  DuplicateVariantReport,
  ProductAdminCounts,
  ProductOwnership,
  SortOption,
} from '@/modules/catalog/dto/list-products-query.dto';
import { UpdateProductVariantDto } from '@/modules/catalog/dto/update-product-variant.dto';
import { UpdateProductDto } from '@/modules/catalog/dto/update-product.dto';
import { validateExternalImageUrl } from '@/common/utils/external-image-url.util';
import { ProductImage } from '@/modules/catalog/entities/product-image.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { isProductPurchasable } from '@/modules/catalog/utils/purchasability.util';
import { VendorStatus } from '@/modules/vendors/enums/vendor-status.enum';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { MediaService } from '@/modules/media/media.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { VendorsService } from '@/modules/vendors/vendors.service';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { withStockSummary } from '@/modules/catalog/utils/storefront-product.util';
import {
  attributeSignature,
  canonicaliseAttributes,
  findDuplicateAttributeVariant,
  variantAttributeProblem,
} from '@/modules/catalog/utils/variant-attributes.util';
import { RatingStats, ReviewsService } from '@/modules/reviews/reviews.service';

const PRODUCT_RELATIONS = {
  variants: { inventories: { branch: true } },
  images: true,
  category: true,
  brand: true,
};

/**
 * Hides a vendor's bank, tax and contact details from callers without the VENDORS
 * permission. Used by every admin product view so no list can expose account numbers.
 */
function maskVendorFinance<T extends { taxId: string | null; contactPhone: string; bankAccountName: string; bankAccountNumber: string; bankName: string }>(vendor: T): T {
  return {
    ...vendor,
    taxId: null,
    contactPhone: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankName: '',
  };
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(ProductImage)
    private readonly imagesRepository: Repository<ProductImage>,
    private readonly inventoryService: InventoryService,
    private readonly vendorBranchesService: VendorBranchesService,
    private readonly mediaService: MediaService,
    private readonly vendorsService: VendorsService,
    private readonly auditLogService: AuditLogService,
    private readonly reviewsService: ReviewsService,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly commissionAgreements: CommissionAgreementsService,
  ) {}

  async create(dto: CreateProductDto, actor: AuthenticatedUser): Promise<Product> {
    const vendorId = await this.resolveOwnVendorId(actor);
    if (vendorId && dto.vendorCardDiscountPercent != null) {
      await this.commissionAgreements.assertCardDiscountFits(vendorId, dto.vendorCardDiscountPercent);
    }
    // Every new product starts as a draft: the owner completes it in the wizard, then submits it.
    // Submitting sends a vendor's product to review; a store manager's product goes live directly.
    const compareAtPrice = dto.compareAtPrice ?? null;
    if (!(dto.price > 0)) {
      throw new BadRequestException('The price must be greater than zero.');
    }
    if (compareAtPrice !== null && compareAtPrice <= dto.price) {
      throw new BadRequestException('The crossed-out price must be higher than the price.');
    }

    const product = this.productsRepository.create({
      name: dto.name,
      description: dto.description ?? null,
      categoryId: dto.categoryId,
      brandId: dto.brandId ?? null,
      vendorId,
      isStudentDiscountEligible: dto.isStudentDiscountEligible ?? false,
      vendorCardDiscountPercent: dto.vendorCardDiscountPercent ?? null,
      specifications: dto.specifications ?? null,
      slug: await this.generateUniqueSlug(dto.name),
      approvalStatus: ProductApprovalStatus.DRAFT,
      basePrice: dto.price,
      baseCompareAtPrice: compareAtPrice,
    });
    const saved = await this.productsRepository.save(product);
    return this.findOrFail(saved.id);
  }

  async update(id: string, dto: UpdateProductDto, actor: AuthenticatedUser): Promise<Product> {
    const product = await this.findOrFail(id);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);
    if (product.vendorId && dto.vendorCardDiscountPercent != null) {
      await this.commissionAgreements.assertCardDiscountFits(
        product.vendorId,
        dto.vendorCardDiscountPercent,
      );
    }

    await this.dataSource.transaction(async (em) => {
      await em.getRepository(Product).update(id, {
        name: dto.name,
        description: dto.description,
        categoryId: dto.categoryId,
        brandId: dto.brandId,
        isStudentDiscountEligible: dto.isStudentDiscountEligible,
        vendorCardDiscountPercent: dto.vendorCardDiscountPercent,
        specifications: dto.specifications,
        isActive: dto.isActive,
      });

      const changed = materialProductChanges(product, dto);
      if (changed.length > 0) {
        await this.sendForReapprovalIfApproved(
          em,
          product,
          actor,
          `Changed: ${changed.join(', ')}`,
        );
      }
    });

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.updated',
      entityName: 'Product',
      entityId: id,
      previousValue: Object.fromEntries(
        Object.keys(dto).map((field) => [
          field,
          (product as unknown as Record<string, unknown>)[field] ?? null,
        ]),
      ),
      newValue: dto as unknown as Record<string, unknown>,
    });
    return this.findOrFail(id);
  }

  async list(query: ListProductsQueryDto): Promise<PaginatedResult<Product>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    // Storefront: only live, admin-approved products from approved vendors (or platform-owned).
    const qb = this.productsRepository
      .createQueryBuilder('product')
      .leftJoin('product.vendor', 'vendor')
      .leftJoinAndSelect('product.variants', 'variant')
      .leftJoinAndSelect('variant.inventories', 'inventory')
      .leftJoinAndSelect('inventory.branch', 'branch')
      .leftJoinAndSelect('product.images', 'image')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.brand', 'brand')
      .where('product.isActive = :isActive', { isActive: true })
      .andWhere('product.approvalStatus = :approved', {
        approved: ProductApprovalStatus.APPROVED,
      })
      .andWhere('(product.vendorId IS NULL OR vendor.status = :vendorApproved)', {
        vendorApproved: VendorStatus.APPROVED,
      });

    if (query.categoryId)
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });
    if (query.brandId) qb.andWhere('product.brandId = :brandId', { brandId: query.brandId });
    if (query.vendorId) qb.andWhere('product.vendorId = :vendorId', { vendorId: query.vendorId });
    if (query.isStudentDiscountEligible !== undefined) {
      qb.andWhere('product.isStudentDiscountEligible = :studentEligible', {
        studentEligible: query.isStudentDiscountEligible,
      });
    }
    const searchTerm = query.search?.trim() ?? '';
    if (searchTerm) {
      qb.andWhere(
        nameSearchSql('product.name', 'searchLike', 'searchTerm', { table: 'products', column: 'name' }),
        nameSearchParams(searchTerm, 'searchLike', 'searchTerm'),
      );
    }

    // Price sorts run in SQL on products.min_price so pages are correct across the whole catalogue.
    // Rating sorts still need the aggregate, so they stay in memory for the current page.
    if (query.sort === SortOption.PRICE_ASC || query.sort === SortOption.PRICE_DESC) {
      qb.orderBy(
        'product.minPrice',
        query.sort === SortOption.PRICE_ASC ? 'ASC' : 'DESC',
        'NULLS LAST',
      ).addOrderBy('product.id', 'DESC');
    } else if (searchTerm) {
      // With a search term, the closest name matches come first, then newest.
      qb.addSelect('word_similarity(:searchTerm, product.name)', 'product_search_rank')
        .orderBy('product_search_rank', 'DESC')
        .addOrderBy('product.createdAt', 'DESC')
        .addOrderBy('product.id', 'DESC');
    } else {
      qb.orderBy('product.createdAt', 'DESC').addOrderBy('product.id', 'DESC');
    }
    qb.skip((page - 1) * limit).take(limit);

    const [items, total] = await qb.getManyAndCount();

    // Enrich products with rating stats
    const itemsWithStats = await this.attachRatingStats(items);

    if (query.sort === SortOption.RATING) {
      itemsWithStats.sort(
        (a, b) => (b.ratingStats?.averageRating || 0) - (a.ratingStats?.averageRating || 0),
      );
    }

    return { items: itemsWithStats, total, page, limit };
  }

  /** Admin: every product including inactive/draft listings, with the same filters as the public list. */
  /** Adds rating aggregates to one page of products with a single query (not one per product). */
  private async attachRatingStats(
    products: Product[],
  ): Promise<(Product & { ratingStats: RatingStats })[]> {
    const statsByProduct = await this.reviewsService.getRatingStatsForProducts(
      products.map((product) => product.id),
    );
    return products.map((product) =>
      withStockSummary({
        ...product,
        ratingStats: statsByProduct.get(product.id) ?? { averageRating: 0, totalReviews: 0 },
      }),
    );
  }

  async listAll(
    query: ListProductsQueryDto,
    actor: AuthenticatedUser,
  ): Promise<PaginatedResult<Product>> {
    const where: FindOptionsWhere<Product> = {};
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.brandId) where.brandId = query.brandId;
    if (query.vendorId) where.vendorId = query.vendorId;
    if (query.ownership === ProductOwnership.PLATFORM) where.vendorId = IsNull();
    if (query.ownership === ProductOwnership.VENDOR) where.vendorId = Not(IsNull());
    if (query.isStudentDiscountEligible !== undefined) {
      where.isStudentDiscountEligible = query.isStudentDiscountEligible;
    }
    if (query.approvalStatus) where.approvalStatus = query.approvalStatus;
    if (query.isActive !== undefined) where.isActive = query.isActive;
    const term = (query.q ?? query.search)?.trim();
    if (term) where.name = nameSearchWhere(term, { table: 'products', column: 'name' });

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const direction = query.order === 'asc' ? 'ASC' : 'DESC';
    const sortField =
      query.sortBy === 'name' ? 'name' : query.sortBy === 'price' ? 'minPrice' : 'createdAt';

    const [items, total] = await this.productsRepository.findAndCount({
      where,
      // The vendor name lets the admin list show who owns each product.
      relations: { ...PRODUCT_RELATIONS, vendor: true },
      order: { [sortField]: direction, id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    // Vendor bank and tax details are reviewed under the VENDORS permission only.
    if (!hasPermission(actor, Permission.VENDORS)) {
      for (const item of items) {
        if (item.vendor) item.vendor = maskVendorFinance(item.vendor);
      }
    }

    // Enrich with rating stats
    const itemsWithStats = await this.attachRatingStats(items);

    return { items: itemsWithStats, total, page, limit };
  }

  /**
   * Admin can delete any product; a vendor only their own. Variants, inventory,
   * cart lines and open RFQs cascade with the product; placed-order line-item
   * snapshots are independent and are preserved.
   */
  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const product = await this.findOrFail(id);
    await this.assertCanManage(product, actor);

    for (const image of product.images ?? []) {
      if (!image.publicId) continue; // Link-only image: nothing to delete remotely.
      try {
        await this.mediaService.deleteImage(image.publicId);
      } catch {
        // Best-effort: a missing remote asset must not block the delete.
      }
    }

    await this.productsRepository.delete(id);

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.deleted',
      entityName: 'Product',
      entityId: id,
      previousValue: { name: product.name, vendorId: product.vendorId, isActive: product.isActive },
    });
  }

  /** Admin: approve or reject a product's storefront visibility. */
  /** Admin decision on a pending product: approve, reject, or request changes. */
  async setApproval(
    id: string,
    status: ProductApprovalStatus,
    actor: AuthenticatedUser,
    reason?: string,
  ): Promise<Product> {
    const product = await this.findOrFail(id);
    if (product.approvalStatus === ProductApprovalStatus.DRAFT) {
      throw new BadRequestException('The vendor has not submitted this product for review yet.');
    }
    const needsReason =
      status === ProductApprovalStatus.REJECTED ||
      status === ProductApprovalStatus.CHANGES_REQUESTED;
    if (needsReason && !reason?.trim()) {
      throw new BadRequestException('A reason is required to reject a product or request changes');
    }

    await this.dataSource.transaction((em) =>
      this.transitionApproval(
        em,
        id,
        product.approvalStatus,
        status,
        actor.id,
        reason?.trim() ?? null,
      ),
    );
    return this.findOrFail(id);
  }

  /** Vendor resubmits a rejected or changes-requested product for another review. */
  async submitForReview(
    id: string,
    actor: AuthenticatedUser,
    dto: SubmitProductDto = {},
  ): Promise<Product> {
    const product = await this.findOrFail(id);
    await this.assertCanManage(product, actor);

    if (product.approvalStatus === ProductApprovalStatus.DRAFT) {
      await this.completeDraft(product, actor, dto.stock);
      // A store manager's product goes live directly; a vendor's waits for an admin.
      const next = isStoreManager(actor)
        ? ProductApprovalStatus.APPROVED
        : ProductApprovalStatus.PENDING;
      await this.dataSource.transaction((em) =>
        this.transitionApproval(em, id, ProductApprovalStatus.DRAFT, next, actor.id, null),
      );
      return this.findOrFail(id);
    }

    // Approved products only return to review through a material edit, never by a manual submit.
    const resubmittable =
      product.approvalStatus === ProductApprovalStatus.REJECTED ||
      product.approvalStatus === ProductApprovalStatus.CHANGES_REQUESTED;
    if (!resubmittable) {
      throw new BadRequestException(
        'Only a rejected or changes-requested product can be resubmitted',
      );
    }

    await this.dataSource.transaction((em) =>
      this.transitionApproval(
        em,
        id,
        product.approvalStatus,
        ProductApprovalStatus.PENDING,
        actor.id,
        null,
      ),
    );
    return this.findOrFail(id);
  }

  /**
   * Checks a draft is complete before it is submitted. A product with no options gets one default
   * option that carries the price and the stock, so it can be bought like any other product.
   */
  private async completeDraft(
    product: Product,
    actor: AuthenticatedUser,
    stock: number | undefined,
  ): Promise<void> {
    if (product.basePrice === null) {
      throw new BadRequestException('Set the price before submitting the product.');
    }
    const imageCount = await this.imagesRepository.count({ where: { productId: product.id } });
    if (imageCount === 0) {
      throw new BadRequestException('Add at least one product image before submitting.');
    }

    const variantCount = await this.variantsRepository.count({ where: { productId: product.id } });
    if (variantCount > 0) return; // options carry their own stock

    if (stock === undefined) {
      throw new BadRequestException(
        'Enter how many units you have to sell, since this product has no options.',
      );
    }
    const sku = `${product.slug.toUpperCase().slice(0, 40)}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const variant = await this.createVariant(product.id, { sku, attributes: {} }, actor);
    if (stock > 0) {
      const place = product.vendorId
        ? await this.vendorBranchesService.primaryBranchIdFor(product.vendorId)
        : null;
      await this.inventoryService.restock(variant.id, place, stock, actor.id, 'Opening stock');
    }
  }

  /** Approval history, newest first. Admins see who made each change; vendors do not. */
  async approvalHistory(id: string, actor: AuthenticatedUser): Promise<ProductApprovalHistory[]> {
    const product = await this.findOrFail(id);
    await this.assertCanManage(product, actor);

    const rows = await this.dataSource.getRepository(ProductApprovalHistory).find({
      where: { productId: id },
      order: { createdAt: 'DESC' },
    });
    const isAdmin = isStoreManager(actor);
    return rows.map((row) => ({ ...row, actorUserId: isAdmin ? row.actorUserId : null }));
  }

  /**
   * Moves a product between approval states in `em`: one conditional update (so two racing
   * decisions cannot both apply), a history row, and an audit entry.
   */
  /**
   * Sets a variant's on-hand stock to an exact count. The change is applied through the inventory
   * ledger, so it is recorded as a manual correction. Owners and store managers only.
   */
  async setVariantStock(
    productId: string,
    variantId: string,
    branchId: string | undefined,
    quantity: number,
    actor: AuthenticatedUser,
    reason?: string,
  ): Promise<Inventory> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const variant = await this.variantsRepository.findOne({ where: { id: variantId, productId } });
    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }

    const place = await this.stockPlaceFor(product, branchId);
    const current = await this.inventoryService.getOrCreateByVariantId(variantId, place);
    const change = quantity - current.availableQuantity;
    if (change === 0) {
      return current;
    }
    return this.inventoryService.manualAdjustment(
      variantId,
      place,
      change,
      actor.id,
      reason?.trim() || 'Stock count updated by vendor',
    );
  }

  /** Vendor products are stocked per branch, so a branch is required. Store products have no branch. */
  private async stockPlaceFor(
    product: Product,
    branchId: string | undefined,
  ): Promise<string | null> {
    if (product.vendorId === null) {
      if (branchId) {
        throw new BadRequestException('Store products are stocked without a branch');
      }
      return null;
    }
    // No branch named: stock goes to the vendor's default branch (same rule as catalog import).
    const target = branchId ?? (await this.vendorBranchesService.defaultBranchIdFor(product.vendorId));
    if (!target) {
      throw new BadRequestException('Choose the branch this stock belongs to');
    }
    await this.vendorBranchesService.assertBranchOfVendor(target, product.vendorId);
    return target;
  }

  private async transitionApproval(
    em: EntityManager,
    productId: string,
    from: ProductApprovalStatus,
    to: ProductApprovalStatus,
    actorUserId: string | null,
    reason: string | null,
  ): Promise<void> {
    assertProductApprovalTransition(from, to);

    const keepsFeedback =
      to === ProductApprovalStatus.REJECTED || to === ProductApprovalStatus.CHANGES_REQUESTED;
    const result = await em
      .getRepository(Product)
      .update(
        { id: productId, approvalStatus: from },
        { approvalStatus: to, rejectionReason: keepsFeedback ? reason : null },
      );
    if (!result.affected) {
      throw new ConflictException(
        'This product changed while you were working on it. Reload and try again.',
      );
    }

    const history = em.getRepository(ProductApprovalHistory);
    await history.save(
      history.create({ productId, fromStatus: from, toStatus: to, actorUserId, reason }),
    );
    await this.auditLogService.record({
      actorUserId,
      action: `product.${to}`,
      entityName: 'Product',
      entityId: productId,
      previousValue: { approvalStatus: from },
      newValue: { approvalStatus: to, ...(reason ? { reason } : {}) },
    });
  }

  /**
   * A vendor's material change to an approved product sends it back for review. Admin edits never
   * do, since the admin is the reviewer.
   */
  private async sendForReapprovalIfApproved(
    em: EntityManager,
    product: Product,
    actor: AuthenticatedUser,
    reason: string,
  ): Promise<void> {
    if (isStoreManager(actor) || product.vendorId === null) {
      return;
    }
    if (product.approvalStatus !== ProductApprovalStatus.APPROVED) {
      return;
    }
    await this.transitionApproval(
      em,
      product.id,
      ProductApprovalStatus.APPROVED,
      ProductApprovalStatus.PENDING,
      actor.id,
      reason,
    );
  }

  countActive(): Promise<number> {
    return this.productsRepository.count({ where: { isActive: true } });
  }

  /** A vendor's own catalogue, including inactive listings  not the public storefront view. */
  /** The signed-in vendor's own products only, paged and filterable. */
  async listMine(
    actor: AuthenticatedUser,
    query: ListMyProductsQueryDto,
  ): Promise<PaginatedResult<Product>> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(actor.id);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: FindOptionsWhere<Product> = { vendorId };
    if (query.approvalStatus) where.approvalStatus = query.approvalStatus;
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.q?.trim())
      where.name = nameSearchWhere(query.q.trim(), { table: 'products', column: 'name' });

    const [items, total] = await this.productsRepository.findAndCount({
      where,
      relations: PRODUCT_RELATIONS,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const tiersByProduct = await this.loadPriceTiersFor(items.map((item) => item.id));
    return {
      items: items.map((item) => ({
        ...withStockSummary(item),
        priceTiers: tiersByProduct.get(item.id) ?? [],
      })),
      total,
      page,
      limit,
    };
  }

  /** Quantity tiers for several products in one query, keyed by product id. */
  async loadPriceTiersFor(
    productIds: string[],
  ): Promise<Map<string, { minQuantity: number; pricePerUnit: number }[]>> {
    const map = new Map<string, { minQuantity: number; pricePerUnit: number }[]>();
    if (productIds.length === 0) return map;
    const rows = await this.dataSource.getRepository(ProductPriceTier).find({
      where: { productId: In(productIds) },
      order: { minQuantity: 'ASC' },
    });
    for (const row of rows) {
      const list = map.get(row.productId) ?? [];
      list.push({ minQuantity: row.minQuantity, pricePerUnit: Number(row.pricePerUnit) });
      map.set(row.productId, list);
    }
    return map;
  }

  /**
   * Read-only report of variants that share a product and an attribute combination (after the same
   * normalisation the create/update guard uses). Nothing is changed: the vendor or admin fixes them in
   * the existing edit screens. Order-line counts show whether a variant has already been sold.
   */
  async duplicateVariantReport(): Promise<DuplicateVariantReport> {
    const rows: {
      id: string;
      product_id: string;
      product_name: string;
      sku: string;
      attributes: Record<string, string>;
      is_active: boolean;
      signature: string;
      available_quantity: number;
      order_item_count: number;
    }[] = await this.productsRepository.query(
      `WITH sig AS (
         SELECT v.id, v.product_id, v.sku, v.attributes, v.is_active,
                COALESCE((
                  SELECT string_agg(part, '|' ORDER BY part)
                    FROM (
                      SELECT lower(trim(regexp_replace(k, '\\s+', ' ', 'g')))
                             || '=' || lower(trim(regexp_replace(val, '\\s+', ' ', 'g'))) AS part
                        FROM jsonb_each_text(v.attributes) AS a(k, val)
                    ) parts
                ), '') AS signature
           FROM product_variants v
       ),
       dup AS (
         SELECT product_id, signature FROM sig GROUP BY product_id, signature HAVING COUNT(*) > 1
       )
       SELECT s.id, s.product_id, p.name AS product_name, s.sku, s.attributes, s.is_active, s.signature,
              COALESCE((SELECT SUM(i.available_quantity) FROM inventories i
                         WHERE i.product_variant_id = s.id), 0)::int AS available_quantity,
              ((SELECT COUNT(*) FROM order_items oi WHERE oi.product_variant_id = s.id)
               + (SELECT COUNT(*) FROM wholesale_order_items wi WHERE wi.product_variant_id = s.id))::int
                AS order_item_count
         FROM sig s
         JOIN dup d ON d.product_id = s.product_id AND d.signature = s.signature
         JOIN products p ON p.id = s.product_id
        ORDER BY p.name, s.product_id, s.signature, s.sku`,
    );

    const groups = new Map<string, DuplicateVariantGroup>();
    for (const row of rows) {
      const key = `${row.product_id}|${row.signature}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          productId: row.product_id,
          productName: row.product_name,
          attributes: row.signature,
          variants: [],
        };
        groups.set(key, group);
      }
      group.variants.push({
        id: row.id,
        sku: row.sku,
        attributes: row.attributes,
        isActive: row.is_active,
        availableQuantity: row.available_quantity,
        orderItemCount: row.order_item_count,
      });
    }
    const list = [...groups.values()];
    return { groups: list, total: list.length };
  }

  /** Product counts for the admin approval and status tabs, computed in SQL. */
  async adminCounts(): Promise<ProductAdminCounts> {
    const rows: { approval_status: ProductApprovalStatus; is_active: boolean; count: number }[] =
      await this.productsRepository.query(
        `SELECT approval_status, is_active, COUNT(*)::int AS count
           FROM products
          GROUP BY approval_status, is_active`,
      );
    const counts: ProductAdminCounts = {
      pending: 0,
      approved: 0,
      rejected: 0,
      changesRequested: 0,
      active: 0,
      inactive: 0,
    };
    for (const row of rows) {
      if (row.approval_status === ProductApprovalStatus.PENDING) counts.pending += row.count;
      if (row.approval_status === ProductApprovalStatus.APPROVED) counts.approved += row.count;
      if (row.approval_status === ProductApprovalStatus.REJECTED) counts.rejected += row.count;
      if (row.approval_status === ProductApprovalStatus.CHANGES_REQUESTED) {
        counts.changesRequested += row.count;
      }
      if (row.is_active) counts.active += row.count;
      else counts.inactive += row.count;
    }
    return counts;
  }

  async findOrFail(id: string): Promise<Product> {
    const product = await this.productsRepository.findOne({
      where: { id },
      relations: PRODUCT_RELATIONS,
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  /**
   * Storefront detail view. Anything not purchasable (pending, rejected, inactive,
   * or from an unapproved vendor) is reported as not found, and vendor and
   * moderation fields are stripped from the response.
   */
  /**
   * The owner's view of their own product in any state, including a draft the storefront hides.
   * Store managers can read any product. Carries the bulk prices, like the admin view.
   */
  async findManaged(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<Product & { priceTiers: { minQuantity: number; pricePerUnit: number }[] }> {
    const product = await this.findOrFail(id);
    await this.assertCanManage(product, actor);
    return { ...product, priceTiers: await this.loadPriceTiers(id) };
  }

  /** Admin view of any product in any approval or visibility state, with its vendor. */
  async findForAdmin(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<Product & { priceTiers: { minQuantity: number; pricePerUnit: number }[] }> {
    const product = await this.productsRepository.findOne({
      where: { id },
      relations: { ...PRODUCT_RELATIONS, vendor: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    // Vendor bank and tax details are reviewed under the VENDORS permission, not PRODUCTS.
    if (product.vendor && !hasPermission(actor, Permission.VENDORS)) {
      product.vendor = maskVendorFinance(product.vendor);
    }
    return { ...withStockSummary(product), priceTiers: await this.loadPriceTiers(id) };
  }

  async findPublicOrFail(
    id: string,
  ): Promise<Product & { priceTiers: { minQuantity: number; pricePerUnit: number }[] }> {
    const product = await this.productsRepository.findOne({
      where: { id },
      relations: { ...PRODUCT_RELATIONS, vendor: true },
    });
    if (!product || !isProductPurchasable(product)) {
      throw new NotFoundException('Product not found');
    }
    const priceTiers = await this.loadPriceTiers(id);
    return { ...product, rejectionReason: null, vendor: null, priceTiers };
  }

  /**
   * Two variants of one product with the same attribute values would show shoppers two identical
   * options, and only one of them could ever be chosen. Rejected here, ignoring case and spacing.
   */
  private async assertUniqueAttributes(
    productId: string,
    attributes: Record<string, string>,
    excludeVariantId?: string,
  ): Promise<void> {
    const siblings = await this.variantsRepository.find({
      where: { productId },
      select: { id: true, attributes: true },
    });
    if (findDuplicateAttributeVariant(siblings, attributes, excludeVariantId)) {
      throw new ConflictException(
        'Another variant of this product already has these attribute values. Change an attribute so each variant is distinct.',
      );
    }
  }

  async createVariant(
    productId: string,
    dto: CreateProductVariantDto,
    actor: AuthenticatedUser,
  ): Promise<ProductVariant> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);
    const problem = variantAttributeProblem(dto.attributes);
    if (problem) throw new BadRequestException(problem);
    const attributes = canonicaliseAttributes(dto.attributes);
    await this.assertUniqueAttributes(productId, attributes);

    // An option without its own price follows the product price. The first option of a product
    // with no price yet sets the product price.
    let price: number;
    let compareAtPrice: number | null;
    if (dto.price === undefined) {
      if (product.basePrice === null) {
        throw new BadRequestException('Set the product price in the Price step first.');
      }
      price = Number(product.basePrice);
      compareAtPrice = product.baseCompareAtPrice === null ? null : Number(product.baseCompareAtPrice);
    } else {
      price = dto.price;
      compareAtPrice = dto.compareAtPrice ?? null;
      if (product.basePrice === null) {
        await this.dataSource
          .getRepository(Product)
          .update(productId, { basePrice: price, baseCompareAtPrice: compareAtPrice });
        product.basePrice = price;
        product.baseCompareAtPrice = compareAtPrice;
      }
    }
    const priced = this.optionPricing(product, price, compareAtPrice);

    const variant = await this.variantsRepository.save(
      this.variantsRepository.create({
        productId,
        sku: dto.sku,
        attributes,
        price: priced.price,
        compareAtPrice: priced.compareAtPrice,
        priceIsOverride: priced.priceIsOverride,
        isWholesaleEligible: dto.isWholesaleEligible ?? false,
        wholesaleMoq: dto.wholesaleMoq ?? null,
      }),
    );
    await this.refreshMinPrice(this.dataSource.manager, productId);
    // Vendor stock starts in the vendor's main branch; store stock has no branch.
    const place = product.vendorId
      ? await this.vendorBranchesService.primaryBranchIdFor(product.vendorId)
      : null;
    await this.inventoryService.initializeForVariant(variant.id, place);

    return variant;
  }

  async updateVariant(
    productId: string,
    variantId: string,
    dto: UpdateProductVariantDto,
    actor: AuthenticatedUser,
  ): Promise<ProductVariant> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const variant = await this.findVariantOrFail(productId, variantId);
    // Attributes are checked only when they actually change, so an existing free-text name that
    // was saved before the rule still lets the vendor change its price or stock.
    let patch: UpdateProductVariantDto = dto;
    if (dto.attributes !== undefined) {
      const attributes = canonicaliseAttributes(dto.attributes);
      const changed =
        attributeSignature(attributes) !== attributeSignature(variant.attributes);
      if (changed) {
        const problem = variantAttributeProblem(dto.attributes);
        if (problem) throw new BadRequestException(problem);
      }
      await this.assertUniqueAttributes(productId, attributes, variant.id);
      patch = { ...dto, attributes };
    }
    const threshold = this.configService.get('catalog', {
      infer: true,
    }).priceChangeReapprovalPercent;

    // Price rules: "usesProductPrice" returns the option to the product price; otherwise a price or
    // compare-at price the vendor sends is kept on the option, and anything not sent stays as it is.
    const { usesProductPrice, ...fields } = patch;
    let priced: { price: number; compareAtPrice: number | null; priceIsOverride: boolean };
    if (usesProductPrice === true) {
      if (product.basePrice === null) {
        throw new BadRequestException('Set the product price in the Price step first.');
      }
      priced = this.optionPricing(
        product,
        Number(product.basePrice),
        product.baseCompareAtPrice === null ? null : Number(product.baseCompareAtPrice),
      );
    } else {
      priced = this.optionPricing(
        product,
        dto.price ?? Number(variant.price),
        dto.compareAtPrice !== undefined ? (dto.compareAtPrice ?? null) : (variant.compareAtPrice === null ? null : Number(variant.compareAtPrice)),
      );
    }

    await this.dataSource.transaction(async (em) => {
      await em.getRepository(ProductVariant).update(variant.id, {
        ...fields,
        price: priced.price,
        compareAtPrice: priced.compareAtPrice,
        priceIsOverride: priced.priceIsOverride,
      });
      await this.refreshMinPrice(em, productId);

      const priceChanged =
        priced.price !== Number(variant.price) &&
        isMaterialPriceChange(Number(variant.price), priced.price, threshold);
      if (priceChanged) {
        await this.sendForReapprovalIfApproved(
          em,
          product,
          actor,
          `Price changed from ${variant.price} to ${priced.price}`,
        );
      }
    });
    return this.findVariantOrFail(productId, variantId);
  }

  /**
   * Recomputes products.min_price from the product's active variants. Call after every
   * variant write (create, price change, activation change) so the storefront sort stays correct.
   */
  /**
   * Checks an option's price against the product's, and says whether the option has its own price.
   * An option that matches the product price and crossed-out price follows the product (no override).
   */
  private optionPricing(
    product: Product,
    price: number,
    compareAtPrice: number | null,
  ): { price: number; compareAtPrice: number | null; priceIsOverride: boolean } {
    if (!(price > 0)) {
      throw new BadRequestException('The price must be greater than zero.');
    }
    if (compareAtPrice !== null && compareAtPrice <= price) {
      throw new BadRequestException('The crossed-out price must be higher than the price.');
    }
    const basePrice = product.basePrice === null ? null : Number(product.basePrice);
    const baseCompare = product.baseCompareAtPrice === null ? null : Number(product.baseCompareAtPrice);
    const priceIsOverride =
      basePrice !== null && (price !== basePrice || compareAtPrice !== baseCompare);
    return { price, compareAtPrice, priceIsOverride };
  }

  /**
   * Saves the product's price, crossed-out price and quantity tiers in one transaction. Options
   * without their own price move to the new price. A material change goes back for re-approval,
   * the same as a variant price change.
   */
  async updateProductPricing(
    productId: string,
    dto: UpdateProductPricingDto,
    actor: AuthenticatedUser,
  ): Promise<{
    price: number;
    compareAtPrice: number | null;
    tiers: { minQuantity: number; pricePerUnit: number }[];
    /** Non-blocking notes, e.g. a bulk price that an option's own price already beats. */
    warnings: string[];
  }> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const compareAtPrice = dto.compareAtPrice ?? null;
    const priced = this.optionPricing(product, dto.price, compareAtPrice);
    const tierError = tierProblem(dto.tiers, dto.price);
    if (tierError) throw new BadRequestException(tierError);
    const tiers = [...dto.tiers]
      .sort((a, b) => a.minQuantity - b.minQuantity)
      .map((tier) => ({ minQuantity: tier.minQuantity, pricePerUnit: tier.pricePerUnit }));

    const threshold = this.configService.get('catalog', {
      infer: true,
    }).priceChangeReapprovalPercent;
    const previousBase = product.basePrice === null ? null : Number(product.basePrice);

    await this.dataSource.transaction(async (em) => {
      await em.getRepository(Product).update(productId, {
        basePrice: priced.price,
        baseCompareAtPrice: priced.compareAtPrice,
      });
      await em.query(
        `UPDATE product_variants SET price = $1, compare_at_price = $2
          WHERE product_id = $3 AND price_is_override = false`,
        [priced.price, priced.compareAtPrice, productId],
      );
      await em.getRepository(ProductPriceTier).delete({ productId });
      if (tiers.length > 0) {
        await em.getRepository(ProductPriceTier).insert(
          tiers.map((tier) => ({ productId, ...tier })),
        );
      }
      await this.refreshMinPrice(em, productId);

      if (previousBase !== null && isMaterialPriceChange(previousBase, priced.price, threshold)) {
        await this.sendForReapprovalIfApproved(
          em,
          product,
          actor,
          `Price changed from ${previousBase} to ${priced.price}`,
        );
      }
    });

    // Only options with their own price can beat a bulk price. Their prices are not changed by this save.
    const overridePrices = (product.variants ?? [])
      .filter((variant) => variant.isActive && variant.priceIsOverride)
      .map((variant) => Number(variant.price));
    const warnings = tierWarnings(tiers, overridePrices);

    return { price: priced.price, compareAtPrice: priced.compareAtPrice, tiers, warnings };
  }

  /** The product's quantity tiers, lowest minimum first. Public: shown on the product page. */
  async loadPriceTiers(productId: string): Promise<{ minQuantity: number; pricePerUnit: number }[]> {
    const rows = await this.dataSource.getRepository(ProductPriceTier).find({
      where: { productId },
      order: { minQuantity: 'ASC' },
    });
    return rows.map((row) => ({ minQuantity: row.minQuantity, pricePerUnit: Number(row.pricePerUnit) }));
  }

  async refreshMinPrice(em: EntityManager, productId: string): Promise<void> {
    await em.query(
      `UPDATE products
          SET min_price = (SELECT MIN(price) FROM product_variants WHERE product_id = $1 AND is_active = true)
        WHERE id = $1`,
      [productId],
    );
  }

  async findVariantOrFail(productId: string, variantId: string): Promise<ProductVariant> {
    const variant = await this.variantsRepository.findOne({ where: { id: variantId } });
    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }
    if (variant.productId !== productId) {
      throw new ForbiddenException('This variant does not belong to the given product');
    }
    return variant;
  }

  async addImage(
    productId: string,
    fileBuffer: Buffer,
    actor: AuthenticatedUser,
  ): Promise<ProductImage> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const uploaded = await this.mediaService.uploadImage(fileBuffer, 'product-images');
    const existingCount = await this.imagesRepository.count({ where: { productId } });

    return this.dataSource.transaction(async (em) => {
      const image = await em.getRepository(ProductImage).save(
        em.getRepository(ProductImage).create({
          productId,
          url: uploaded.url,
          publicId: uploaded.publicId,
          isPrimary: existingCount === 0,
        }),
      );
      await this.sendForReapprovalIfApproved(em, product, actor, 'Image added');
      return image;
    });
  }

  /**
   * Adds a gallery image by pasted link. The link is validated and stored as given; the server
   * does not fetch it, so no bytes are downloaded and no Cloudinary id exists for it.
   */
  async addImageFromUrl(
    productId: string,
    rawUrl: string,
    actor: AuthenticatedUser,
  ): Promise<ProductImage> {
    const url = this.requireValidImageUrl(rawUrl);
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const existingCount = await this.imagesRepository.count({ where: { productId } });
    return this.dataSource.transaction(async (em) => {
      const image = await em.getRepository(ProductImage).save(
        em.getRepository(ProductImage).create({
          productId,
          url,
          publicId: null,
          isPrimary: existingCount === 0,
        }),
      );
      await this.sendForReapprovalIfApproved(em, product, actor, 'Image added by link');
      return image;
    });
  }

  /** Sets a variant's photo by pasted link. Any uploaded photo it replaces is removed from Cloudinary. */
  async setVariantImageFromUrl(
    productId: string,
    variantId: string,
    rawUrl: string,
    actor: AuthenticatedUser,
  ): Promise<ProductVariant> {
    const url = this.requireValidImageUrl(rawUrl);
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);
    const variant = await this.findVariantWithImageOrFail(productId, variantId);

    const previousPublicId = variant.imagePublicId;
    await this.dataSource.transaction(async (em) => {
      await em.getRepository(ProductVariant).update(variant.id, {
        imageUrl: url,
        imagePublicId: null,
      });
      await this.sendForReapprovalIfApproved(em, product, actor, 'Variant image set by link');
    });
    if (previousPublicId) {
      await this.mediaService.deleteImage(previousPublicId).catch(() => undefined);
    }
    return this.findVariantOrFail(productId, variantId);
  }

  private requireValidImageUrl(raw: string): string {
    const result = validateExternalImageUrl(raw);
    if (!result.ok) {
      throw new BadRequestException(result.message);
    }
    return result.url;
  }

  /** Loads a variant including its Cloudinary id (hidden from normal reads) for replace and delete. */
  private async findVariantWithImageOrFail(
    productId: string,
    variantId: string,
  ): Promise<ProductVariant> {
    const variant = await this.variantsRepository
      .createQueryBuilder('v')
      .addSelect('v.imagePublicId')
      .where('v.id = :id', { id: variantId })
      .getOne();
    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }
    if (variant.productId !== productId) {
      throw new ForbiddenException('This variant does not belong to the given product');
    }
    return variant;
  }

  /** Sets or replaces the optional photo for one variant. The old Cloudinary file is removed after the swap. */
  async setVariantImage(
    productId: string,
    variantId: string,
    fileBuffer: Buffer,
    actor: AuthenticatedUser,
  ): Promise<ProductVariant> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);
    const variant = await this.findVariantWithImageOrFail(productId, variantId);

    const uploaded = await this.mediaService.uploadImage(fileBuffer, 'variant-images');
    const previousPublicId = variant.imagePublicId;
    await this.dataSource.transaction(async (em) => {
      await em.getRepository(ProductVariant).update(variant.id, {
        imageUrl: uploaded.url,
        imagePublicId: uploaded.publicId,
      });
      await this.sendForReapprovalIfApproved(em, product, actor, 'Variant image changed');
    });
    // The record already points at the new file, so a failed delete only leaves an unused file behind.
    if (previousPublicId) {
      await this.mediaService.deleteImage(previousPublicId).catch(() => undefined);
    }
    return this.findVariantOrFail(productId, variantId);
  }

  /** Removes a variant's photo. The variant then falls back to the product gallery. */
  async removeVariantImage(
    productId: string,
    variantId: string,
    actor: AuthenticatedUser,
  ): Promise<void> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);
    const variant = await this.findVariantWithImageOrFail(productId, variantId);
    if (!variant.imageUrl) return;

    // Link-based photos have no Cloudinary id, so only the link is cleared for them.
    if (variant.imagePublicId) {
      await this.mediaService.deleteImage(variant.imagePublicId);
    }
    await this.dataSource.transaction(async (em) => {
      await em.getRepository(ProductVariant).update(variant.id, {
        imageUrl: null,
        imagePublicId: null,
      });
      await this.sendForReapprovalIfApproved(em, product, actor, 'Variant image removed');
    });
  }

  async removeImage(productId: string, imageId: string, actor: AuthenticatedUser): Promise<void> {
    const product = await this.findOrFail(productId);
    await this.assertCanManage(product, actor);
    this.assertDirectEditAllowed(product, actor);

    const image = await this.imagesRepository.findOne({ where: { id: imageId } });
    if (!image || image.productId !== productId) {
      throw new NotFoundException('Image not found for this product');
    }

    if (image.publicId) {
      await this.mediaService.deleteImage(image.publicId);
    }
    await this.dataSource.transaction(async (em) => {
      await em.getRepository(ProductImage).delete(imageId);
      await this.sendForReapprovalIfApproved(em, product, actor, 'Image removed');
    });
  }

  private async generateUniqueSlug(name: string): Promise<string> {
    const base = slugify(name);
    let candidate = base;
    let suffix = 1;

    while (await this.productsRepository.findOne({ where: { slug: candidate } })) {
      suffix += 1;
      candidate = `${base}-${suffix}`;
    }

    return candidate;
  }

  /** Vendors (retail or wholesale) get their own approved vendor id as the product's owner; admins create platform (unowned) products. */
  private async resolveOwnVendorId(actor: AuthenticatedUser): Promise<string | null> {
    if (actor.role === UserRole.VENDOR || actor.role === UserRole.WHOLESALE_VENDOR) {
      return this.vendorsService.getApprovedVendorIdForUser(actor.id);
    }
    return null;
  }

  private async assertCanManage(product: Product, actor: AuthenticatedUser): Promise<void> {
    if (isStoreManager(actor)) {
      return;
    }
    if (product.vendorId === null) {
      throw new ForbiddenException('Only a super admin can manage a platform-owned product');
    }

    const ownVendorId = await this.vendorsService.getApprovedVendorIdForUser(actor.id);
    if (product.vendorId !== ownVendorId) {
      throw new ForbiddenException('You do not have permission to manage this product');
    }
  }

  /**
   * Admins change vendor products only through a change request the vendor accepts. Applies to
   * every direct edit: details, variants, stock and images.
   */
  private assertDirectEditAllowed(product: Product, actor: AuthenticatedUser): void {
    if (!canEditDirectly(product.vendorId, isStoreManager(actor))) {
      throw new ForbiddenException(
        'This product belongs to a vendor. Send a change request, and the vendor will accept or reject it.',
      );
    }
  }
}
