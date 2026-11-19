import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  CardDiscountsService,
  type VariantPricePreview,
} from '@/modules/card-discounts/card-discounts.service';
import {
  CreateDiscountCampaignDto,
  SetDiscountCampaignStatusDto,
  UpdateDiscountCampaignDto,
} from '@/modules/card-discounts/dto/discount-campaign.dto';
import { DiscountCampaign } from '@/modules/card-discounts/entities/discount-campaign.entity';
import { isAreaLevel } from '@/modules/card-discounts/area-names';
import { DiscountCampaignStatus } from '@/modules/card-discounts/enums/discount-campaign-status.enum';
import { CardDiscountComputation } from '@/modules/card-discounts/interfaces/card-discount.interface';
import { CartService } from '@/modules/cart/cart.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** Enough for a page of product cards, not enough to make a bulk price scan of the catalogue. */
const MAX_PRICE_PREVIEW_IDS = 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@ApiTags('card-discounts')
@Controller('card-discounts')
export class CardDiscountsController {
  constructor(
    private readonly cardDiscountsService: CardDiscountsService,
    private readonly cartService: CartService,
  ) {}

  @ApiBearerAuth()
  @Get('me/preview')
  @ApiOperation({ summary: "Preview the card offers that apply to the current user's cart" })
  async previewForCart(@CurrentUser() user: AuthenticatedUser): Promise<CardDiscountComputation> {
    const cart = await this.cartService.getSummary(user.id);
    return this.cardDiscountsService.computeForUser(
      user.id,
      cart.items.map((item) => ({
        unitPrice: item.productVariant.price,
        quantity: item.quantity,
        isEligible: item.productVariant.product?.isStudentDiscountEligible ?? false,
        categoryId: item.productVariant.product?.categoryId ?? null,
      })),
    );
  }

  @ApiBearerAuth()
  @Get('me/price-preview')
  @ApiOperation({
    summary: 'The price the signed-in card holder would pay for one unit of a product variant',
  })
  previewVariantPrice(
    @CurrentUser() user: AuthenticatedUser,
    @Query('variantId', ParseUUIDPipe) variantId: string,
  ): Promise<VariantPricePreview> {
    return this.cardDiscountsService.previewVariantPrice(user.id, variantId);
  }

  @ApiBearerAuth()
  @Get('me/price-previews')
  @ApiOperation({
    summary: 'Card-holder prices for several product variants (one request per product list)',
  })
  previewVariantPrices(
    @CurrentUser() user: AuthenticatedUser,
    @Query('variantIds') variantIds?: string,
  ): Promise<VariantPricePreview[]> {
    const ids = (variantIds ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length > MAX_PRICE_PREVIEW_IDS) {
      throw new BadRequestException(`Ask for at most ${MAX_PRICE_PREVIEW_IDS} prices at a time`);
    }
    for (const id of ids) {
      if (!UUID_PATTERN.test(id)) {
        throw new BadRequestException('variantIds must be a comma-separated list of IDs');
      }
    }
    return this.cardDiscountsService.previewVariantPrices(user.id, ids);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Get('campaigns')
  @ApiOperation({ summary: 'All card discount offers, with uses and money given away' })
  listCampaigns(): Promise<Array<DiscountCampaign & { uses: number; totalDiscount: number }>> {
    return this.cardDiscountsService.listCampaigns();
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Post('campaigns')
  @ApiOperation({ summary: 'Create a card discount offer' })
  createCampaign(
    @Body() dto: CreateDiscountCampaignDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DiscountCampaign> {
    return this.cardDiscountsService.createCampaign(dto, user.id);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Patch('campaigns/:id')
  @ApiOperation({ summary: 'Change a card discount offer' })
  updateCampaign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDiscountCampaignDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DiscountCampaign> {
    return this.cardDiscountsService.updateCampaign(id, dto, user.id);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Post('campaigns/:id/status')
  @ApiOperation({ summary: 'Activate, pause or end a card discount offer' })
  setCampaignStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetDiscountCampaignStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DiscountCampaign> {
    return this.cardDiscountsService.setCampaignStatus(
      id,
      dto.status as DiscountCampaignStatus,
      user.id,
    );
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Get('holders/search')
  @ApiOperation({ summary: 'Find card holders by name or card number, to name them in an offer' })
  searchHolders(@Query('q') q = '') {
    return this.cardDiscountsService.searchHolders(q);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN)
  @Get('areas')
  @ApiOperation({ summary: 'Province, district, city or school names to pick from when setting an offer area' })
  searchAreas(
    @Query('level') level = '',
    @Query('q') q = '',
    @Query('provinces') provinces = '',
  ) {
    if (!isAreaLevel(level)) {
      throw new BadRequestException('level must be one of: province, district, city, school');
    }
    const selected = provinces
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .slice(0, 50);
    return this.cardDiscountsService.searchAreas(level, q.slice(0, 100), selected);
  }
}
