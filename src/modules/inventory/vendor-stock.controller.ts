import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  SetBranchStockDto,
  TransferBranchStockDto,
} from '@/modules/inventory/dto/vendor-stock.dto';
import { VendorStockQueryDto } from '@/modules/inventory/dto/vendor-stock-query.dto';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { VendorStockOverview, VendorStockService } from '@/modules/inventory/vendor-stock.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** A vendor's stock by branch. Only the vendor's own products and branches are reachable. */
@ApiTags('vendors')
@ApiBearerAuth()
@Controller('vendors/me/stock')
export class VendorStockController {
  constructor(private readonly vendorStockService: VendorStockService) {}

  @Get()
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: stock of every product at every branch, with status' })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: VendorStockQueryDto,
  ): Promise<VendorStockOverview> {
    return this.vendorStockService.overview(user.id, query);
  }

  @Put(':variantId/branches/:branchId')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: set the units on hand of a variant at one branch' })
  setQuantity(
    @CurrentUser() user: AuthenticatedUser,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: SetBranchStockDto,
  ): Promise<Inventory> {
    return this.vendorStockService.setQuantity(user.id, variantId, branchId, dto);
  }

  @Post('transfer')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: move available stock from one branch to another' })
  transfer(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TransferBranchStockDto,
  ): Promise<void> {
    return this.vendorStockService.transfer(user.id, dto);
  }

  @Get(':variantId/branches/:branchId/history')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: stock movement history of a variant at one branch' })
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ): Promise<InventoryAdjustment[]> {
    return this.vendorStockService.history(user.id, variantId, branchId);
  }
}
