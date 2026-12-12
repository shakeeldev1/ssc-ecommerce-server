import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateProductVariantDto } from '@/modules/catalog/dto/create-product-variant.dto';

export class UpdateProductVariantDto extends PartialType(CreateProductVariantDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** true returns this option to the product price (clears its own price). */
  @ApiPropertyOptional({ description: 'true to use the product price for this option again' })
  @IsOptional()
  @IsBoolean()
  usesProductPrice?: boolean;
}
