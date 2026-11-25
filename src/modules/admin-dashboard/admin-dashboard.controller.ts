import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { ListOrdersQueryDto } from '@/modules/orders/dto/list-orders-query.dto';
import { ListProductsQueryDto } from '@/modules/catalog/dto/list-products-query.dto';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AdminDashboardService, AdminDashboardSummary } from '@/modules/admin-dashboard/admin-dashboard.service';
import { AdminExportsService } from '@/modules/admin-dashboard/admin-exports.service';

@ApiTags('admin-dashboard')
@ApiBearerAuth()
@Controller('admin')
export class AdminDashboardController {
  constructor(
    private readonly dashboard: AdminDashboardService,
    private readonly exports: AdminExportsService,
  ) {}

  @Get('dashboard/summary')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin home summary: counts and net revenue, aggregated in SQL (60 s cache)' })
  summary(): Promise<AdminDashboardSummary> {
    return this.dashboard.summary();
  }

  @Get('export/products.csv')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.PRODUCTS)
  @ApiOperation({ summary: 'Admin: product CSV export, streamed in batches' })
  async exportProducts(@Query() query: ListProductsQueryDto, @Res() res: Response): Promise<void> {
    await this.exports.streamProducts(query, res);
  }

  @Get('export/orders.csv')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Admin: order CSV export, streamed in batches' })
  async exportOrders(@Query() query: ListOrdersQueryDto, @Res() res: Response): Promise<void> {
    await this.exports.streamOrders(query, res);
  }
}
