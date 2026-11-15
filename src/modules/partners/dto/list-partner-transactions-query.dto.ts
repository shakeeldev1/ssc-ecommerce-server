import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { PaginationQueryDto } from '@/modules/partners/dto/pagination-query.dto';
import { DATE_ONLY_PATTERN } from '@/modules/partners/utils/pkt-date.util';

/** Date filters are PKT calendar dates (YYYY-MM-DD), inclusive on both ends. */
export class ListPartnerTransactionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(DATE_ONLY_PATTERN, { message: 'from must be a date in YYYY-MM-DD format' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DATE_ONLY_PATTERN, { message: 'to must be a date in YYYY-MM-DD format' })
  to?: string;
}
