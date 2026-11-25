import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { ListAdminVendorsQueryDto, VendorStatusCounts } from '@/modules/vendors/dto/list-admin-vendors-query.dto';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { VendorsService } from '@/modules/vendors/vendors.service';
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
}
