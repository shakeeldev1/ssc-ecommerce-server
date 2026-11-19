import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { PAKISTAN_GEO } from '@/modules/partners/data/pakistan-geo.data';
import {
  CreatePartnerBranchDto,
  UpdatePartnerBranchDto,
} from '@/modules/partners/dto/partner-branch.dto';
import {
  CreatePartnerOfferDto,
  UpdatePartnerOfferDto,
} from '@/modules/partners/dto/partner-offer.dto';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PartnerOffer } from '@/modules/partners/entities/partner-offer.entity';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';
import {
  PartnerBranchView,
  PartnerOfferView,
} from '@/modules/partners/interfaces/partner-offers-view.interface';
import { PartnersService } from '@/modules/partners/services/partners.service';

/** The commercial terms of an offer, after merging an update with what is stored. */
interface OfferTerms {
  discountType: PartnerOfferDiscountType;
  value: number;
  maxDiscountAmount: number | null;
  minBillAmount: number;
  validFrom: Date | null;
  validTo: Date | null;
}

/**
 * Branches and discount offers of a partner. Owners (partner admins) manage them; admins can pause any
 * offer. Every value a student sees is checked here, so the offer rules hold whatever the client sends.
 */
@Injectable()
export class PartnerOffersService {
  constructor(
    @InjectRepository(PartnerBranch)
    private readonly branchesRepository: Repository<PartnerBranch>,
    @InjectRepository(PartnerOffer)
    private readonly offersRepository: Repository<PartnerOffer>,
    @InjectRepository(PartnerMember)
    private readonly membersRepository: Repository<PartnerMember>,
    private readonly partnersService: PartnersService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async listBranches(userId: string): Promise<PartnerBranchView[]> {
    const { partner } = await this.partnersService.getMembership(userId);
    const branches = await this.branchesRepository.find({
      where: { partnerId: partner.id },
      order: { name: 'ASC' },
    });
    return branches.map(toBranchView);
  }

  async createBranch(userId: string, dto: CreatePartnerBranchDto): Promise<PartnerBranchView> {
    const { partner } = await this.ownerMembership(userId);
    const saved = await this.branchesRepository.save(
      this.branchesRepository.create({
        partnerId: partner.id,
        name: dto.name.trim(),
        district: officialDistrict(dto.district),
        tehsil: dto.tehsil?.trim() || null,
        addressLine: dto.addressLine.trim(),
        phone: dto.phone?.trim() || null,
        isActive: true,
      }),
    );
    await this.audit(userId, 'partner.branch_created', 'PartnerBranch', saved.id, {
      name: saved.name,
    });
    return toBranchView(saved);
  }

  async updateBranch(
    userId: string,
    branchId: string,
    dto: UpdatePartnerBranchDto,
  ): Promise<PartnerBranchView> {
    const { partner } = await this.ownerMembership(userId);
    const branch = await this.findBranchOrFail(partner.id, branchId);

    if (dto.name !== undefined) branch.name = dto.name.trim();
    if (dto.district !== undefined) branch.district = officialDistrict(dto.district);
    if (dto.tehsil !== undefined) branch.tehsil = dto.tehsil?.trim() || null;
    if (dto.addressLine !== undefined) branch.addressLine = dto.addressLine.trim();
    if (dto.phone !== undefined) branch.phone = dto.phone?.trim() || null;
    if (dto.isActive !== undefined) branch.isActive = dto.isActive;

    const saved = await this.branchesRepository.save(branch);
    await this.audit(userId, 'partner.branch_updated', 'PartnerBranch', branchId, {
      isActive: saved.isActive,
    });
    return toBranchView(saved);
  }

  async listOffers(userId: string): Promise<PartnerOfferView[]> {
    const { partner } = await this.partnersService.getMembership(userId);
    const offers = await this.offersRepository.find({
      where: { partnerId: partner.id },
      relations: { branch: true },
      order: { priority: 'DESC', createdAt: 'DESC' },
    });
    return offers.map(toOfferView);
  }

  /** Admin: every offer of one partner, for the partner's admin page. */
  async listOffersForPartner(partnerId: string): Promise<PartnerOfferView[]> {
    const offers = await this.offersRepository.find({
      where: { partnerId },
      relations: { branch: true },
      order: { priority: 'DESC', createdAt: 'DESC' },
    });
    return offers.map(toOfferView);
  }

  async createOffer(userId: string, dto: CreatePartnerOfferDto): Promise<PartnerOfferView> {
    const { partner } = await this.ownerMembership(userId);
    const terms = mergeTerms(undefined, dto);
    validateTerms(terms);
    await this.assertBranchBelongs(partner.id, dto.branchId ?? null);

    const saved = await this.offersRepository.save(
      this.offersRepository.create({
        partnerId: partner.id,
        branchId: dto.branchId ?? null,
        name: dto.name.trim(),
        ...terms,
        priority: dto.priority ?? 0,
        status: PartnerOfferStatus.ACTIVE,
      }),
    );
    await this.audit(userId, 'partner.offer_created', 'PartnerOffer', saved.id, {
      name: saved.name,
    });
    return toOfferView(await this.loadOfferOrFail(saved.id));
  }

  async updateOffer(
    userId: string,
    offerId: string,
    dto: UpdatePartnerOfferDto,
  ): Promise<PartnerOfferView> {
    const { partner } = await this.ownerMembership(userId);
    const offer = await this.findOfferOrFail(partner.id, offerId);

    const terms = mergeTerms(offer, dto);
    validateTerms(terms);
    if (dto.branchId !== undefined) {
      await this.assertBranchBelongs(partner.id, dto.branchId ?? null);
      offer.branchId = dto.branchId ?? null;
    }

    if (dto.name !== undefined) offer.name = dto.name.trim();
    if (dto.priority !== undefined) offer.priority = dto.priority;
    if (dto.status !== undefined) offer.status = dto.status;
    Object.assign(offer, terms);

    await this.offersRepository.save(offer);
    await this.audit(userId, 'partner.offer_updated', 'PartnerOffer', offerId, {
      status: offer.status,
    });
    return toOfferView(await this.loadOfferOrFail(offerId));
  }

  /** Admin: pause or resume any offer of any partner. */
  async setStatusByAdmin(
    partnerId: string,
    offerId: string,
    status: PartnerOfferStatus,
    actorUserId: string,
  ): Promise<PartnerOfferView> {
    const offer = await this.findOfferOrFail(partnerId, offerId);
    const previous = offer.status;
    offer.status = status;
    await this.offersRepository.save(offer);
    await this.auditLogService.record({
      actorUserId,
      action: 'partner.offer_status_changed',
      entityName: 'PartnerOffer',
      entityId: offerId,
      previousValue: { status: previous },
      newValue: { status },
    });
    return toOfferView(await this.loadOfferOrFail(offerId));
  }

  /** Partner admin: limit a team member to one branch, or let them work at every branch. */
  async assignMemberBranch(
    ownerUserId: string,
    memberId: string,
    branchId: string | null,
  ): Promise<{ memberId: string; branchId: string | null }> {
    const { partner } = await this.ownerMembership(ownerUserId);
    const member = await this.membersRepository.findOne({
      where: { id: memberId, partnerId: partner.id },
    });
    if (!member) throw new NotFoundException('Team member not found');
    if (member.memberRole === PartnerMemberRole.ADMIN) {
      throw new BadRequestException('Partner admins work at every branch.');
    }
    await this.assertBranchBelongs(partner.id, branchId);

    member.branchId = branchId;
    await this.membersRepository.save(member);
    await this.audit(ownerUserId, 'partner.member_branch_assigned', 'PartnerMember', memberId, {
      branchId,
    });
    return { memberId, branchId };
  }

  /** A partner admin, with the business approved. */
  private async ownerMembership(userId: string) {
    const membership = await this.partnersService.getMembership(userId);
    this.partnersService.assertAdminMember(membership);
    this.partnersService.assertApproved(membership.partner);
    return membership;
  }

  private async assertBranchBelongs(partnerId: string, branchId: string | null): Promise<void> {
    if (branchId === null) return;
    const branch = await this.branchesRepository.findOne({ where: { id: branchId, partnerId } });
    if (!branch) {
      throw new BadRequestException('Choose a branch that belongs to your business.');
    }
  }

  private async findBranchOrFail(partnerId: string, branchId: string): Promise<PartnerBranch> {
    const branch = await this.branchesRepository.findOne({ where: { id: branchId, partnerId } });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  private async findOfferOrFail(partnerId: string, offerId: string): Promise<PartnerOffer> {
    const offer = await this.offersRepository.findOne({ where: { id: offerId, partnerId } });
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  private async loadOfferOrFail(offerId: string): Promise<PartnerOffer> {
    const offer = await this.offersRepository.findOne({
      where: { id: offerId },
      relations: { branch: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    return offer;
  }

  private audit(
    actorUserId: string,
    action: string,
    entityName: string,
    entityId: string,
    newValue: Record<string, unknown>,
  ): Promise<void> {
    return this.auditLogService.record({ actorUserId, action, entityName, entityId, newValue });
  }
}

/** Official spelling of a district from the area list, ignoring case and extra spaces. */
export const officialDistrict = (value: string): string => {
  const wanted = value.trim().toLowerCase();
  for (const regions of Object.values(PAKISTAN_GEO)) {
    for (const districts of Object.values(regions)) {
      const match = Object.keys(districts).find((name) => name.toLowerCase() === wanted);
      if (match) return match;
    }
  }
  throw new BadRequestException(
    `"${value.trim()}" is not in the area list. Choose a district from the list.`,
  );
};

/** Merges an update (or a new offer's values) into the stored terms. Fields left out keep their value. */
export const mergeTerms = (
  current: Partial<OfferTerms> | undefined,
  dto: Partial<CreatePartnerOfferDto>,
): OfferTerms => ({
  discountType: dto.discountType ?? current?.discountType ?? PartnerOfferDiscountType.PERCENT,
  value: dto.value ?? current?.value ?? 0,
  maxDiscountAmount:
    dto.maxDiscountAmount !== undefined
      ? (dto.maxDiscountAmount ?? null)
      : (current?.maxDiscountAmount ?? null),
  minBillAmount: dto.minBillAmount ?? current?.minBillAmount ?? 0,
  validFrom: dto.validFrom !== undefined ? parseDate(dto.validFrom) : (current?.validFrom ?? null),
  validTo: dto.validTo !== undefined ? parseDate(dto.validTo) : (current?.validTo ?? null),
});

const parseDate = (value: string | null | undefined): Date | null =>
  value ? new Date(value) : null;

/** Rules every saved offer must pass. */
export const validateTerms = (terms: OfferTerms): void => {
  if (terms.discountType === PartnerOfferDiscountType.PERCENT && terms.value > 100) {
    throw new BadRequestException('A percentage offer cannot be more than 100%.');
  }
  if (terms.discountType === PartnerOfferDiscountType.FIXED && terms.maxDiscountAmount !== null) {
    throw new BadRequestException(
      'A fixed amount offer has no maximum discount. Remove the maximum, or choose a percentage offer.',
    );
  }
  if (terms.validFrom && terms.validTo && terms.validTo <= terms.validFrom) {
    throw new BadRequestException('The end date must be after the start date.');
  }
};

const toBranchView = (branch: PartnerBranch): PartnerBranchView => ({
  id: branch.id,
  name: branch.name,
  district: branch.district,
  tehsil: branch.tehsil,
  addressLine: branch.addressLine,
  phone: branch.phone,
  isActive: branch.isActive,
  createdAt: branch.createdAt,
});

const toOfferView = (offer: PartnerOffer): PartnerOfferView => ({
  id: offer.id,
  name: offer.name,
  branchId: offer.branchId,
  branchName: offer.branch?.name ?? null,
  discountType: offer.discountType,
  value: offer.value,
  maxDiscountAmount: offer.maxDiscountAmount,
  minBillAmount: offer.minBillAmount,
  validFrom: offer.validFrom,
  validTo: offer.validTo,
  priority: offer.priority,
  status: offer.status,
  createdAt: offer.createdAt,
});
