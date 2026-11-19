import { ApiPropertyOptional, ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';

export class CreatePartnerOfferDto {
  @ApiProperty({ example: 'Student lunch deal' })
  @IsString()
  @Length(2, 120)
  name: string;

  @ApiPropertyOptional({ description: 'Leave empty for all branches' })
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiProperty({ enum: PartnerOfferDiscountType })
  @IsEnum(PartnerOfferDiscountType)
  discountType: PartnerOfferDiscountType;

  @ApiProperty({ example: 10, description: 'Percent (0 to 100) or currency units' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9_999_999_999.99)
  value: number;

  @ApiPropertyOptional({ description: 'Cap on a percent discount. Not used for fixed offers.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9_999_999_999.99)
  maxDiscountAmount?: number | null;

  @ApiPropertyOptional({ example: 500, description: 'Smallest bill the offer applies to' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999_999.99)
  minBillAmount?: number;

  @ApiPropertyOptional({ example: '2026-12-01T00:00:00+05:00' })
  @IsOptional()
  @IsISO8601()
  validFrom?: string | null;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59+05:00' })
  @IsOptional()
  @IsISO8601()
  validTo?: string | null;

  @ApiPropertyOptional({ description: 'Higher priority wins a tie in the discount amount' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  priority?: number;
}

export class UpdatePartnerOfferDto extends PartialType(CreatePartnerOfferDto) {
  @ApiPropertyOptional({ enum: PartnerOfferStatus })
  @IsOptional()
  @IsEnum(PartnerOfferStatus)
  status?: PartnerOfferStatus;
}

export class SetPartnerOfferStatusDto {
  @ApiProperty({ enum: PartnerOfferStatus })
  @IsEnum(PartnerOfferStatus)
  status: PartnerOfferStatus;
}
