import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

export class ListSmartCardsQueryDto {
  @ApiPropertyOptional({ enum: SmartCardStatus })
  @IsOptional()
  @IsEnum(SmartCardStatus)
  status?: SmartCardStatus;

  @ApiPropertyOptional({ description: 'Matches card number, holder name, email or student ID' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
