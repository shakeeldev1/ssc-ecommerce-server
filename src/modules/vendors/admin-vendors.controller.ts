import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { ListAdminVendorsQueryDto, VendorStatusCounts } from '@/modules/vendors/dto/list-admin-vendors-query.dto';
import { ListBankChangesQueryDto, RejectBankChangeDto } from '@/modules/vendors/dto/bank-change.dto';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { BankChangeView, VendorsService } from '@/modules/vendors/vendors.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** Paged admin view of vendors. The existing GET /vendors route is kept for compatibility. */
@ApiTags('admin-vendors')
@ApiBearerAuth()
@Controller('admin/vendors')
export class AdminVendorsController {
  constructor(private readonly vendorsService: VendorsService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: paged vendor list, searchable by business name' })
  list(@Query() query: ListAdminVendorsQueryDto): Promise<PaginatedResult<Vendor>> {
    return this.vendorsService.listPaged(query);
  }

  // Declared after the list route; neither shares a path with a parameterised route.
  @Get('counts')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: vendor counts per status (SQL)' })
  counts(): Promise<VendorStatusCounts> {
    return this.vendorsService.countByStatus();
  }

  /** M3: vendor bank detail changes waiting for a decision (or decided, by status). */
  @Get('bank-changes')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: bank detail changes by status (pending by default)' })
  listBankChanges(
    @Query() query: ListBankChangesQueryDto,
  ): Promise<{ items: BankChangeView[]; total: number; page: number; limit: number }> {
    return this.vendorsService.listBankChanges(query.status ?? 'pending', query.page ?? 1, query.limit ?? 20);
  }

  @Post('bank-changes/:id/approve')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: apply a pending bank change; payouts resume' })
  approveBankChange(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BankChangeView> {
    return this.vendorsService.approveBankChange(id, user.id);
  }

  @Post('bank-changes/:id/reject')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: reject a pending bank change; live details stay as they were' })
  rejectBankChange(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectBankChangeDto,
  ): Promise<BankChangeView> {
    return this.vendorsService.rejectBankChange(id, user.id, dto.reason);
  }
}
