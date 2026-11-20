import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { ListOrdersQueryDto } from '@/modules/orders/dto/list-orders-query.dto';

/** Vendor order list: the usual filters, plus one of the vendor's branches. */
export class VendorOrdersQueryDto extends ListOrdersQueryDto {
  @ApiPropertyOptional({ description: "Only orders with lines from this branch of the vendor's" })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
