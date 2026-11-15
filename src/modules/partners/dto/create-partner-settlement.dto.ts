import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { DATE_ONLY_PATTERN } from '@/modules/partners/utils/pkt-date.util';

export class CreatePartnerSettlementDto {
  @ApiProperty({ example: '2026-11-01', description: 'First PKT day of the period (inclusive)' })
  @Matches(DATE_ONLY_PATTERN, { message: 'periodStart must be a date in YYYY-MM-DD format' })
  periodStart: string;

  @ApiProperty({ example: '2026-11-15', description: 'Last PKT day of the period (inclusive)' })
  @Matches(DATE_ONLY_PATTERN, { message: 'periodEnd must be a date in YYYY-MM-DD format' })
  periodEnd: string;

  @ApiProperty({ example: '2026-11-22' })
  @Matches(DATE_ONLY_PATTERN, { message: 'dueDate must be a date in YYYY-MM-DD format' })
  dueDate: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
