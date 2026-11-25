import { Body, Controller, Get, Param, Post, ParseUUIDPipe, Query } from '@nestjs/common';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { ListLowStockQueryDto } from '@/modules/inventory/dto/list-low-stock-query.dto';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { ManualAdjustmentDto } from '@/modules/inventory/dto/manual-adjustment.dto';
import { MarkDamagedDto } from '@/modules/inventory/dto/mark-damaged.dto';
import { RecordReturnDto } from '@/modules/inventory/dto/record-return.dto';
import { RestockDto } from '@/modules/inventory/dto/restock.dto';
import { InventoryService, LowStockStats } from '@/modules/inventory/inventory.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/**
 * Super admin stock control for store-owned products only. Vendor branch stock is managed by each
 * vendor through the vendor stock endpoints, so these routes always work on the store's own rows.
 */
@ApiTags('inventory')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('low-stock')
  @ApiOperation({ summary: 'List stock rows at or below their low-stock threshold (paged)' })
  listLowStock(
    @Query() query: ListLowStockQueryDto,
  ): Promise<PaginatedResult<Inventory> & { stats: LowStockStats }> {
    return this.inventoryService.listLowStock(query);
  }

  @Get('variants/:variantId')
  @ApiOperation({ summary: 'Get the current store stock snapshot for a variant' })
  getByVariant(@Param('variantId', ParseUUIDPipe) variantId: string): Promise<Inventory> {
    return this.inventoryService.getByVariantId(variantId, null);
  }

  @Get('variants/:variantId/adjustments')
  @ApiOperation({ summary: 'List the adjustment history for a variant' })
  listAdjustments(
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ): Promise<InventoryAdjustment[]> {
    return this.inventoryService.listAdjustments(variantId, null);
  }

  @Post('variants/:variantId/restock')
  @ApiOperation({ summary: 'Add newly received stock' })
  restock(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: RestockDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Inventory> {
    return this.inventoryService.restock(variantId, null, dto.quantity, user.id, dto.reason);
  }

  @Post('variants/:variantId/damage')
  @ApiOperation({ summary: 'Move available stock to damaged' })
  markDamaged(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: MarkDamagedDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Inventory> {
    return this.inventoryService.markDamaged(variantId, null, dto.quantity, user.id, dto.reason);
  }

  @Post('variants/:variantId/return')
  @ApiOperation({ summary: 'Record a returned item' })
  recordReturn(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: RecordReturnDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Inventory> {
    return this.inventoryService.recordReturn(
      variantId,
      null,
      dto.quantity,
      dto.restock,
      user.id,
      dto.reason,
    );
  }

  @Post('variants/:variantId/adjust')
  @ApiOperation({ summary: 'Apply a manual stock correction (e.g. after a physical stock-take)' })
  manualAdjustment(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: ManualAdjustmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Inventory> {
    return this.inventoryService.manualAdjustment(
      variantId,
      null,
      dto.quantityChange,
      user.id,
      dto.reason,
    );
  }
}
