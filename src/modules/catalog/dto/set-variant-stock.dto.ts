import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** A stock count: the units physically available after counting. The server works out the change. */
export class SetVariantStockDto {
  @ApiProperty({ example: 40, description: 'Units on hand after the count' })
  @IsInt()
  @Min(0)
  @Max(1000000)
  quantity: number;

  @ApiPropertyOptional({ example: 'Counted after delivery' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
