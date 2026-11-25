import { roundMoney } from '@/common/money/round-money';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { CancelPartnerSaleDto } from '@/modules/partners/dto/cancel-partner-sale.dto';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { SaleAttributionService } from '@/modules/sale-attribution/sale-attribution.service';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import {
  ConfirmPartnerRedemptionDto,
  PartnerRedemptionDto,
} from '@/modules/partners/dto/partner-redemption.dto';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerOffer } from '@/modules/partners/entities/partner-offer.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import {
  RedemptionOfferSummary,
  RedemptionQuoteView,
} from '@/modules/partners/interfaces/partner-redemption-view.interface';
import { PartnerTransactionView } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { evaluateCardEligibility } from '@/modules/partners/utils/card-eligibility.util';
import { generateInvoiceNumber } from '@/modules/partners/utils/invoice-number.util';
import {
  cooldownMinutesLeft,
  discountFor,
  offerBlockReason,
  selectBestOffer,
  type OfferCandidate,
} from '@/modules/partners/utils/offer-selection.util';
import { toPartnerTransactionView } from '@/modules/partners/utils/partner-views.util';
import { CommissionAgreementsService } from '@/modules/commission-engine/services/commission-agreements.service';
import { CommissionLedgerService } from '@/modules/commission-engine/services/commission-ledger.service';
import { CommissionOutboxService } from '@/modules/commission-engine/services/commission-outbox.service';
import { commissionTotalOf } from '@/modules/commission-engine/utils/calculate-commission';

const DEFAULT_COOLDOWN_MINUTES = 30;

interface RedemptionPlan {
  partner: Partner;
  card: SmartCard;
  branchId: string | null;
  offer: PartnerOffer | null;
  discountAmount: number;
  offerBlockReason: string | null;
  eligibility: { eligible: boolean; reason: string | null };
  cooldownMinutesLeft: number;
}

/**
 * Card redemptions at a partner: quote first (nothing is saved), then confirm. The discount comes from
 * the partner's offers. A card may redeem once per cooldown window at a partner, and a confirm with a
 * repeated key returns the sale that key created.
 */
@Injectable()
export class PartnerRedemptionsService {
  constructor(
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
    @InjectRepository(PartnerBranch)
    private readonly branchesRepository: Repository<PartnerBranch>,
    @InjectRepository(PartnerOffer)
    private readonly offersRepository: Repository<PartnerOffer>,
    private readonly partnersService: PartnersService,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly auditLogService: AuditLogService,
    private readonly saleAttributionService: SaleAttributionService,
    private readonly commissionAgreements: CommissionAgreementsService,
    private readonly commissionLedger: CommissionLedgerService,
    private readonly commissionOutbox: CommissionOutboxService,
  ) {}

  async quote(userId: string, dto: PartnerRedemptionDto): Promise<RedemptionQuoteView> {
    const now = new Date();
    const plan = await this.buildPlan(userId, dto, now);
    const cannotConfirmReason = this.cannotConfirmReason(plan);

    const bill = dto.billAmount;
    return {
      cardNumber: plan.card.cardNumber,
      cardholderName: plan.card.studentProfile?.user?.fullName ?? null,
      cardStatus: plan.card.status,
      expiresAt: plan.card.expiresAt ?? null,
      billAmount: bill,
      branchId: plan.branchId,
      offer: plan.offer ? toOfferSummary(plan.offer) : null,
      discountAmount: plan.discountAmount,
      netAmount: roundMoney(bill - plan.discountAmount),
      eligible: plan.eligibility.eligible,
      eligibilityReason: plan.eligibility.reason,
      offerBlockReason: plan.offerBlockReason,
      cooldownMinutesLeft: plan.cooldownMinutesLeft,
      canConfirm: cannotConfirmReason === null,
      cannotConfirmReason,
    };
  }

  /**
   * Records the redemption. The lock keeps two confirms at the same partner from both passing the
   * cooldown check. The idempotency key makes a retry return the first sale instead of a second one.
   */
  async confirm(userId: string, dto: ConfirmPartnerRedemptionDto): Promise<PartnerTransactionView> {
    const { partner } = await this.partnersService.getMembership(userId);

    const savedId = await this.dataSource
      .transaction(async (em) => {
        await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [partner.id]);

        if (dto.idempotencyKey) {
          const earlier = await em.getRepository(PartnerTransaction).findOne({
            where: { partnerId: partner.id, idempotencyKey: dto.idempotencyKey },
          });
          if (earlier) return earlier.id;
        }

        const now = new Date();
        const plan = await this.buildPlan(userId, dto, now);
        const reason = this.cannotConfirmReason(plan);
        if (reason !== null) {
          if (
            plan.cooldownMinutesLeft > 0 &&
            plan.eligibility.eligible &&
            plan.offerBlockReason === null
          ) {
            throw new ConflictException(cooldownMessage(plan.cooldownMinutesLeft));
          }
          throw new UnprocessableEntityException(reason);
        }

        const bill = dto.billAmount;
        // Commission is priced from the partner's current agreement on the full bill (Q1).
        const agreement = await this.commissionAgreements.ensureCurrentForPartner(
          em,
          plan.partner.id,
          plan.partner.commissionPercent,
        );
        const commissionAmount = commissionTotalOf(bill, {
          type: agreement.totalType,
          value: agreement.totalValue,
        });
        const offer = plan.offer;
        const saved = await em.getRepository(PartnerTransaction).save(
          em.getRepository(PartnerTransaction).create({
            invoiceNumber: generateInvoiceNumber(now),
            partnerId: plan.partner.id,
            smartCardId: plan.card.id,
            cardNumber: plan.card.cardNumber,
            customerUserId: plan.card.studentProfile.userId,
            recordedByUserId: userId,
            status: PartnerTransactionStatus.COMPLETED,
            branchId: plan.branchId,
            offerId: offer?.id ?? null,
            offerNameSnapshot: offer?.name ?? null,
            discountTypeSnapshot: offer?.discountType ?? null,
            idempotencyKey: dto.idempotencyKey ?? null,
            billAmount: bill,
            discountPercentSnapshot: discountPercentOf(offer, plan.discountAmount, bill),
            maxDiscountAmountSnapshot:
              offer?.discountType === PartnerOfferDiscountType.PERCENT
                ? offer.maxDiscountAmount
                : null,
            discountAmount: plan.discountAmount,
            netAmount: roundMoney(bill - plan.discountAmount),
            commissionPercentSnapshot:
              agreement.totalType === 'percent' ? agreement.totalValue : 0,
            commissionAmount,
            commissionAgreementId: agreement.id,
            commissionAgreementVersion: agreement.version,
            settlementId: null,
          }),
        );
        // Ledger lines go in the same transaction as the sale (commission design, section 7).
        await this.commissionLedger.recordPartnerSale(
          em,
          { id: saved.id, partnerId: plan.partner.id, billAmount: bill },
          agreement,
        );
        return saved.id;
      })
      .catch(async (error: unknown) => {
        // A retry that raced the first confirm hit the unique key: return the sale it created.
        if (dto.idempotencyKey && isUniqueViolation(error)) {
          const earlier = await this.transactionsRepository.findOne({
            where: { partnerId: partner.id, idempotencyKey: dto.idempotencyKey },
          });
          if (earlier) return earlier.id;
        }
        throw error;
      });

    const sale = await this.view(savedId);
    // Attribution never blocks a sale: failures are stored as pending and retried later.
    await this.saleAttributionService.attributeSale(
      'partner_transaction',
      savedId,
      sale.cardNumber,
    );
    // Sends the school and franchise commission events this sale queued (design 16.2). Best effort.
    await this.commissionOutbox.dispatchAfterCommit();
    return sale;
  }

  /** Partner admin: cancel one of the business's sales, with a reason. */
  async cancelByPartner(
    userId: string,
    transactionId: string,
    dto: CancelPartnerSaleDto,
  ): Promise<PartnerTransactionView> {
    const { partner, member } = await this.partnersService.getMembership(userId);
    if (member.memberRole !== PartnerMemberRole.ADMIN) {
      throw new ForbiddenException('Only a partner admin can cancel a sale');
    }
    return this.cancel(transactionId, dto.reason, userId, partner.id);
  }

  /** Store admin: cancel any partner's sale that has not been settled. */
  async cancelByAdmin(
    actorUserId: string,
    transactionId: string,
    dto: CancelPartnerSaleDto,
  ): Promise<PartnerTransactionView> {
    return this.cancel(transactionId, dto.reason, actorUserId, null);
  }

  /**
   * Cancels a completed sale that is not in a settlement. The update matches only a sale that is still
   * completed and unsettled, so a cancel cannot race a settlement that picks the same sale.
   */
  private async cancel(
    transactionId: string,
    reason: string,
    actorUserId: string,
    partnerId: string | null,
  ): Promise<PartnerTransactionView> {
    const scope = partnerId ? { partnerId } : {};
    // One transaction: the status change, the commission reversal and the audit entry commit together,
    // or none of them do. A failed reversal therefore cannot leave a cancelled sale with live commission.
    await this.dataSource.transaction(async (em) => {
      const repository = em.getRepository(PartnerTransaction);
      const result = await repository.update(
        {
          id: transactionId,
          ...scope,
          status: PartnerTransactionStatus.COMPLETED,
          settlementId: IsNull(),
        },
        {
          status: PartnerTransactionStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledByUserId: actorUserId,
          cancelReason: reason.trim(),
        },
      );

      if (!result.affected) {
        const current = await repository.findOne({ where: { id: transactionId, ...scope } });
        if (!current) throw new NotFoundException('Transaction not found');
        if (current.status === PartnerTransactionStatus.CANCELLED) {
          throw new ConflictException('This sale is already cancelled.');
        }
        throw new UnprocessableEntityException(
          'This sale is already in a settlement and cannot be cancelled. Contact the finance team.',
        );
      }

      // Open commission lines for this sale are reversed (commission design, section 7).
      await this.commissionLedger.reverseForPartnerSale(transactionId, em);
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'partner.sale_cancelled',
          entityName: 'PartnerTransaction',
          entityId: transactionId,
          newValue: { reason: reason.trim() },
        },
        em,
      );
    });

    // Reversal events are sent only after the commit. Best effort: a failure stays pending for retry.
    await this.commissionOutbox.dispatchAfterCommit();
    return this.view(transactionId);
  }

  // ---------------------------------------------------------------------------------------------

  private async buildPlan(
    userId: string,
    dto: PartnerRedemptionDto,
    now: Date,
  ): Promise<RedemptionPlan> {
    const { partner, member } = await this.partnersService.getMembership(userId);
    this.partnersService.assertApproved(partner);

    const branchId = await this.resolveBranch(partner.id, member.branchId, dto.branchId ?? null);
    const card = await this.findCard(dto.cardNumber, dto.qrToken);
    const eligibility = evaluateCardEligibility(card, now);

    const offers = await this.offersRepository.find({ where: { partnerId: partner.id } });
    const context = { billAmount: dto.billAmount, branchId, now };

    let offer: PartnerOffer | null = null;
    let discountAmount = 0;
    let blockReason: string | null = null;

    if (dto.offerId) {
      const chosen = offers.find((item) => item.id === dto.offerId);
      if (!chosen) throw new NotFoundException('This offer does not belong to your business');
      const reason = offerBlockReason(toCandidate(chosen), context);
      if (reason !== null) {
        blockReason = reason;
      } else {
        offer = chosen;
        discountAmount = discountFor(toCandidate(chosen), dto.billAmount);
      }
    } else {
      const best = selectBestOffer(offers.map(toCandidate), context);
      if (best) {
        offer = offers.find((item) => item.id === best.offer.id) ?? null;
        discountAmount = best.discountAmount;
      }
    }

    const last = await this.transactionsRepository.findOne({
      where: {
        partnerId: partner.id,
        cardNumber: card.cardNumber,
        status: PartnerTransactionStatus.COMPLETED,
      },
      order: { createdAt: 'DESC' },
    });

    return {
      partner,
      card,
      branchId,
      offer,
      discountAmount,
      offerBlockReason: blockReason,
      eligibility,
      cooldownMinutesLeft: cooldownMinutesLeft(
        last?.createdAt ?? null,
        now,
        this.cooldownMinutes(),
      ),
    };
  }

  /** The reason a sale cannot be confirmed, or null when it can. Eligibility is checked first. */
  private cannotConfirmReason(plan: RedemptionPlan): string | null {
    if (!plan.eligibility.eligible) return plan.eligibility.reason ?? 'This card cannot be used.';
    if (plan.offerBlockReason !== null) return plan.offerBlockReason;
    if (plan.cooldownMinutesLeft > 0) return cooldownMessage(plan.cooldownMinutesLeft);
    return null;
  }

  /**
   * A member assigned to a branch sells only there. Anyone else picks a branch when the business has
   * active branches. A business with no branches sells at the business level (no branch).
   */
  private async resolveBranch(
    partnerId: string,
    memberBranchId: string | null,
    requestedBranchId: string | null,
  ): Promise<string | null> {
    if (memberBranchId) {
      if (requestedBranchId && requestedBranchId !== memberBranchId) {
        throw new ForbiddenException('You can only record sales at your assigned branch.');
      }
      await this.assertActiveBranch(partnerId, memberBranchId);
      return memberBranchId;
    }
    if (requestedBranchId) {
      await this.assertActiveBranch(partnerId, requestedBranchId);
      return requestedBranchId;
    }
    const activeBranches = await this.branchesRepository.count({
      where: { partnerId, isActive: true },
    });
    if (activeBranches > 0) {
      throw new BadRequestException('Choose the branch where this sale happens.');
    }
    return null;
  }

  private async assertActiveBranch(partnerId: string, branchId: string): Promise<void> {
    const branch = await this.branchesRepository.findOne({ where: { id: branchId, partnerId } });
    if (!branch) throw new BadRequestException('This branch does not belong to your business.');
    if (!branch.isActive) throw new BadRequestException('This branch is inactive.');
  }

  /** Finds exactly one card by number or QR token, with the cardholder's name loaded. */
  private async findCard(cardNumber?: string, qrToken?: string): Promise<SmartCard> {
    const number = cardNumber?.trim() ?? '';
    const token = qrToken?.trim() ?? '';
    if (number.length > 0 === token.length > 0) {
      throw new BadRequestException('Provide exactly one of cardNumber or qrToken');
    }
    const card = await this.cardsRepository.findOne({
      where: number ? { cardNumber: number } : { qrToken: token },
      relations: { studentProfile: { user: true } },
    });
    if (!card) throw new NotFoundException('No smart card matches this card number or QR code');
    return card;
  }

  private cooldownMinutes(): number {
    const configured = Number(
      this.configService.get<string>('PARTNER_REDEMPTION_COOLDOWN_MINUTES'),
    );
    return Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_COOLDOWN_MINUTES;
  }

  private async view(id: string): Promise<PartnerTransactionView> {
    const tx = await this.transactionsRepository
      .createQueryBuilder('tx')
      .leftJoin('tx.customer', 'customer')
      .addSelect(['customer.id', 'customer.fullName'])
      .where('tx.id = :id', { id })
      .getOne();
    if (!tx) throw new NotFoundException('Transaction not found');
    return toPartnerTransactionView(tx);
  }
}

const toCandidate = (offer: PartnerOffer): OfferCandidate => ({
  id: offer.id,
  name: offer.name,
  branchId: offer.branchId,
  discountType: offer.discountType === PartnerOfferDiscountType.PERCENT ? 'percent' : 'fixed',
  value: offer.value,
  maxDiscountAmount: offer.maxDiscountAmount,
  minBillAmount: offer.minBillAmount,
  validFrom: offer.validFrom,
  validTo: offer.validTo,
  priority: offer.priority,
  status: offer.status === PartnerOfferStatus.ACTIVE ? 'active' : 'paused',
});

const toOfferSummary = (offer: PartnerOffer): RedemptionOfferSummary => ({
  id: offer.id,
  name: offer.name,
  discountType: offer.discountType,
  value: offer.value,
  maxDiscountAmount: offer.maxDiscountAmount,
  minBillAmount: offer.minBillAmount,
});

/** The percent a sale was discounted by, kept for the record. Fixed offers store the equivalent percent. */
const discountPercentOf = (offer: PartnerOffer | null, discount: number, bill: number): number => {
  if (!offer) return 0;
  if (offer.discountType === PartnerOfferDiscountType.PERCENT) return offer.value;
  return bill > 0 ? roundMoney((discount / bill) * 100) : 0;
};


const cooldownMessage = (minutes: number): string =>
  `This card was already used at this partner recently. You can record another sale in ${minutes} minute${minutes === 1 ? '' : 's'}.`;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
