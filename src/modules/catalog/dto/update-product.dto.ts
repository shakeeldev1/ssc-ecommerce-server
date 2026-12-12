import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateProductDto } from '@/modules/catalog/dto/create-product.dto';

/**
 * Price is changed through the pricing endpoint only, so the create-time price fields are not
 * accepted here (the whitelist rejects them on PATCH).
 */
export class UpdateProductDto extends PartialType(
  OmitType(CreateProductDto, ['price', 'compareAtPrice'] as const),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
