import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { escapeLike } from '@/common/utils/escape-like.util';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import { VendorStatus } from '@/modules/vendors/enums/vendor-status.enum';
import { ListWholesaleVariantsQueryDto } from '@/modules/wholesale/dto/list-wholesale-variants-query.dto';

@Injectable()
export class WholesaleCatalogueService {
  constructor(
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
  ) {}

  /**
   * The wholesale storefront: only variants a vendor has explicitly opened up for bulk/RFQ
   * purchase, and only when the product is approved and its vendor (if any) is approved.
   */
  async browse(query: ListWholesaleVariantsQueryDto): Promise<PaginatedResult<ProductVariant>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.variantsRepository
      .createQueryBuilder('variant')
      .innerJoinAndSelect('variant.product', 'product')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoin('product.vendor', 'vendor')
      .where('variant.isWholesaleEligible = :eligible', { eligible: true })
      .andWhere('variant.isActive = :variantActive', { variantActive: true })
      .andWhere('product.isActive = :productActive', { productActive: true })
      .andWhere('product.approvalStatus = :approved', {
        approved: ProductApprovalStatus.APPROVED,
      })
      .andWhere('(product.vendorId IS NULL OR vendor.status = :vendorApproved)', {
        vendorApproved: VendorStatus.APPROVED,
      });

    if (query.categoryId) {
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    if (query.brandId) qb.andWhere('product.brandId = :brandId', { brandId: query.brandId });
    if (query.search) {
      qb.andWhere('product.name ILIKE :search', { search: `%${escapeLike(query.search)}%` });
    }

    const [items, total] = await qb
      .orderBy('variant.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items, total, page, limit };
  }
}
