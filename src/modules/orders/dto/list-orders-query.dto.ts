import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';

/** Which lines of an order the list is about. "store" is the store's own lines, "vendor" the vendors'. */
export enum OrderScope {
  ALL = 'all',
  STORE = 'store',
  VENDOR = 'vendor',
}

export enum OrderSort {
  NEWEST = 'newest',
  OLDEST = 'oldest',
  TOTAL_DESC = 'total_desc',
  TOTAL_ASC = 'total_asc',
}

export class ListOrdersQueryDto {
  @ApiPropertyOptional({ enum: OrderScope, default: OrderScope.ALL })
  @IsOptional()
  @IsEnum(OrderScope)
  scope?: OrderScope;

  @ApiPropertyOptional({
    description: 'With scope=vendor: only orders with lines from this vendor',
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ enum: OrderSort, default: OrderSort.NEWEST })
  @IsOptional()
  @IsEnum(OrderSort)
  sort?: OrderSort;

  @ApiPropertyOptional({
    description: 'Search by order number, invoice number, or customer name/email',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: OrderStatus })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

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
