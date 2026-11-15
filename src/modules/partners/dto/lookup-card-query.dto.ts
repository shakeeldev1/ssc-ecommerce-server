import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Exactly one of cardNumber or qrToken must be supplied; the service enforces that. */
export class LookupCardQueryDto {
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
}
