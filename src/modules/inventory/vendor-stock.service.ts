import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { escapeLike } from '@/common/utils/escape-like.util';
import { nameSearchParams, nameSearchSql } from '@/common/utils/name-search.util';
import {
  SetBranchStockDto,
  TransferBranchStockDto,
} from '@/modules/inventory/dto/vendor-stock.dto';
import { VendorStockQueryDto } from '@/modules/inventory/dto/vendor-stock-query.dto';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { stockStatusFor, type StockStatus } from '@/modules/inventory/utils/stock-allocation.util';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { VendorsService } from '@/modules/vendors/vendors.service';

/** One branch's stock of one variant, as shown in the vendor's stock screen. */
export interface VendorStockPlace {
  branchId: string;
  availableQuantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  totalSoldQuantity: number;
  lowStockThreshold: number;
  status: StockStatus;
}

/** A vendor variant with its stock at each branch that holds it. Branches without stock are absent. */
export interface VendorStockRow {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  attributes: Record<string, string>;
  places: VendorStockPlace[];
}

export interface VendorStockOverview {
  branches: VendorBranch[];
  /** Only the requested page of variants. */
  variants: VendorStockRow[];
  /** Variants matching the search and filter, across all pages. */
  total: number;
  page: number;
  limit: number;
}

const toPlace = (row: Inventory): VendorStockPlace => ({
  branchId: row.branchId as string,
  availableQuantity: row.availableQuantity,
  reservedQuantity: row.reservedQuantity,
  damagedQuantity: row.damagedQuantity,
  totalSoldQuantity: row.totalSoldQuantity,
  lowStockThreshold: row.lowStockThreshold,
  status: stockStatusFor(row.availableQuantity, row.lowStockThreshold),
});

/**
 * A vendor's branch stock. Every call checks that the variant belongs to one of the vendor's
 * products and that each branch belongs to the vendor, so one vendor can never touch another's stock.
 */
@Injectable()
export class VendorStockService {
  constructor(
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    @InjectRepository(Inventory)
    private readonly inventoryRepository: Repository<Inventory>,
    private readonly vendorsService: VendorsService,
    private readonly vendorBranchesService: VendorBranchesService,
    private readonly inventoryService: InventoryService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async overview(userId: string, query: VendorStockQueryDto = {}): Promise<VendorStockOverview> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const term = query.q?.trim() ?? '';
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const branches = await this.vendorBranchesService.listMine(userId);
    const branchIds = branches.map((branch) => branch.id);

    // Filtering, counting and paging all happen in SQL, scoped to the vendor's own products.
    const builder = this.variantsRepository
      .createQueryBuilder('variant')
      .innerJoinAndSelect('variant.product', 'product')
      .where('product.vendorId = :vendorId', { vendorId });

    if (term) {
      builder.andWhere(
        `(variant.sku ILIKE :skuLike OR ${nameSearchSql('product.name', 'nameLike', 'nameTerm', { table: 'products', column: 'name' })})`,
        { skuLike: `%${escapeLike(term)}%`, ...nameSearchParams(term, 'nameLike', 'nameTerm') },
      );
    }

    if (query.lowOnly) {
      if (branchIds.length > 0) {
        builder.andWhere(
          `EXISTS (
             SELECT 1 FROM inventories inv
             WHERE inv.product_variant_id = variant.id
               AND inv.branch_id IN (:...branchIds)
               AND (inv.available_quantity <= 0 OR inv.available_quantity <= inv.low_stock_threshold)
           )`,
          { branchIds },
        );
      } else {
        builder.andWhere('1 = 0');
      }
    }

    const total = await builder.clone().getCount();
    const variants = await builder
      .orderBy('variant.sku', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    // Stock rows are loaded only for the variants on this page.
    const pageIds = variants.map((variant) => variant.id);
    const rows =
      branchIds.length > 0 && pageIds.length > 0
        ? await this.inventoryRepository.find({
            where: {
              productVariantId: In(pageIds),
              branchId: In(branchIds),
            },
          })
        : [];

    return {
      branches,
      variants: variants.map((variant) => ({
        variantId: variant.id,
        productId: variant.productId,
        productName: variant.product?.name ?? variant.sku,
        sku: variant.sku,
        attributes: variant.attributes,
        places: rows.filter((row) => row.productVariantId === variant.id).map(toPlace),
      })),
      total,
      page,
      limit,
    };
  }

  /** Sets the units on hand at one branch. Creates the branch's stock row if it does not have one. */
  async setQuantity(
    userId: string,
    variantId: string,
    branchId: string,
    dto: SetBranchStockDto,
  ): Promise<Inventory> {
    await this.assertOwnership(userId, variantId, branchId);
    const current = await this.inventoryService.getOrCreateByVariantId(variantId, branchId);
    const change = dto.quantity - current.availableQuantity;
    if (change === 0) {
      return current;
    }
    return this.inventoryService.manualAdjustment(
      variantId,
      branchId,
      change,
      userId,
      dto.reason?.trim() || 'Stock count updated by vendor',
    );
  }

  async transfer(userId: string, dto: TransferBranchStockDto): Promise<void> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    await this.assertVariantOfVendor(vendorId, dto.variantId);
    await this.vendorBranchesService.assertBranchOfVendor(dto.fromBranchId, vendorId);
    await this.vendorBranchesService.assertBranchOfVendor(dto.toBranchId, vendorId);

    await this.inventoryService.transferStock(
      dto.variantId,
      dto.fromBranchId,
      dto.toBranchId,
      dto.quantity,
      userId,
      dto.reason?.trim() || undefined,
    );
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor_stock.transferred',
      entityName: 'ProductVariant',
      entityId: dto.variantId,
      newValue: {
        fromBranchId: dto.fromBranchId,
        toBranchId: dto.toBranchId,
        quantity: dto.quantity,
      },
    });
  }

  /** Movement history for one variant at one branch, newest first. */
  async history(
    userId: string,
    variantId: string,
    branchId: string,
  ): Promise<InventoryAdjustment[]> {
    await this.assertOwnership(userId, variantId, branchId);
    return this.inventoryService.listAdjustments(variantId, branchId);
  }

  private async assertOwnership(userId: string, variantId: string, branchId: string) {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    await this.assertVariantOfVendor(vendorId, variantId);
    await this.vendorBranchesService.assertBranchOfVendor(branchId, vendorId);
    return vendorId;
  }

  private async assertVariantOfVendor(vendorId: string, variantId: string): Promise<void> {
    const variant = await this.variantsRepository.findOne({
      where: { id: variantId, product: { vendorId } },
    });
    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }
  }
}
