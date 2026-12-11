import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';

export enum SortOption {
  RELEVANCE = 'relevance',
  PRICE_ASC = 'price-asc',
  PRICE_DESC = 'price-desc',
  NEWEST = 'newest',
  RATING = 'rating',
}

/** Who owns the product: the store itself, or a vendor. */
export enum ProductOwnership {
  PLATFORM = 'platform',
  VENDOR = 'vendor',
}

export class ListProductsQueryDto {
  @ApiPropertyOptional({
    enum: ProductOwnership,
    description: 'platform = products the store owns; vendor = products from any vendor',
  })
  @IsOptional()
  @IsEnum(ProductOwnership)
  ownership?: ProductOwnership;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional({
    description: 'Only this vendor’s products (omit for platform + all vendors)',
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj.isStudentDiscountEligible;
    if (raw === undefined) return undefined;
    return raw === 'true' || raw === true;
  })
  @IsBoolean()
  isStudentDiscountEligible?: boolean;

  @ApiPropertyOptional({ description: 'Case-insensitive match against the product name' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    enum: SortOption,
    default: 'relevance',
    description: 'Sort products by relevance, price, newest, or rating',
  })
  @IsOptional()
  @IsEnum(SortOption)
  sort?: SortOption = SortOption.RELEVANCE;

  // ---- Admin list filters (ignored by the storefront) ----

  @ApiPropertyOptional({ enum: ProductApprovalStatus })
  @IsOptional()
  @IsEnum(ProductApprovalStatus)
  approvalStatus?: ProductApprovalStatus;

  @ApiPropertyOptional({ description: 'true = live listings, false = inactive or draft' })
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj.isActive;
    if (raw === undefined) return undefined;
    return raw === 'true' || raw === true;
  })
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Trigram match on the product name (admin list)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ['createdAt', 'name', 'price'], default: 'createdAt' })
  @IsOptional()
  @IsIn(['createdAt', 'name', 'price'])
  sortBy?: 'createdAt' | 'name' | 'price';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}

/** The vendor's own product list: paged, with search and the same status filters as the admin list. */
export class ListMyProductsQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Name search' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ProductApprovalStatus })
  @IsOptional()
  @IsEnum(ProductApprovalStatus)
  approvalStatus?: ProductApprovalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj.isActive;
    if (raw === undefined) return undefined;
    return raw === 'true' || raw === true;
  })
  @IsBoolean()
  isActive?: boolean;
}

/** Product counts for the admin tabs. */
export interface ProductAdminCounts {
  pending: number;
  approved: number;
  rejected: number;
  changesRequested: number;
  active: number;
  inactive: number;
}

/** One attribute combination that more than one variant of the same product uses. */
export interface DuplicateVariantGroup {
  productId: string;
  productName: string;
  /** Normalised signature, e.g. "color=red|size=m". */
  attributes: string;
  variants: {
    id: string;
    sku: string;
    attributes: Record<string, string>;
    isActive: boolean;
    availableQuantity: number;
    /** Order lines (retail and wholesale) that reference this variant. */
    orderItemCount: number;
  }[];
}

/** Read-only report of duplicate variants (admin). */
export interface DuplicateVariantReport {
  groups: DuplicateVariantGroup[];
  total: number;
}
