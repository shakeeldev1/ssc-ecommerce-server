import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelPartnerSettlementDto {
  @ApiPropertyOptional({ description: 'Why the payment request was cancelled' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
