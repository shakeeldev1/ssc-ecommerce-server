import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AddPartnerMemberDto } from '@/modules/partners/dto/add-partner-member.dto';
import { ListPartnerSettlementsQueryDto } from '@/modules/partners/dto/list-partner-settlements-query.dto';
import { ListPartnerTransactionsQueryDto } from '@/modules/partners/dto/list-partner-transactions-query.dto';
import { LookupCardQueryDto } from '@/modules/partners/dto/lookup-card-query.dto';
import { RecordPartnerSaleDto } from '@/modules/partners/dto/record-partner-sale.dto';
import { SubmitSettlementProofDto } from '@/modules/partners/dto/submit-settlement-proof.dto';
import { UpdatePartnerProfileDto } from '@/modules/partners/dto/update-partner-profile.dto';
import {
  AddPartnerMemberResultView,
  CardLookupView,
  PartnerMemberView,
  PartnerOverviewView,
  PartnerSelfView,
  PartnerSettlementView,
  PartnerTransactionView,
} from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';
import { PartnerSettlementSummary } from '@/modules/partners/interfaces/partner-settlement-summary.interface';
import { PartnerSettlementsService } from '@/modules/partners/services/partner-settlements.service';
import { PartnerTeamService } from '@/modules/partners/services/partner-team.service';
import { PartnersService } from '@/modules/partners/services/partners.service';

const MAX_PROOF_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_PROOF_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Partner-side routes. Every caller must hold the PARTNER role and be a member of a partner. Admin-only
 * actions (profile, proof upload, team) are checked in the services against the member's role.
 */
@ApiTags('partner')
@ApiBearerAuth()
@Roles(UserRole.PARTNER)
@Controller('partner')
export class PartnerController {
  constructor(
    private readonly partnersService: PartnersService,
    private readonly salesService: PartnerSalesService,
    private readonly settlementsService: PartnerSettlementsService,
    private readonly teamService: PartnerTeamService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Your partner profile, terms and status' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<PartnerSelfView> {
    return this.partnersService.getMyPartner(user.id);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update business and owner details (partner admin only)' })
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePartnerProfileDto,
  ): Promise<PartnerSelfView> {
    return this.partnersService.updateMyProfile(user.id, dto);
  }

  @Get('overview')
  @ApiOperation({ summary: 'Today and this month totals, commission owed, next due settlement' })
  overview(@CurrentUser() user: AuthenticatedUser): Promise<PartnerOverviewView> {
    return this.salesService.overview(user.id);
  }

  @Get('cards/lookup')
  @ApiOperation({ summary: 'Check a card by number or QR token before recording a sale' })
  lookupCard(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: LookupCardQueryDto,
  ): Promise<CardLookupView> {
    return this.salesService.lookupCard(user.id, query);
  }

  @Post('transactions')
  @ApiOperation({ summary: 'Record a sale. Discount and commission are computed on the server.' })
  recordSale(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RecordPartnerSaleDto,
  ): Promise<PartnerTransactionView> {
    return this.salesService.recordSale(user.id, dto);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Your sales, newest first, with date filters' })
  listTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPartnerTransactionsQueryDto,
  ): Promise<PaginatedResult<PartnerTransactionView>> {
    return this.salesService.listForPartner(user.id, query);
  }

  @Get('transactions/:id')
  @ApiOperation({ summary: 'One of your sales' })
  getTransaction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PartnerTransactionView> {
    return this.salesService.getForPartner(user.id, id);
  }

  @Get('settlements')
  @ApiOperation({ summary: 'Your settlement history with status' })
  listSettlements(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPartnerSettlementsQueryDto,
  ): Promise<PaginatedResult<PartnerSettlementView>> {
    return this.settlementsService.listForPartner(user.id, query);
  }

  @Get('settlements/summary')
  @ApiOperation({ summary: 'Totals per payment status for your settlements' })
  settlementSummary(@CurrentUser() user: AuthenticatedUser): Promise<PartnerSettlementSummary> {
    return this.settlementsService.summaryForPartner(user.id);
  }

  @Post('settlements/:id/proof')
  @HttpCode(HttpStatus.OK)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload payment proof for a requested settlement (partner admin only)' })
  @UseInterceptors(
    FileInterceptor('proof', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_PROOF_SIZE_BYTES },
    }),
  )
  async submitProof(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitSettlementProofDto,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<PartnerSettlementView> {
    if (!file) {
      throw new BadRequestException('A "proof" image file is required');
    }
    if (!ALLOWED_PROOF_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException('Proof must be a JPEG, PNG or WEBP image');
    }
    return this.settlementsService.submitProof(user.id, id, file.buffer, dto.note);
  }

  @Get('team')
  @ApiOperation({ summary: 'Your partner team' })
  listTeam(@CurrentUser() user: AuthenticatedUser): Promise<PartnerMemberView[]> {
    return this.teamService.list(user.id);
  }

  @Post('team')
  @ApiOperation({ summary: 'Add a manager by email (partner admin only)' })
  addMember(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddPartnerMemberDto,
  ): Promise<AddPartnerMemberResultView> {
    return this.teamService.addManager(user.id, dto);
  }

  @Delete('team/:memberId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a manager from the team (partner admin only)' })
  async removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ): Promise<void> {
    await this.teamService.removeManager(user.id, memberId);
  }
}
