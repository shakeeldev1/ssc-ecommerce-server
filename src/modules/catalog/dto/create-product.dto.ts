import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateProductDto {
  @ApiProperty({ example: 'Classic Cotton T-Shirt' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty()
  @IsUUID()
  categoryId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isStudentDiscountEligible?: boolean;

  /** Card-holder discount the vendor funds on this product, 0 to 100 (commission design, section 16.1). */
  @ApiPropertyOptional({ example: 15, description: 'Card-holder discount the vendor funds (0 to 100)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  vendorCardDiscountPercent?: number | null;

  @ApiPropertyOptional({ example: { Material: 'Cotton', Weight: '200g' } })
  @IsOptional()
  @IsObject()
  specifications?: Record<string, string>;

  /** Price per item. Required: a product is priced when it is created, and options follow it. */
  @ApiProperty({ example: 200, description: 'Price per item (greater than zero)' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Enter the price per item (a number, such as 200).' })
  @IsPositive({ message: 'The price must be greater than zero.' })
  price: number;

  /** Crossed-out price. Must be above the price when given. */
  @ApiPropertyOptional({ example: 250, description: 'Crossed-out price, above the price' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  compareAtPrice?: number | null;
}

/** Sent when a draft is submitted for review. Stock is needed only for a product without options. */
export class SubmitProductDto {
  @ApiPropertyOptional({
    example: 40,
    description: 'Units on hand, for a product without options (whole number, zero or more)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;
}
