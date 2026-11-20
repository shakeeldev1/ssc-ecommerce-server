import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** A stock count: the units physically available after counting. The server works out the change. */
export class SetVariantStockDto {
  @ApiProperty({ example: 40, description: 'Units on hand after the count' })
  @IsInt()
  @Min(0)
  @Max(1000000)
  quantity: number;

  @ApiPropertyOptional({
    description:
      'The vendor branch that holds this stock. Required for vendor products, not allowed for store products.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: 'Counted after delivery' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
