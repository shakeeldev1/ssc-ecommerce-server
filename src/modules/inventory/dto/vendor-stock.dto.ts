import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** Sets the units on hand at one branch after a count. The server works out the change. */
export class SetBranchStockDto {
  @ApiProperty({ example: 12, description: 'Units on hand at this branch after the count' })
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

/** Moves available stock of one variant from one of the vendor's branches to another. */
export class TransferBranchStockDto {
  @ApiProperty()
  @IsUUID()
  variantId: string;

  @ApiProperty()
  @IsUUID()
  fromBranchId: string;

  @ApiProperty()
  @IsUUID()
  toBranchId: string;

  @ApiProperty({ example: 4 })
  @IsInt()
  @Min(1)
  @Max(1000000)
  quantity: number;

  @ApiPropertyOptional({ example: 'Restock for the Gulberg showroom' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
