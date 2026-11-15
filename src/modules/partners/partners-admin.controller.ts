import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { CancelPartnerSettlementDto } from '@/modules/partners/dto/cancel-partner-settlement.dto';
import { CreatePartnerSettlementDto } from '@/modules/partners/dto/create-partner-settlement.dto';
import { ListAdminSettlementsQueryDto } from '@/modules/partners/dto/list-partner-settlements-query.dto';
import { ListPartnerTransactionsQueryDto } from '@/modules/partners/dto/list-partner-transactions-query.dto';
import { ListPartnersQueryDto } from '@/modules/partners/dto/list-partners-query.dto';
import { ReceivePartnerSettlementDto } from '@/modules/partners/dto/receive-partner-settlement.dto';
import { UpdatePartnerStatusDto } from '@/modules/partners/dto/update-partner-status.dto';
import { UpdatePartnerTermsDto } from '@/modules/partners/dto/update-partner-terms.dto';
import {
  PartnerAdminDetailView,
  PartnerAdminView,
  PartnerSettlementView,
  PartnerTransactionView,
} from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';
import { PartnerSettlementsService } from '@/modules/partners/services/partner-settlements.service';
import { PartnersService } from '@/modules/partners/services/partners.service';

@ApiTags('admin-partners')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/partners')
export class AdminPartnersController {
  constructor(
    private readonly partnersService: PartnersService,
    private readonly salesService: PartnerSalesService,
    private readonly settlementsService: PartnerSettlementsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List partners with status, type and name filters' })
  list(@Query() query: ListPartnersQueryDto): Promise<PaginatedResult<PartnerAdminView>> {
    return this.partnersService.listForAdmin(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Partner detail with terms, commission, team and settlement balances' })
  detail(@Param('id', ParseUUIDPipe) id: string): Promise<PartnerAdminDetailView> {
    return this.partnersService.getForAdmin(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Approve, reject, suspend or reactivate a partner' })
  updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerStatusDto,
  ): Promise<PartnerAdminView> {
    return this.partnersService.updateStatus(id, dto, actor.id);
  }

  @Patch(':id/terms')
  @ApiOperation({ summary: 'Set discount, cap, commission and payment frequency for a partner' })
  updateTerms(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerTermsDto,
  ): Promise<PartnerAdminView> {
    return this.partnersService.updateTerms(id, dto, actor.id);
  }

  @Get(':id/transactions')
  @ApiOperation({ summary: "One partner's transactions, newest first, with date filters" })
  async transactions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListPartnerTransactionsQueryDto,
  ): Promise<PaginatedResult<PartnerTransactionView>> {
    await this.partnersService.findOrFail(id);
    return this.salesService.listForPartnerId(id, query);
  }

  @Post(':id/settlements')
  @ApiOperation({ summary: 'Create a payment request for the unsettled commission in a period' })
  createSettlement(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePartnerSettlementDto,
  ): Promise<PartnerSettlementView> {
    return this.settlementsService.createForPartner(id, dto, actor.id);
  }
}

@ApiTags('admin-settlements')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/settlements')
export class AdminSettlementsController {
  constructor(private readonly settlementsService: PartnerSettlementsService) {}

  @Get()
  @ApiOperation({ summary: 'All partner settlements, filter by status and partner' })
  list(
    @Query() query: ListAdminSettlementsQueryDto,
  ): Promise<PaginatedResult<PartnerSettlementView>> {
    return this.settlementsService.listForAdmin(query);
  }

  @Patch(':id/receive')
  @ApiOperation({ summary: 'Confirm that the partner payment was received' })
  receive(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivePartnerSettlementDto,
  ): Promise<PartnerSettlementView> {
    return this.settlementsService.receive(id, dto, actor.id);
  }

  @Patch(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a requested settlement that has no proof; its sales go back to unsettled',
  })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPartnerSettlementDto,
  ): Promise<PartnerSettlementView> {
    return this.settlementsService.cancel(id, dto, actor.id);
  }
}
