import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  Min,
  ValidateNested,
} from 'class-validator';

export class ProductPriceTierDto {
  @ApiProperty({ example: 15, description: 'Minimum number of items in the cart, across all options' })
  @IsInt()
  @Min(2)
  minQuantity: number;

  @ApiProperty({ example: 180, description: 'Price per item from this quantity' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  pricePerUnit: number;
}

/** The product's price, compare-at price and quantity tiers, saved together in one request. */
export class UpdateProductPricingDto {
  @ApiProperty({ example: 200, description: 'Price per item. Options without their own price follow it.' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  price: number;

  @ApiPropertyOptional({ example: 250, description: 'Crossed-out price. Must be above the price.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  compareAtPrice?: number | null;

  @ApiProperty({ type: [ProductPriceTierDto], description: 'Quantity tiers, at most 10' })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ProductPriceTierDto)
  tiers: ProductPriceTierDto[];
}
