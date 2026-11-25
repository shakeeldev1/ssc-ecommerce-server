import { consentRecord } from '@/common/legal/legal-consent';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { escapeLike } from '@/common/utils/escape-like.util';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';
import { ApplyPartnerDto } from '@/modules/partners/dto/apply-partner.dto';
import { ListPartnersQueryDto } from '@/modules/partners/dto/list-partners-query.dto';
import { PartnerApplicationResponseDto } from '@/modules/partners/dto/partner-application-response.dto';
import { PartnerDirectoryQueryDto } from '@/modules/partners/dto/partner-directory-query.dto';
import { UpdatePartnerProfileDto } from '@/modules/partners/dto/update-partner-profile.dto';
import { UpdatePartnerStatusDto } from '@/modules/partners/dto/update-partner-status.dto';
import { UpdatePartnerTermsDto } from '@/modules/partners/dto/update-partner-terms.dto';
import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerOffer } from '@/modules/partners/entities/partner-offer.entity';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';
import type { DirectoryOfferView } from '@/modules/partners/interfaces/partner-views.interface';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PaymentFrequency } from '@/modules/partners/enums/payment-frequency.enum';
import {
  ALLOWED_PARTNER_STATUS_TRANSITIONS,
  PartnerStatus,
} from '@/modules/partners/enums/partner-status.enum';
import { PartnerMembership } from '@/modules/partners/interfaces/partner-membership.interface';
import {
  PartnerAdminDetailView,
  PartnerAdminView,
  PartnerDirectoryItem,
  PartnerMemberView,
  PartnerSelfView,
} from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerLedgerService } from '@/modules/partners/services/partner-ledger.service';
import { CommissionAgreementsService } from '@/modules/commission-engine/services/commission-agreements.service';
import { findGeoAddressError } from '@/modules/partners/utils/partner-address.util';
import { canVersionAsPercent } from '@/modules/partners/utils/legacy-commission-terms.util';
import {
  maskCnic,
  toMemberView,
  toPartnerAdminView,
  toPartnerDirectoryItem,
  toPartnerSelfView,
} from '@/modules/partners/utils/partner-views.util';

const BCRYPT_SALT_ROUNDS = 10;

/** Keys whose values must not be copied into the audit log in clear text. */
const AUDIT_REDACTED_KEYS = new Set(['ownerCnic']);

const redactForAudit = (values: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      AUDIT_REDACTED_KEYS.has(key) && typeof value === 'string' ? maskCnic(value) : value,
    ]),
  );

const pick = (partner: Partner, keys: string[]): Record<string, unknown> =>
  Object.fromEntries(
    keys.map((key) => [key, (partner as unknown as Record<string, unknown>)[key] ?? null]),
  );

/** Name of the offer that carries a partner's flat discount terms. */
export const STANDARD_OFFER_NAME = 'Standard discount';

@Injectable()
export class PartnersService {
  constructor(
    @InjectRepository(Partner)
    private readonly partnersRepository: Repository<Partner>,
    @InjectRepository(PartnerMember)
    private readonly membersRepository: Repository<PartnerMember>,
    @InjectRepository(PartnerOffer)
    private readonly offersRepository: Repository<PartnerOffer>,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
    private readonly auditLogService: AuditLogService,
    private readonly ledgerService: PartnerLedgerService,
    private readonly dataSource: DataSource,
    private readonly commissionAgreements: CommissionAgreementsService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Registration
  // ---------------------------------------------------------------------------------------------

  /**
   * Creates the owner's partner-role account and the partner (status pending), then sends an email
   * OTP. Admin approval comes later, the same way vendor applications work.
   */
  async apply(dto: ApplyPartnerDto): Promise<PartnerApplicationResponseDto> {
    const addressError = findGeoAddressError(dto.address);
    if (addressError) {
      throw new BadRequestException(addressError);
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      ...consentRecord(),
      email: dto.email,
      phone: dto.ownerMobile,
      passwordHash,
      fullName: dto.ownerFullName,
      role: UserRole.PARTNER,
      bloodGroup: dto.bloodGroup,
    });

    let partner: Partner;
    try {
      partner = await this.dataSource.transaction(async (em) => {
        const saved = await em.getRepository(Partner).save(
          em.getRepository(Partner).create({
            businessName: dto.businessName,
            businessType: dto.businessType,
            registrationNumber: dto.registrationNumber ?? null,
            description: dto.description ?? null,
            province: dto.address.province,
            region: dto.address.region,
            district: dto.address.district,
            tehsil: dto.address.tehsil,
            place: dto.address.place,
            addressLine: dto.address.addressLine,
            publicPhone: dto.publicPhone,
            publicEmail: dto.publicEmail.toLowerCase(),
            ownerFullName: dto.ownerFullName,
            ownerCnic: dto.ownerCnic,
            ownerMobile: dto.ownerMobile,
            discountPercent: 0,
            maxDiscountAmount: null,
            commissionPercent: 0,
            paymentFrequency: PaymentFrequency.MANUAL,
            status: PartnerStatus.PENDING,
          }),
        );
        await em.getRepository(PartnerMember).save(
          em.getRepository(PartnerMember).create({
            partnerId: saved.id,
            userId: user.id,
            memberRole: PartnerMemberRole.ADMIN,
          }),
        );
        return saved;
      });
    } catch (error) {
      // Do not leave a login account behind for an application that never got saved.
      await this.usersService.removeById(user.id);
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'partner.apply',
      entityName: 'Partner',
      entityId: partner.id,
    });

    await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);

    return {
      email: user.email,
      message: 'Application submitted. An OTP has been sent to your email to verify it.',
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Membership and guards (used by the partner-side services)
  // ---------------------------------------------------------------------------------------------

  async getMembership(userId: string): Promise<PartnerMembership> {
    const member = await this.membersRepository.findOne({
      where: { userId },
      relations: { partner: true },
    });
    if (!member) {
      throw new ForbiddenException('No partner account is linked to this user');
    }
    return { partner: member.partner, member };
  }

  assertAdminMember(membership: PartnerMembership): void {
    if (membership.member.memberRole !== PartnerMemberRole.ADMIN) {
      throw new ForbiddenException('Only a partner admin can do this');
    }
  }

  /** Only an approved partner may transact: look up cards, record sales. */
  assertApproved(partner: Partner): void {
    if (partner.status !== PartnerStatus.APPROVED) {
      throw new ForbiddenException(
        `This partner is ${partner.status}. Only approved partners can record sales.`,
      );
    }
  }

  async findOrFail(id: string): Promise<Partner> {
    const partner = await this.partnersRepository.findOne({ where: { id } });
    if (!partner) {
      throw new NotFoundException('Partner not found');
    }
    return partner;
  }

  async listMembers(partnerId: string): Promise<PartnerMemberView[]> {
    const members = await this.membersRepository
      .createQueryBuilder('member')
      .innerJoin('member.user', 'user')
      .addSelect(['user.id', 'user.fullName', 'user.email'])
      .where('member.partnerId = :partnerId', { partnerId })
      .orderBy('member.createdAt', 'ASC')
      .getMany();
    return members.map(toMemberView);
  }

  // ---------------------------------------------------------------------------------------------
  // Partner self-service
  // ---------------------------------------------------------------------------------------------

  async getMyPartner(userId: string): Promise<PartnerSelfView> {
    const { partner } = await this.getMembership(userId);
    return toPartnerSelfView(partner);
  }

  /** Partner admins edit business and owner details. Terms and status stay with the platform. */
  async updateMyProfile(userId: string, dto: UpdatePartnerProfileDto): Promise<PartnerSelfView> {
    const membership = await this.getMembership(userId);
    this.assertAdminMember(membership);
    const { partner } = membership;

    if (dto.address) {
      const addressError = findGeoAddressError(dto.address);
      if (addressError) {
        throw new BadRequestException(addressError);
      }
    }

    const patch: Partial<Partner> = {};
    if (dto.businessName !== undefined) patch.businessName = dto.businessName;
    if (dto.businessType !== undefined) patch.businessType = dto.businessType;
    if (dto.registrationNumber !== undefined) patch.registrationNumber = dto.registrationNumber;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.publicPhone !== undefined) patch.publicPhone = dto.publicPhone;
    if (dto.publicEmail !== undefined) patch.publicEmail = dto.publicEmail.toLowerCase();
    if (dto.ownerFullName !== undefined) patch.ownerFullName = dto.ownerFullName;
    if (dto.ownerCnic !== undefined) patch.ownerCnic = dto.ownerCnic;
    if (dto.ownerMobile !== undefined) patch.ownerMobile = dto.ownerMobile;
    if (dto.address) {
      patch.province = dto.address.province;
      patch.region = dto.address.region;
      patch.district = dto.address.district;
      patch.tehsil = dto.address.tehsil;
      patch.place = dto.address.place;
      patch.addressLine = dto.address.addressLine;
    }

    const keys = Object.keys(patch);
    if (keys.length === 0) {
      return toPartnerSelfView(partner);
    }

    await this.partnersRepository.update(partner.id, patch);
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'partner.profile_updated',
      entityName: 'Partner',
      entityId: partner.id,
      previousValue: redactForAudit(pick(partner, keys)),
      newValue: redactForAudit(patch),
    });

    return toPartnerSelfView(await this.findOrFail(partner.id));
  }

  // ---------------------------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------------------------

  async listForAdmin(query: ListPartnersQueryDto): Promise<PaginatedResult<PartnerAdminView>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.partnersRepository.createQueryBuilder('partner');

    if (query.status) builder.andWhere('partner.status = :status', { status: query.status });
    if (query.type) builder.andWhere('partner.businessType = :type', { type: query.type });
    if (query.search?.trim()) {
      const search = `%${escapeLike(query.search.trim().toLowerCase())}%`;
      builder.andWhere('LOWER(partner.businessName) LIKE :search', { search });
    }

    const [items, total] = await builder
      .orderBy('partner.createdAt', 'DESC')
      .addOrderBy('partner.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items: items.map(toPartnerAdminView), total, page, limit };
  }

  async getForAdmin(id: string): Promise<PartnerAdminDetailView> {
    const partner = await this.findOrFail(id);
    const [members, unsettledCommission, open] = await Promise.all([
      this.listMembers(id),
      this.ledgerService.unsettledCommission(id),
      this.ledgerService.openSettlements(id),
    ]);

    return {
      ...toPartnerAdminView(partner),
      members,
      unsettledCommission,
      awaitingSettlementAmount: open.amount,
      openSettlementCount: open.count,
    };
  }

  /**
   * Approve, reject, suspend or reactivate a partner. Suspension also suspends the team's login
   * accounts, and approval restores accounts that were suspended this way, as vendors do.
   */
  async updateStatus(
    id: string,
    dto: UpdatePartnerStatusDto,
    actorUserId: string,
  ): Promise<PartnerAdminView> {
    const partner = await this.findOrFail(id);
    const target = dto.status;

    if (!ALLOWED_PARTNER_STATUS_TRANSITIONS[partner.status].includes(target)) {
      throw new BadRequestException(`Cannot move a partner from ${partner.status} to ${target}`);
    }
    if (target === PartnerStatus.APPROVED && partner.discountPercent <= 0) {
      throw new BadRequestException(
        'Set a discount above 0% in the terms before approving this partner',
      );
    }
    const reason = dto.reason?.trim() ?? '';
    if (target === PartnerStatus.REJECTED && reason.length === 0) {
      throw new BadRequestException('A reason is required when rejecting a partner');
    }

    const memberUserIds = (await this.membersRepository.find({ where: { partnerId: id } })).map(
      (member) => member.userId,
    );

    await this.dataSource.transaction(async (em) => {
      const result = await em.getRepository(Partner).update(
        { id, status: partner.status },
        {
          status: target,
          rejectionReason: target === PartnerStatus.REJECTED ? reason : null,
          approvedAt:
            target === PartnerStatus.APPROVED
              ? (partner.approvedAt ?? new Date())
              : partner.approvedAt,
        },
      );
      if (!result.affected) {
        throw new ConflictException('This partner changed while being updated. Refresh and retry.');
      }
      await this.syncMemberAccounts(em, memberUserIds, target);
    });

    const action = this.statusAuditAction(partner.status, target);
    await this.auditLogService.record({
      actorUserId,
      action,
      entityName: 'Partner',
      entityId: id,
      previousValue: { status: partner.status },
      newValue: target === PartnerStatus.REJECTED ? { status: target, reason } : { status: target },
    });

    return toPartnerAdminView(await this.findOrFail(id));
  }

  /**
   * Keeps the partner's "Standard discount" offer in step with the flat terms an admin sets. A zero
   * discount pauses the standard offer rather than deleting it.
   */
  private async syncStandardOffer(
    partnerId: string,
    discountPercent: number,
    maxDiscountAmount: number | null,
  ): Promise<void> {
    const standard = await this.offersRepository.findOne({
      where: { partnerId, name: STANDARD_OFFER_NAME },
    });
    if (discountPercent <= 0) {
      if (standard) {
        standard.status = PartnerOfferStatus.PAUSED;
        await this.offersRepository.save(standard);
      }
      return;
    }
    const terms = {
      discountType: PartnerOfferDiscountType.PERCENT,
      value: discountPercent,
      maxDiscountAmount,
      status: PartnerOfferStatus.ACTIVE,
    };
    if (standard) {
      await this.offersRepository.save(Object.assign(standard, terms));
    } else {
      await this.offersRepository.save(
        this.offersRepository.create({
          partnerId,
          name: STANDARD_OFFER_NAME,
          minBillAmount: 0,
          priority: 0,
          ...terms,
        }),
      );
    }
  }

  async updateTerms(
    id: string,
    dto: UpdatePartnerTermsDto,
    actorUserId: string,
  ): Promise<PartnerAdminView> {
    const partner = await this.findOrFail(id);

    const patch: Partial<
      Pick<
        Partner,
        'discountPercent' | 'maxDiscountAmount' | 'commissionPercent' | 'paymentFrequency'
      >
    > = {};
    if (dto.discountPercent !== undefined) patch.discountPercent = dto.discountPercent;
    if (dto.maxDiscountAmount !== undefined) patch.maxDiscountAmount = dto.maxDiscountAmount;
    if (dto.commissionPercent !== undefined) patch.commissionPercent = dto.commissionPercent;
    if (dto.paymentFrequency !== undefined) patch.paymentFrequency = dto.paymentFrequency;

    const keys = Object.keys(patch);
    if (keys.length === 0) {
      throw new BadRequestException('Send at least one term to change');
    }

    // A commission change is a new agreement version (commission design, section 5.1).
    // Existing shares are kept; the new version is validated before the partner row changes.
    if (patch.commissionPercent !== undefined) {
      const current = await this.commissionAgreements.findCurrent('partner', id);
      // A fixed-amount agreement is managed in the agreement panel. This legacy percent field must not
      // turn it into a percentage, so only a percent (or missing) agreement gets a new version.
      if (canVersionAsPercent(current)) {
        await this.commissionAgreements.createVersion(
          {
            subjectType: 'partner',
            subjectId: id,
            totalType: 'percent',
            totalValue: patch.commissionPercent,
            reason: 'Commission changed from partner terms',
            splits: (current?.splits ?? []).map((split) => ({
              beneficiaryType: split.beneficiaryType,
              valueType: split.valueType,
              value: split.value,
            })),
          },
          actorUserId,
        );
      }
    }

    await this.partnersRepository.update(id, patch);
    if (patch.discountPercent !== undefined || patch.maxDiscountAmount !== undefined) {
      await this.syncStandardOffer(
        id,
        patch.discountPercent ?? partner.discountPercent,
        patch.maxDiscountAmount !== undefined ? patch.maxDiscountAmount : partner.maxDiscountAmount,
      );
    }
    await this.auditLogService.record({
      actorUserId,
      action: 'partner.terms_updated',
      entityName: 'Partner',
      entityId: id,
      previousValue: pick(partner, keys),
      newValue: patch,
    });

    return toPartnerAdminView(await this.findOrFail(id));
  }

  // ---------------------------------------------------------------------------------------------
  // Public directory
  // ---------------------------------------------------------------------------------------------

  /** Approved partners only. Explicit columns, so the owner's CNIC and contact details never load. */
  async listDirectory(
    query: PartnerDirectoryQueryDto,
  ): Promise<PaginatedResult<PartnerDirectoryItem>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.partnersRepository
      .createQueryBuilder('partner')
      .select([
        'partner.id',
        'partner.businessName',
        'partner.businessType',
        'partner.province',
        'partner.region',
        'partner.district',
        'partner.tehsil',
        'partner.place',
        'partner.addressLine',
        'partner.discountPercent',
        'partner.maxDiscountAmount',
        'partner.description',
        'partner.publicPhone',
      ])
      .where('partner.status = :status', { status: PartnerStatus.APPROVED });

    if (query.type) builder.andWhere('partner.businessType = :type', { type: query.type });
    if (query.district) {
      builder.andWhere('LOWER(partner.district) = LOWER(:district)', { district: query.district });
    }
    if (query.tehsil) {
      builder.andWhere('LOWER(partner.tehsil) = LOWER(:tehsil)', { tehsil: query.tehsil });
    }
    if (query.search?.trim()) {
      const search = `%${escapeLike(query.search.trim().toLowerCase())}%`;
      builder.andWhere('LOWER(partner.businessName) LIKE :search', { search });
    }

    const [items, total] = await builder
      .orderBy('partner.businessName', 'ASC')
      .addOrderBy('partner.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const offersByPartner = await this.currentOffersFor(items.map((partner) => partner.id));
    return {
      items: items.map((partner) => ({
        ...toPartnerDirectoryItem(partner),
        offers: offersByPartner.get(partner.id) ?? [],
      })),
      total,
      page,
      limit,
    };
  }

  /** Offers a student can use right now, per partner. Paused offers and offers outside their dates are left out. */
  private async currentOffersFor(partnerIds: string[]): Promise<Map<string, DirectoryOfferView[]>> {
    const byPartner = new Map<string, DirectoryOfferView[]>();
    if (partnerIds.length === 0) return byPartner;

    const now = new Date();
    const offers = await this.offersRepository.find({
      where: { partnerId: In(partnerIds), status: PartnerOfferStatus.ACTIVE },
      relations: { branch: true },
      order: { priority: 'DESC', value: 'DESC' },
    });
    for (const offer of offers) {
      if (offer.validFrom && now < offer.validFrom) continue;
      if (offer.validTo && now > offer.validTo) continue;
      const list = byPartner.get(offer.partnerId) ?? [];
      list.push({
        name: offer.name,
        discountType: offer.discountType,
        value: offer.value,
        maxDiscountAmount: offer.maxDiscountAmount,
        minBillAmount: offer.minBillAmount,
        branchName: offer.branch?.name ?? null,
        validTo: offer.validTo,
      });
      byPartner.set(offer.partnerId, list);
    }
    return byPartner;
  }

  // ---------------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------------

  private async syncMemberAccounts(
    em: EntityManager,
    userIds: string[],
    status: PartnerStatus,
  ): Promise<void> {
    if (userIds.length === 0) return;
    const users = em.getRepository(User);
    if (status === PartnerStatus.SUSPENDED) {
      await users.update(
        { id: In(userIds), status: UserStatus.ACTIVE },
        { status: UserStatus.SUSPENDED },
      );
    }
    if (status === PartnerStatus.APPROVED) {
      await users.update(
        { id: In(userIds), status: UserStatus.SUSPENDED },
        { status: UserStatus.ACTIVE },
      );
    }
  }

  private statusAuditAction(from: PartnerStatus, to: PartnerStatus): string {
    switch (to) {
      case PartnerStatus.APPROVED:
        return from === PartnerStatus.SUSPENDED ? 'partner.reactivated' : 'partner.approved';
      case PartnerStatus.REJECTED:
        return 'partner.rejected';
      case PartnerStatus.SUSPENDED:
        return 'partner.suspended';
      default:
        return 'partner.status_changed';
    }
  }
}
