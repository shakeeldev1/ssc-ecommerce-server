import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
} from 'class-validator';

/**
 * A card redemption at a partner, before it is confirmed. Staff enter the card and the bill. The
 * offer is optional: when it is left out, the best offer for the bill is used.
 * Exactly one of cardNumber or qrToken must be supplied; the service enforces that.
 */
export class PartnerRedemptionDto {
  @ApiPropertyOptional({ example: '7727720112345678' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  cardNumber?: string;

  @ApiPropertyOptional({ description: 'Token read from the cardholder QR code' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  qrToken?: string;

  @ApiProperty({ example: 1500.5, description: 'Gross bill before discount' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(9_999_999_999.99)
  billAmount: number;

  @ApiPropertyOptional({ description: 'Offer chosen by staff. Leave out to use the best offer.' })
  @IsOptional()
  @IsUUID()
  offerId?: string;

  @ApiPropertyOptional({
    description:
      'Branch of the sale. Required when the business has branches and the member has no branch.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ConfirmPartnerRedemptionDto extends PartnerRedemptionDto {
  @ApiPropertyOptional({
    description:
      'Unique key for this confirmation. A retry with the same key returns the same sale.',
  })
  @IsOptional()
  @IsString()
  @Length(8, 64)
  idempotencyKey?: string;
}
