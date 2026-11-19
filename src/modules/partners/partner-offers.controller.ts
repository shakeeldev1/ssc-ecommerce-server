import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AssignMemberBranchDto } from '@/modules/partners/dto/assign-member-branch.dto';
import { CancelPartnerSaleDto } from '@/modules/partners/dto/cancel-partner-sale.dto';
import { PartnerTransactionView } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerRedemptionsService } from '@/modules/partners/services/partner-redemptions.service';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  CreatePartnerBranchDto,
  UpdatePartnerBranchDto,
} from '@/modules/partners/dto/partner-branch.dto';
import {
  CreatePartnerOfferDto,
  SetPartnerOfferStatusDto,
  UpdatePartnerOfferDto,
} from '@/modules/partners/dto/partner-offer.dto';
import {
  PartnerBranchView,
  PartnerOfferView,
} from '@/modules/partners/interfaces/partner-offers-view.interface';
import { PartnerOffersService } from '@/modules/partners/services/partner-offers.service';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** Partner-side branches and offers. Writes need a partner admin; reads are open to every member. */
@ApiTags('partner-offers')
@ApiBearerAuth()
@Roles(UserRole.PARTNER)
@Controller('partner')
export class PartnerOffersController {
  constructor(private readonly offers: PartnerOffersService) {}

  @Get('branches')
  @ApiOperation({ summary: 'Branches of my business' })
  listBranches(@CurrentUser() user: AuthenticatedUser): Promise<PartnerBranchView[]> {
    return this.offers.listBranches(user.id);
  }

  @Post('branches')
  @ApiOperation({ summary: 'Add a branch (partner admin)' })
  createBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePartnerBranchDto,
  ): Promise<PartnerBranchView> {
    return this.offers.createBranch(user.id, dto);
  }

  @Patch('branches/:id')
  @ApiOperation({ summary: 'Edit a branch or set it active or inactive (partner admin)' })
  updateBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerBranchDto,
  ): Promise<PartnerBranchView> {
    return this.offers.updateBranch(user.id, id, dto);
  }

  @Patch('team/:memberId/branch')
  @ApiOperation({ summary: 'Assign a team member to a branch, or to all branches (partner admin)' })
  assignBranch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: AssignMemberBranchDto,
  ): Promise<{ memberId: string; branchId: string | null }> {
    return this.offers.assignMemberBranch(user.id, memberId, dto.branchId);
  }

  @Get('offers')
  @ApiOperation({ summary: 'Discount offers of my business' })
  listOffers(@CurrentUser() user: AuthenticatedUser): Promise<PartnerOfferView[]> {
    return this.offers.listOffers(user.id);
  }

  @Post('offers')
  @ApiOperation({ summary: 'Create an offer (partner admin)' })
  createOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePartnerOfferDto,
  ): Promise<PartnerOfferView> {
    return this.offers.createOffer(user.id, dto);
  }

  @Patch('offers/:id')
  @ApiOperation({ summary: 'Edit an offer, or pause or resume it (partner admin)' })
  updateOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerOfferDto,
  ): Promise<PartnerOfferView> {
    return this.offers.updateOffer(user.id, id, dto);
  }
}

/** Admin: pause or resume any partner's offer. */
@ApiTags('admin-partners')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/partners')
export class AdminPartnerOffersController {
  constructor(
    private readonly offers: PartnerOffersService,
    private readonly redemptions: PartnerRedemptionsService,
  ) {}

  @Get(':partnerId/offers')
  @ApiOperation({ summary: 'Every offer of one partner' })
  listOffers(@Param('partnerId', ParseUUIDPipe) partnerId: string): Promise<PartnerOfferView[]> {
    return this.offers.listOffersForPartner(partnerId);
  }

  @Patch(':partnerId/offers/:offerId/status')
  @ApiOperation({ summary: 'Pause or resume a partner offer' })
  setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partnerId', ParseUUIDPipe) partnerId: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @Body() dto: SetPartnerOfferStatusDto,
  ): Promise<PartnerOfferView> {
    return this.offers.setStatusByAdmin(partnerId, offerId, dto.status, user.id);
  }

  @Post('transactions/:id/cancel')
  @ApiOperation({ summary: 'Cancel any unsettled sale, with a reason' })
  cancelSale(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPartnerSaleDto,
  ): Promise<PartnerTransactionView> {
    return this.redemptions.cancelByAdmin(user.id, id, dto);
  }
}
