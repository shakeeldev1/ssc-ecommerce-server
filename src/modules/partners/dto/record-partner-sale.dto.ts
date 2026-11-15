import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsPositive, IsString, Max, MaxLength } from 'class-validator';

/**
 * Input for a sale. Only the card identifier and the bill amount come from the client. Discount,
 * net and commission are computed on the server from the partner's stored terms.
 * Exactly one of cardNumber or qrToken must be supplied; the service enforces that.
 */
export class RecordPartnerSaleDto {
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
}
