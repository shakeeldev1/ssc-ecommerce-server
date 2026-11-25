import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import {
  BulkProductActiveDto,
  BulkProductStatusDto,
  BulkStockDto,
} from '@/modules/bulk-catalog/dto/bulk-catalog.dto';
import { BulkCatalogService } from '@/modules/bulk-catalog/services/bulk-catalog.service';

/** Admin bulk product actions (approve, reject, activate, deactivate). */
@Controller('admin/catalog/bulk')
@Roles(UserRole.SUPER_ADMIN)
@RequirePermission(Permission.PRODUCTS)
export class AdminBulkCatalogController {
  constructor(private readonly bulk: BulkCatalogService) {}

  @Post('products/status')
  @HttpCode(HttpStatus.OK)
  setStatus(@CurrentUser() user: AuthenticatedUser, @Body() dto: BulkProductStatusDto) {
    return this.bulk.setProductStatus(dto, user);
  }
}

/** Vendor bulk product visibility and stock by SKU. Only the vendor's own products change. */
@Controller('vendor/catalog/bulk')
@Roles(UserRole.VENDOR)
export class VendorBulkCatalogController {
  constructor(private readonly bulk: BulkCatalogService) {}

  @Post('products/active')
  @HttpCode(HttpStatus.OK)
  setActive(@CurrentUser() user: AuthenticatedUser, @Body() dto: BulkProductActiveDto) {
    return this.bulk.setActive(dto, user);
  }

  @Post('stock')
  @HttpCode(HttpStatus.OK)
  setStock(@CurrentUser() user: AuthenticatedUser, @Body() dto: BulkStockDto) {
    return this.bulk.setStock(dto, user);
  }
}
