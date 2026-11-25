import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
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
}
