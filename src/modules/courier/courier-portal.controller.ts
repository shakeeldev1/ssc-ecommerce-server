import {
  LabelsManifestService,
  ManifestData,
  pakistanToday,
  ShipmentLabel,
} from '@/modules/courier/services/labels-manifest.service';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  AddShipmentEventDto,
  ShipmentsQueryDto,
  UpdateTrackingDto,
} from '@/modules/courier/dto/shipment.dto';
import {
  CreateCourierLoginDto,
  SetCourierLoginStatusDto,
} from '@/modules/courier/dto/courier-login.dto';
import { CourierLoginView } from '@/modules/courier/services/courier-accounts.service';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import {
  CourierDashboard,
  CourierPortalService,
  CourierShipmentView,
} from '@/modules/courier/services/courier-portal.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** The courier portal. Every route is limited to the signed-in courier company's own shipments. */
@ApiTags('courier-portal')
@ApiBearerAuth()
@Controller('courier-portal')
export class CourierPortalController {
  constructor(
    private readonly portal: CourierPortalService,
    private readonly labels: LabelsManifestService,
  ) {}

  @Get('dashboard')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: shipment counts, success rate and COD for this courier' })
  dashboard(@CurrentUser() user: AuthenticatedUser): Promise<CourierDashboard> {
    return this.portal.dashboard(user.id);
  }

  @Get('shipments')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: this courier’s shipments, optionally by status' })
  shipments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ShipmentsQueryDto,
  ): Promise<PaginatedResult<CourierShipmentView>> {
    return this.portal.listShipments(user.id, query);
  }

  @Get('shipments/:id')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: one of this courier’s shipments with its history' })
  shipment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CourierShipmentView & { events: ShipmentEvent[] }> {
    return this.portal.getShipment(user.id, id);
  }

  @Patch('shipments/:id/tracking')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: set the waybill tracking number' })
  tracking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTrackingDto,
  ): Promise<CourierShipmentView> {
    return this.portal.setTracking(user.id, id, dto.trackingNumber);
  }

  @Post('shipments/:id/events')
  @Roles(UserRole.COURIER)
  @ApiOperation({
    summary: 'Courier: record a step such as picked up, out for delivery or delivered',
  })
  step(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddShipmentEventDto,
  ): Promise<CourierShipmentView> {
    return this.portal.recordStep(user.id, id, dto);
  }

  @Get('cod')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: COD still owed to the store, and recent payments' })
  cod(@CurrentUser() user: AuthenticatedUser) {
    return this.portal.cod(user.id);
  }

  @Get('team')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier admin: the logins of this courier company' })
  team(@CurrentUser() user: AuthenticatedUser): Promise<CourierLoginView[]> {
    return this.portal.listTeam(user);
  }

  @Post('team')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier admin: add a login to this courier company' })
  addTeamLogin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCourierLoginDto,
  ): Promise<CourierLoginView> {
    return this.portal.createTeamLogin(user, dto);
  }

  @Patch('team/:userId/status')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier admin: suspend or reactivate a login of this courier company' })
  setTeamStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetCourierLoginStatusDto,
  ): Promise<CourierLoginView> {
    return this.portal.setTeamLoginStatus(user, userId, dto.status);
  }

  @Get('manifest')
  @Roles(UserRole.COURIER)
  @ApiOperation({
    summary: 'Courier: the day’s parcels for handover (defaults to today in Pakistan)',
  })
  async manifest(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
  ): Promise<ManifestData> {
    const courierId = await this.portal.courierIdFor(user.id);
    return this.labels.manifest(courierId, date ?? pakistanToday());
  }

  @Get('shipments/:id/label')
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: 'Courier: a printable label for one of this courier’s parcels' })
  async label(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ShipmentLabel> {
    const courierId = await this.portal.courierIdFor(user.id);
    return this.labels.label(id, courierId);
  }
}
