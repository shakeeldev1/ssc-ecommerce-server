import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '@/modules/partners/dto/pagination-query.dto';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';

/** Partner-side settlement history. The partner is taken from the caller's membership. */
export class ListPartnerSettlementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PartnerSettlementStatus })
  @IsOptional()
  @IsEnum(PartnerSettlementStatus)
  status?: PartnerSettlementStatus;
}

/** Admin-side settlement list, across all partners. */
export class ListAdminSettlementsQueryDto extends ListPartnerSettlementsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerId?: string;
}
