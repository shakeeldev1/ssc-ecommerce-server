import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export enum BulkProductAction {
  APPROVE = 'approve',
  REJECT = 'reject',
  ACTIVATE = 'activate',
  DEACTIVATE = 'deactivate',
}

export class BulkProductStatusDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids: string[];

  @IsEnum(BulkProductAction)
  action: BulkProductAction;

  /** Required when rejecting. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class BulkProductActiveDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids: string[];

  @IsBoolean()
  active: boolean;
}

export class BulkStockRowDto {
  @IsString()
  @MaxLength(64)
  sku: string;

  /** Optional: the vendor branch to set. Omit for the main branch. */
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsInt()
  @Min(0)
  @Max(1_000_000)
  quantity: number;
}

export class BulkStockDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => BulkStockRowDto)
  rows: BulkStockRowDto[];
}
