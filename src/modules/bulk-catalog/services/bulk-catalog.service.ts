import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { ProductsService } from '@/modules/catalog/products.service';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { UpdateProductDto } from '@/modules/catalog/dto/update-product.dto';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { VendorsService } from '@/modules/vendors/vendors.service';
import {
  BulkProductAction,
  BulkProductActiveDto,
  BulkProductStatusDto,
  BulkStockDto,
} from '@/modules/bulk-catalog/dto/bulk-catalog.dto';

export interface BulkRowResult {
  id?: string;
  sku?: string;
  ok: boolean;
  error?: string;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : 'Could not be updated');

/**
 * Bulk product actions. Each row runs through the same product methods as the single-product
 * routes, so approval rules, ownership checks and audit records apply to every row.
 */
@Injectable()
export class BulkCatalogService {
  constructor(
    private readonly products: ProductsService,
    private readonly vendors: VendorsService,
    private readonly branches: VendorBranchesService,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
  ) {}

  /** Admin: approve, reject, activate or deactivate many products. */
  async setProductStatus(dto: BulkProductStatusDto, actor: AuthenticatedUser): Promise<{ results: BulkRowResult[] }> {
    const reason = dto.reason?.trim() ?? '';
    if (dto.action === BulkProductAction.REJECT && !reason) {
      throw new BadRequestException('A reason is required to reject products');
    }

    const results: BulkRowResult[] = [];
    for (const id of [...new Set(dto.ids)]) {
      try {
        switch (dto.action) {
          case BulkProductAction.APPROVE:
            await this.products.setApproval(id, ProductApprovalStatus.APPROVED, actor);
            break;
          case BulkProductAction.REJECT:
            await this.products.setApproval(id, ProductApprovalStatus.REJECTED, actor, reason);
            break;
          case BulkProductAction.ACTIVATE:
            await this.products.update(id, { isActive: true } as UpdateProductDto, actor);
            break;
          case BulkProductAction.DEACTIVATE:
            await this.products.update(id, { isActive: false } as UpdateProductDto, actor);
            break;
        }
        results.push({ id, ok: true });
      } catch (error) {
        results.push({ id, ok: false, error: messageOf(error) });
      }
    }
    return { results };
  }

  /** Vendor: show or hide many of its own products. Ownership is checked for each row. */
  async setActive(dto: BulkProductActiveDto, actor: AuthenticatedUser): Promise<{ results: BulkRowResult[] }> {
    const results: BulkRowResult[] = [];
    for (const id of [...new Set(dto.ids)]) {
      try {
        await this.products.update(id, { isActive: dto.active } as UpdateProductDto, actor);
        results.push({ id, ok: true });
      } catch (error) {
        results.push({ id, ok: false, error: messageOf(error) });
      }
    }
    return { results };
  }

  /**
   * Vendor: set absolute stock by SKU. Goes through the same stock method as the single
   * variant route, so audit rows are written and only the vendor's own SKUs can change.
   */
  async setStock(dto: BulkStockDto, actor: AuthenticatedUser): Promise<{ results: BulkRowResult[] }> {
    const vendorId = await this.vendors.getApprovedVendorIdForUser(actor.id);
    const results: BulkRowResult[] = [];

    for (const row of dto.rows) {
      try {
        const variant = await this.variantsRepository.findOne({
          where: { sku: row.sku },
          relations: { product: true },
        });
        if (!variant) throw new NotFoundException(`SKU "${row.sku}" was not found`);
        if (row.branchId) {
          await this.branches.assertBranchOfVendor(row.branchId, vendorId);
        }
        await this.products.setVariantStock(
          variant.productId,
          variant.id,
          row.branchId,
          row.quantity,
          actor,
          'Bulk stock update',
        );
        results.push({ sku: row.sku, ok: true });
      } catch (error) {
        results.push({ sku: row.sku, ok: false, error: messageOf(error) });
      }
    }
    return { results };
  }
}
