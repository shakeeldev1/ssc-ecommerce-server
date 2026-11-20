import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  AddShipmentEventDto,
  CreateShipmentDto,
  ShipmentsQueryDto,
  UpdateTrackingDto,
} from '@/modules/courier/dto/shipment.dto';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { ShipmentsService } from '@/modules/courier/services/shipments.service';
import {
  LabelsManifestService,
  ShipmentLabel,
} from '@/modules/courier/services/labels-manifest.service';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';

@ApiTags('shipments')
@ApiBearerAuth()
@Controller('shipments')
export class ShipmentsController {
  constructor(
    private readonly shipmentsService: ShipmentsService,
    private readonly labels: LabelsManifestService,
  ) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'List shipments, optionally for one order, courier or status' })
  list(@Query() query: ShipmentsQueryDto): Promise<PaginatedResult<Shipment>> {
    return this.shipmentsService.list(query);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'One shipment with its status history' })
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Shipment & { events: ShipmentEvent[] }> {
    return this.shipmentsService.findOne(id);
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Book a shipment for one group of an order’s lines' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateShipmentDto,
  ): Promise<Shipment> {
    return this.shipmentsService.create(user.id, dto);
  }

  @Patch(':id/tracking')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Set the courier tracking number' })
  updateTracking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTrackingDto,
  ): Promise<Shipment> {
    return this.shipmentsService.updateTracking(user.id, id, dto.trackingNumber);
  }

  @Post(':id/events')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Record a status step, for example picked up or delivered' })
  addEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddShipmentEventDto,
  ): Promise<Shipment> {
    return this.shipmentsService.addEvent(user.id, id, dto);
  }

  @Get(':id/label')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'A printable label for one parcel' })
  label(@Param('id', ParseUUIDPipe) id: string): Promise<ShipmentLabel> {
    return this.labels.label(id, null);
  }
}
