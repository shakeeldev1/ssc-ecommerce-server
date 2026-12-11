import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RejectOwnOrderDto {
  @ApiPropertyOptional({ maxLength: 300, example: 'Out of stock for this size' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
