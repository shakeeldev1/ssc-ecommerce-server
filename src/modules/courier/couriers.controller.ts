import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  LabelsManifestService,
  ManifestData,
  pakistanToday,
} from '@/modules/courier/services/labels-manifest.service';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  AdjustRemittanceDto,
  CreateCourierDto,
  RecordRemittanceDto,
  UpdateCourierDto,
} from '@/modules/courier/dto/courier.dto';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { CourierWithCod, CouriersService } from '@/modules/courier/services/couriers.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { Permission } from '@/modules/team/enums/permission.enum';

@ApiTags('couriers')
@ApiBearerAuth()
@Controller('couriers')
export class CouriersController {
  constructor(
    private readonly couriersService: CouriersService,
    private readonly labels: LabelsManifestService,
  ) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'List courier companies with the COD each still owes' })
  list(): Promise<CourierWithCod[]> {
    return this.couriersService.list();
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Add a courier company' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCourierDto,
  ): Promise<CourierCompany> {
    return this.couriersService.create(user.id, dto);
  }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({ summary: 'Edit a courier company or set it active or inactive' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourierDto,
  ): Promise<CourierCompany> {
    return this.couriersService.update(user.id, id, dto);
  }

  @Post(':id/remittances')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({
    summary: 'Record COD a courier has paid over; it settles the oldest shipments first',
  })
  recordRemittance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordRemittanceDto,
  ): Promise<CodRemittance> {
    return this.couriersService.recordRemittance(user.id, id, dto);
  }

  /** H13: a correction to a recorded remittance. The original is kept; a linked adjustment row is written. */
  @Post('remittances/:id/adjust')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({
    summary: 'Correct a recorded remittance with a linked adjustment (negative reverses part of it)',
  })
  adjustRemittance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustRemittanceDto,
  ): Promise<CodRemittance> {
    return this.couriersService.adjustRemittance(user.id, id, dto);
  }

  @Get(':id/manifest')
  @Roles(UserRole.SUPER_ADMIN)
  @RequirePermission(Permission.ORDERS)
  @ApiOperation({
    summary: 'The day’s parcels for this courier, for handover (defaults to today in Pakistan)',
  })
  manifest(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('date') date?: string,
  ): Promise<ManifestData> {
    return this.labels.manifest(id, date ?? pakistanToday());
  }
}
