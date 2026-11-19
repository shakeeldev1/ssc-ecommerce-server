import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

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
}
