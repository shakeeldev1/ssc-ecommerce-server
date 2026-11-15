import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '@/modules/partners/dto/pagination-query.dto';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';

/** Partner-side settlement history. The partner is taken from the caller's membership. */
export class ListPartnerSettlementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PartnerSettlementStatus })
  @IsOptional()
  @IsEnum(PartnerSettlementStatus)
  status?: PartnerSettlementStatus;

  @ApiPropertyOptional({ description: 'Matches the note, the amount or the due date' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Due date on or after' })
  @IsOptional()
  @IsDateString()
  dueFrom?: string;

  @ApiPropertyOptional({ example: '2026-01-31', description: 'Due date on or before' })
  @IsOptional()
  @IsDateString()
  dueTo?: string;
}

/** Admin-side settlement list, across all partners. */
export class ListAdminSettlementsQueryDto extends ListPartnerSettlementsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerId?: string;
}
