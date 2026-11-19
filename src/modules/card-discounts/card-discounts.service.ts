import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';
import {
  CreateDiscountCampaignDto,
  UpdateDiscountCampaignDto,
} from '@/modules/card-discounts/dto/discount-campaign.dto';
import {
  DiscountCampaign,
  DiscountCampaignAudience,
} from '@/modules/card-discounts/entities/discount-campaign.entity';
import { DiscountCampaignUsage } from '@/modules/card-discounts/entities/discount-campaign-usage.entity';
import {
  canonicalizeDistricts,
  canonicalizeProvinces,
  matchingDistricts,
  matchingProvinces,
  type AreaLevel,
} from '@/modules/card-discounts/area-names';
import { CardDiscountType } from '@/modules/card-discounts/enums/card-discount-type.enum';
import { DiscountCampaignStatus } from '@/modules/card-discounts/enums/discount-campaign-status.enum';
import {
  AppliedOffer,
  CardDiscountComputation,
  CardDiscountLine,
  CardHolderEligibility,
} from '@/modules/card-discounts/interfaces/card-discount.interface';
import {
  EngineLine,
  EngineOffer,
  computeBestOffers,
  roundMoney,
} from '@/modules/card-discounts/offer-engine';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { User } from '@/modules/users/entities/user.entity';

/** The card holder an offer is checked against. */
interface HolderContext {
  userId: string;
  holderType: ExternalHolderType;
  cardNumber: string;
  cardExpiresAt: Date;
  holderId: string | null;
  province: string | null;
  district: string | null;
  city: string | null;
  school: string | null;
}

const sameText = (a: string | null, b: string | null): boolean =>
  a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when `value` matches any entry of `list` (an empty or missing list matches anything). */
const listMatches = (list: string[] | undefined, value: string | null): boolean =>
  !list || list.length === 0 || list.some((entry) => sameText(entry, value));

/**
 * An offer applies to a holder when every non-empty audience field matches:
 * holder type, province, district, city, school, and named holder ID.
 */
export function audienceMatches(
  audience: DiscountCampaignAudience,
  holder: HolderContext,
): boolean {
  if (audience.holderTypes?.length && !audience.holderTypes.includes(holder.holderType)) {
    return false;
  }
  if (!listMatches(audience.provinces, holder.province)) return false;
  if (!listMatches(audience.districts, holder.district)) return false;
  if (!listMatches(audience.cities, holder.city)) return false;
  if (!listMatches(audience.schools, holder.school)) return false;
  if (audience.holderIds?.length) {
    if (holder.holderId === null || !audience.holderIds.includes(holder.holderId)) return false;
  }
  return true;
}

/** The price a card holder would pay for one unit of a variant (shown on the product page). */
export interface VariantPricePreview {
  variantId: string;
  price: number;
  discountAmount: number;
  discountedPrice: number;
  offerNames: string[];
  /** Null when the signed-in user has no active card. */
  holderType: ExternalHolderType | null;
  productEligible: boolean;
}

@Injectable()
export class CardDiscountsService {
  constructor(
    @InjectRepository(DiscountCampaign)
    private readonly campaignsRepository: Repository<DiscountCampaign>,
    @InjectRepository(DiscountCampaignUsage)
    private readonly usagesRepository: Repository<DiscountCampaignUsage>,
    @InjectRepository(StudentProfile)
    private readonly profilesRepository: Repository<StudentProfile>,
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(ProductVariant)
    private readonly variantsRepository: Repository<ProductVariant>,
    private readonly auditLogService: AuditLogService,
  ) {}

  // ---------------------------------------------------------------- holder

  /**
   * The holder type of the user's currently-usable card (active and not past
   * expiry), or null. Also gates "student-only" coupons.
   */
  async resolveActiveHolder(
    userId: string,
  ): Promise<{ holderType: ExternalHolderType; cardNumber: string } | null> {
    const holder = await this.loadHolder(userId);
    return holder ? { holderType: holder.holderType, cardNumber: holder.cardNumber } : null;
  }

  async isVerifiedSchoolStudent(userId: string): Promise<boolean> {
    const holder = await this.resolveActiveHolder(userId);
    return holder?.holderType === ExternalHolderType.STUDENT;
  }

  private async loadHolder(userId: string): Promise<HolderContext | null> {
    const profile = await this.profilesRepository.findOne({ where: { userId } });
    if (!profile?.externalHolderType) {
      return null;
    }

    const card = await this.cardsRepository.findOne({
      where: { studentProfileId: profile.id },
      order: { issuedAt: 'DESC' },
    });
    if (!card || card.status !== SmartCardStatus.ACTIVE || card.expiresAt.getTime() < Date.now()) {
      return null;
    }

    return {
      userId,
      holderType: profile.externalHolderType,
      cardNumber: card.cardNumber,
      cardExpiresAt: card.expiresAt,
      holderId: profile.externalHolderId ?? null,
      province: profile.externalProvince ?? null,
      district: profile.externalDistrict ?? null,
      city: profile.externalCity ?? null,
      school: profile.externalInstitutionName ?? null,
    };
  }

  // ----------------------------------------------------------- evaluation

  /**
   * The offers that could apply to this holder right now: active, inside their
   * dates, matching the audience, within the holder's per-person limit, and with
   * budget left.
   */
  private async candidateOffers(holder: HolderContext): Promise<EngineOffer[]> {
    const now = new Date();
    const campaigns = await this.campaignsRepository
      .createQueryBuilder('campaign')
      .where('campaign.status = :active', { active: DiscountCampaignStatus.ACTIVE })
      .andWhere('(campaign.startsAt IS NULL OR campaign.startsAt <= :now)', { now })
      .andWhere('(campaign.endsAt IS NULL OR campaign.endsAt > :now)', { now })
      .orderBy('campaign.priority', 'DESC')
      .addOrderBy('campaign.createdAt', 'ASC')
      .getMany();

    const audienceMatched = campaigns.filter((campaign) =>
      audienceMatches(campaign.audience ?? {}, holder),
    );
    if (audienceMatched.length === 0) return [];

    const ids = audienceMatched.map((campaign) => campaign.id);
    const totals = await this.usagesRepository
      .createQueryBuilder('usage')
      .select('usage.campaignId', 'campaignId')
      .addSelect('COALESCE(SUM(usage.amount), 0)', 'total')
      .where('usage.campaignId IN (:...ids)', { ids })
      .groupBy('usage.campaignId')
      .getRawMany<{ campaignId: string; total: string }>();
    const mine = await this.usagesRepository
      .createQueryBuilder('usage')
      .select('usage.campaignId', 'campaignId')
      .addSelect('COUNT(DISTINCT usage.orderId)', 'orders')
      .where('usage.campaignId IN (:...ids)', { ids })
      .andWhere('usage.userId = :userId', { userId: holder.userId })
      .groupBy('usage.campaignId')
      .getRawMany<{ campaignId: string; orders: string }>();

    const spent = new Map(totals.map((row) => [row.campaignId, Number(row.total)]));
    const usedByHolder = new Map(mine.map((row) => [row.campaignId, Number(row.orders)]));

    return audienceMatched
      .filter(
        (campaign) =>
          campaign.perPersonLimit === null ||
          (usedByHolder.get(campaign.id) ?? 0) < campaign.perPersonLimit,
      )
      .map((campaign) => ({
        campaignId: campaign.id,
        name: campaign.name,
        discountType: campaign.discountType === CardDiscountType.FIXED ? 'fixed' : 'percent',
        value: Number(campaign.value),
        maxDiscountPerOrder:
          campaign.maxDiscountPerOrder === null ? null : Number(campaign.maxDiscountPerOrder),
        budgetRemaining:
          campaign.budgetTotal === null
            ? null
            : roundMoney(Number(campaign.budgetTotal) - (spent.get(campaign.id) ?? 0)),
        priority: campaign.priority,
        productScope: campaign.productScope,
        categoryId: campaign.categoryId,
      }));
  }

  private holderSummary(holder: HolderContext): CardHolderEligibility {
    return {
      holderType: holder.holderType,
      cardNumber: holder.cardNumber,
      cardExpiresAt: holder.cardExpiresAt,
    };
  }

  /**
   * What a card holder would pay for one unit of a product variant. Uses the same
   * offer rules as the cart and checkout, priced for a single unit. Larger orders
   * can save more on fixed offers (those apply once per order).
   */
  async previewVariantPrice(userId: string, variantId: string): Promise<VariantPricePreview> {
    const [preview] = await this.previewVariantPrices(userId, [variantId]);
    if (!preview) {
      throw new NotFoundException('Product not found');
    }
    return preview;
  }

  /**
   * Card-holder prices for several variants at once (product lists). The holder and
   * their offers are loaded once. Variants that are inactive, unapproved or unknown
   * are left out of the result.
   */
  async previewVariantPrices(userId: string, variantIds: string[]): Promise<VariantPricePreview[]> {
    const ids = [...new Set(variantIds)];
    if (ids.length === 0) return [];

    const variants = await this.variantsRepository.find({
      where: { id: In(ids) },
      relations: { product: true },
    });
    const visible = variants.filter(
      (variant) =>
        variant.isActive &&
        variant.product &&
        variant.product.isActive &&
        variant.product.approvalStatus === ProductApprovalStatus.APPROVED,
    );

    const holder = await this.loadHolder(userId);
    const offers = holder ? await this.candidateOffers(holder) : [];

    return visible.map((variant) => {
      const product = variant.product;
      const price = roundMoney(Number(variant.price));
      let discountAmount = 0;
      let offerNames: string[] = [];
      if (holder && product.isStudentDiscountEligible && price > 0 && offers.length > 0) {
        // Same engine and rules as the cart, priced for one unit.
        const result = computeBestOffers(
          [{ lineTotal: price, categoryId: product.categoryId ?? null }],
          offers,
        );
        discountAmount = Math.min(roundMoney(result.discountAmount), price);
        offerNames = result.applied.map((offer) => offer.name);
      }
      return {
        variantId: variant.id,
        price,
        discountAmount: roundMoney(discountAmount),
        discountedPrice: roundMoney(price - discountAmount),
        offerNames,
        holderType: holder?.holderType ?? null,
        productEligible: product.isStudentDiscountEligible,
      };
    });
  }

  /** The discount the user's cart qualifies for right now (preview and checkout use the same rules). */
  async computeForUser(
    userId: string,
    lines: CardDiscountLine[],
  ): Promise<CardDiscountComputation> {
    const holder = await this.loadHolder(userId);
    const eligibleLines: EngineLine[] = lines
      .filter((line) => line.isEligible && line.quantity > 0 && line.unitPrice > 0)
      .map((line) => ({
        lineTotal: roundMoney(line.unitPrice * line.quantity),
        categoryId: line.categoryId ?? null,
      }));
    const eligibleSubtotal = roundMoney(
      eligibleLines.reduce((sum, line) => sum + line.lineTotal, 0),
    );

    if (!holder) {
      return { eligibility: null, eligibleSubtotal, discountAmount: 0, appliedOffers: [] };
    }
    if (eligibleSubtotal <= 0) {
      return {
        eligibility: this.holderSummary(holder),
        eligibleSubtotal,
        discountAmount: 0,
        appliedOffers: [],
      };
    }

    const offers = await this.candidateOffers(holder);
    const result = computeBestOffers(eligibleLines, offers);
    const appliedOffers: AppliedOffer[] = result.applied.map((offer) => ({
      campaignId: offer.campaignId,
      name: offer.name,
      discountType:
        offer.discountType === 'fixed' ? CardDiscountType.FIXED : CardDiscountType.PERCENT,
      value: offer.value,
      amount: offer.amount,
    }));

    return {
      eligibility: this.holderSummary(holder),
      eligibleSubtotal,
      discountAmount: Math.min(result.discountAmount, eligibleSubtotal),
      appliedOffers,
    };
  }

  /**
   * Records the offers applied to an order, inside the order's transaction. Each
   * budgeted offer is locked and re-checked, so two orders cannot both spend the
   * last of a budget. An overrun rolls the whole order back.
   */
  async recordUsages(
    manager: EntityManager,
    orderId: string,
    userId: string,
    applied: AppliedOffer[],
  ): Promise<void> {
    const campaigns = manager.getRepository(DiscountCampaign);
    const usages = manager.getRepository(DiscountCampaignUsage);

    for (const offer of applied) {
      const campaign = await campaigns
        .createQueryBuilder('campaign')
        .setLock('pessimistic_write')
        .where('campaign.id = :id', { id: offer.campaignId })
        .getOne();
      if (!campaign) {
        throw new NotFoundException(
          'An offer on this order no longer exists. Please review your cart.',
        );
      }

      if (campaign.budgetTotal !== null) {
        const spent = await usages
          .createQueryBuilder('usage')
          .select('COALESCE(SUM(usage.amount), 0)', 'total')
          .where('usage.campaignId = :id', { id: offer.campaignId })
          .getRawOne<{ total: string }>();
        if (Number(spent?.total ?? 0) + offer.amount > Number(campaign.budgetTotal) + 0.001) {
          throw new ConflictException(
            `The offer "${campaign.name}" has run out. Please review your cart and try again.`,
          );
        }
      }

      await usages.insert({ campaignId: offer.campaignId, orderId, userId, amount: offer.amount });
    }
  }

  // --------------------------------------------------------------- admin

  /** Every offer with how often it has been used and how much it has given away. */
  async listCampaigns(): Promise<
    Array<DiscountCampaign & { uses: number; totalDiscount: number }>
  > {
    const campaigns = await this.campaignsRepository.find({
      order: { priority: 'DESC', createdAt: 'DESC' },
    });
    const stats = await this.usagesRepository
      .createQueryBuilder('usage')
      .select('usage.campaignId', 'campaignId')
      .addSelect('COUNT(DISTINCT usage.orderId)', 'uses')
      .addSelect('COALESCE(SUM(usage.amount), 0)', 'total')
      .groupBy('usage.campaignId')
      .getRawMany<{ campaignId: string; uses: string; total: string }>();
    const byId = new Map(stats.map((row) => [row.campaignId, row]));

    return campaigns.map((campaign) => {
      const row = byId.get(campaign.id);
      return {
        ...campaign,
        uses: Number(row?.uses ?? 0),
        totalDiscount: roundMoney(Number(row?.total ?? 0)),
      };
    });
  }

  async createCampaign(
    dto: CreateDiscountCampaignDto,
    actorUserId: string,
  ): Promise<DiscountCampaign> {
    const fields = this.toCampaignFields(dto);
    this.validateCampaign(fields);

    const saved = await this.campaignsRepository.save(
      this.campaignsRepository.create({
        ...fields,
        status: DiscountCampaignStatus.ACTIVE,
        createdByUserId: actorUserId,
      }),
    );

    await this.auditLogService.record({
      actorUserId,
      action: 'discount_campaign.created',
      entityName: 'DiscountCampaign',
      entityId: saved.id,
      newValue: { ...fields },
    });
    return saved;
  }

  async updateCampaign(
    id: string,
    dto: UpdateDiscountCampaignDto,
    actorUserId: string,
  ): Promise<DiscountCampaign> {
    const campaign = await this.findCampaignOrFail(id);
    if (campaign.status === DiscountCampaignStatus.ENDED) {
      throw new BadRequestException(
        'An ended offer cannot be changed. Create a new offer instead.',
      );
    }

    const previous = { ...campaign };
    const fields = { ...this.campaignFieldsOf(campaign), ...this.toCampaignFields(dto) };
    this.validateCampaign(fields);
    Object.assign(campaign, fields);
    const saved = await this.campaignsRepository.save(campaign);

    await this.auditLogService.record({
      actorUserId,
      action: 'discount_campaign.updated',
      entityName: 'DiscountCampaign',
      entityId: id,
      previousValue: this.campaignFieldsOf(previous),
      newValue: fields,
    });
    return saved;
  }

  async setCampaignStatus(
    id: string,
    status: DiscountCampaignStatus,
    actorUserId: string,
  ): Promise<DiscountCampaign> {
    const campaign = await this.findCampaignOrFail(id);
    if (campaign.status === DiscountCampaignStatus.ENDED) {
      throw new BadRequestException(
        'An ended offer cannot be reopened. Create a new offer instead.',
      );
    }
    const previousStatus = campaign.status;
    campaign.status = status;
    const saved = await this.campaignsRepository.save(campaign);

    await this.auditLogService.record({
      actorUserId,
      action: 'discount_campaign.status_changed',
      entityName: 'DiscountCampaign',
      entityId: id,
      previousValue: { status: previousStatus },
      newValue: { status },
    });
    return saved;
  }

  /** Card holders to pick from when naming individuals in an offer. */
  async searchHolders(query: string): Promise<
    Array<{
      holderId: string;
      name: string | null;
      holderType: string;
      cardNumber: string | null;
      school: string | null;
      district: string | null;
    }>
  > {
    const term = query.trim().toLowerCase();
    if (term.length < 2) return [];

    const rows = await this.profilesRepository
      .createQueryBuilder('profile')
      .leftJoin(User, 'user', 'user.id = profile.userId')
      .leftJoin(SmartCard, 'card', 'card.studentProfileId = profile.id')
      .select('profile.externalHolderId', 'holderId')
      .addSelect('profile.externalHolderType', 'holderType')
      .addSelect('profile.externalInstitutionName', 'school')
      .addSelect('profile.externalDistrict', 'district')
      .addSelect('user.fullName', 'name')
      .addSelect('card.cardNumber', 'cardNumber')
      .where('profile.externalHolderId IS NOT NULL')
      .andWhere(
        '(LOWER(user.fullName) LIKE :term OR card.cardNumber LIKE :raw OR profile.externalHolderId = :raw)',
        { term: `%${term}%`, raw: query.trim() },
      )
      .orderBy('user.fullName', 'ASC')
      .limit(25)
      .getRawMany<{
        holderId: string;
        holderType: string;
        school: string | null;
        district: string | null;
        name: string | null;
        cardNumber: string | null;
      }>();

    return rows.map((row) => ({
      holderId: row.holderId,
      name: row.name,
      holderType: row.holderType,
      cardNumber: row.cardNumber,
      school: row.school,
      district: row.district,
    }));
  }

  // -------------------------------------------------------------- helpers

  private async findCampaignOrFail(id: string): Promise<DiscountCampaign> {
    const campaign = await this.campaignsRepository.findOne({ where: { id } });
    if (!campaign) {
      throw new NotFoundException('Offer not found');
    }
    return campaign;
  }

  private toCampaignFields(
    dto: CreateDiscountCampaignDto | UpdateDiscountCampaignDto,
  ): Partial<DiscountCampaign> {
    const fields: Partial<DiscountCampaign> = {};
    if (dto.name !== undefined) fields.name = dto.name.trim();
    if (dto.description !== undefined) fields.description = dto.description?.trim() || null;
    if (dto.discountType !== undefined) {
      fields.discountType =
        dto.discountType === 'fixed' ? CardDiscountType.FIXED : CardDiscountType.PERCENT;
    }
    if (dto.value !== undefined) fields.value = dto.value;
    if (dto.maxDiscountPerOrder !== undefined)
      fields.maxDiscountPerOrder = dto.maxDiscountPerOrder ?? null;
    if (dto.budgetTotal !== undefined) fields.budgetTotal = dto.budgetTotal ?? null;
    if (dto.perPersonLimit !== undefined) fields.perPersonLimit = dto.perPersonLimit ?? null;
    if (dto.startsAt !== undefined) fields.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    if (dto.endsAt !== undefined) fields.endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    if (dto.priority !== undefined) fields.priority = dto.priority;
    if (dto.audience !== undefined) fields.audience = this.cleanAudience(dto.audience);
    if (dto.productScope !== undefined) fields.productScope = dto.productScope;
    if (dto.categoryId !== undefined) fields.categoryId = dto.categoryId ?? null;
    return fields;
  }

  /** Admin: area names for the offer's audience picker. Provinces and districts come from the geography tree; cities and schools from holder records. */
  async searchAreas(level: AreaLevel, query: string, provinces: string[]): Promise<string[]> {
    if (level === 'province') return matchingProvinces(query);
    if (level === 'district') return matchingDistricts(query, provinces);

    const term = query.trim().toLowerCase();
    if (term.length === 0) return [];
    const column = level === 'city' ? 'profile.externalCity' : 'profile.externalInstitutionName';
    const rows = await this.profilesRepository
      .createQueryBuilder('profile')
      .select(column, 'name')
      .distinct(true)
      .where(`${column} IS NOT NULL`)
      .andWhere(`LOWER(${column}) LIKE :term`, { term: `%${term}%` })
      .orderBy('name', 'ASC')
      .limit(25)
      .getRawMany<{ name: string }>();
    return rows.map((row) => row.name);
  }

  private cleanAudience(audience: DiscountCampaignAudience): DiscountCampaignAudience {
    const trimmed = (list?: string[]) =>
      list ? list.map((entry) => entry.trim()).filter((entry) => entry.length > 0) : undefined;

    const provinces = canonicalizeProvinces(audience.provinces ?? []);
    if (provinces.unknown.length > 0) {
      throw new BadRequestException(
        `Unknown province: ${provinces.unknown.join(', ')}. Pick provinces from the list.`,
      );
    }
    const districts = canonicalizeDistricts(audience.districts ?? [], provinces.names);
    if (districts.unknown.length > 0) {
      throw new BadRequestException(
        `Unknown district for the selected provinces: ${districts.unknown.join(', ')}. Pick districts from the list.`,
      );
    }

    return {
      holderTypes: audience.holderTypes?.length ? audience.holderTypes : undefined,
      provinces: audience.provinces ? provinces.names : undefined,
      districts: audience.districts ? districts.names : undefined,
      cities: trimmed(audience.cities),
      schools: trimmed(audience.schools),
      holderIds: trimmed(audience.holderIds),
    };
  }

  private campaignFieldsOf(campaign: DiscountCampaign): Partial<DiscountCampaign> {
    return {
      name: campaign.name,
      description: campaign.description,
      discountType: campaign.discountType,
      value: campaign.value,
      maxDiscountPerOrder: campaign.maxDiscountPerOrder,
      budgetTotal: campaign.budgetTotal,
      perPersonLimit: campaign.perPersonLimit,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      priority: campaign.priority,
      audience: campaign.audience,
      productScope: campaign.productScope,
      categoryId: campaign.categoryId,
    };
  }

  private validateCampaign(fields: Partial<DiscountCampaign>): void {
    if (fields.discountType === CardDiscountType.PERCENT && (fields.value ?? 0) > 100) {
      throw new BadRequestException('A percentage offer cannot be more than 100%.');
    }
    if (fields.startsAt && fields.endsAt && fields.endsAt.getTime() <= fields.startsAt.getTime()) {
      throw new BadRequestException('The end date must be after the start date.');
    }
    if (fields.productScope === 'category' && !fields.categoryId) {
      throw new BadRequestException('Choose a category for an offer limited to one category.');
    }
    if (fields.productScope !== 'category') {
      fields.categoryId = null;
    }
  }
}
