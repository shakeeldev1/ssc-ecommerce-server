import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { VendorShipmentsQueryDto } from '@/modules/courier/dto/vendor-shipments.dto';
import {
  VendorShipmentsService,
  VendorShipmentView,
} from '@/modules/courier/services/vendor-shipments.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** A vendor's shipments from their own branches. Read only. */
@ApiTags('vendors')
@ApiBearerAuth()
@Controller('vendors/me/shipments')
export class VendorShipmentsController {
  constructor(private readonly vendorShipments: VendorShipmentsService) {}

  @Get()
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: shipments from my branches, optionally one branch or status' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: VendorShipmentsQueryDto,
  ): Promise<PaginatedResult<VendorShipmentView>> {
    return this.vendorShipments.list(user.id, query);
  }

  @Get(':id')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: one shipment from my branches, with its history' })
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vendorShipments.getOne(user.id, id);
  }
}
