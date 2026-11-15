import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '@/modules/partners/dto/pagination-query.dto';
import { PartnerStatus } from '@/modules/partners/enums/partner-status.enum';
import { PartnerType } from '@/modules/partners/enums/partner-type.enum';

export class ListPartnersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PartnerStatus })
  @IsOptional()
  @IsEnum(PartnerStatus)
  status?: PartnerStatus;

  @ApiPropertyOptional({ enum: PartnerType })
  @IsOptional()
  @IsEnum(PartnerType)
  type?: PartnerType;

  @ApiPropertyOptional({ description: 'Matches the business name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
