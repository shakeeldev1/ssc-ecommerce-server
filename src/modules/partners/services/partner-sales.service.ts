import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import {
  CardProfileOutcome,
  STUDENT_SYNC_PROVIDER,
  type StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { LookupCardQueryDto } from '@/modules/partners/dto/lookup-card-query.dto';
import { ListPartnerTransactionsQueryDto } from '@/modules/partners/dto/list-partner-transactions-query.dto';
import { RecordPartnerSaleDto } from '@/modules/partners/dto/record-partner-sale.dto';
import {
  CardLookupView,
  CustomerPartnerTransactionView,
  PartnerOverviewView,
  PartnerTransactionView,
} from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerLedgerService } from '@/modules/partners/services/partner-ledger.service';
import { PartnerRedemptionsService } from '@/modules/partners/services/partner-redemptions.service';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { evaluateCardEligibility } from '@/modules/partners/utils/card-eligibility.util';
import { generateInvoiceNumber } from '@/modules/partners/utils/invoice-number.util';
import {
  pktDateOf,
  pktDayRange,
  pktInclusiveRange,
  pktMonthRange,
} from '@/modules/partners/utils/pkt-date.util';
import { computeSaleAmounts, sumMoney } from '@/modules/partners/utils/sale-calculation.util';
import {
  toCustomerTransactionView,
  toPartnerTransactionView,
} from '@/modules/partners/utils/partner-views.util';

/** What a partner is told when the card system knows the card but it cannot be used. */
const CARD_UNAVAILABLE_MESSAGE: Record<string, string> = {
  CARD_NOT_ACTIVATED:
    'This card has not been activated yet. The cardholder must activate it before it can be used at a partner.',
  CARD_SUSPENDED: 'This card is suspended and cannot be used at a partner.',
  CARD_UNAVAILABLE: 'This card is not active and cannot be used at a partner.',
};

@Injectable()
export class PartnerSalesService {
  constructor(
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
    private readonly partnersService: PartnersService,
    private readonly ledgerService: PartnerLedgerService,
    private readonly redemptions: PartnerRedemptionsService,
    @Inject(STUDENT_SYNC_PROVIDER)
    private readonly studentSync: StudentSyncProvider,
  ) {}

  private readonly logger = new Logger(PartnerSalesService.name);

  /** Card details for a partner's counter: name, card number, status, expiry and eligibility. */
  async lookupCard(userId: string, query: LookupCardQueryDto): Promise<CardLookupView> {
    const { partner } = await this.partnersService.getMembership(userId);
    this.partnersService.assertApproved(partner);

    const now = new Date();
    const cardNumber = query.cardNumber?.replace(/[\s-]/g, '') ?? '';
    // The card system is the source of truth for status and holder details. Our own copy is
    // used only when the card system cannot answer, so a card works without being activated here.
    if (cardNumber.length > 0 && !query.qrToken) {
      const fromCardSystem = await this.lookupInCardSystem(cardNumber, now);
      if (fromCardSystem) return fromCardSystem;
    }

    const card = await this.findCard(cardNumber || undefined, query.qrToken);
    const eligibility = evaluateCardEligibility(card, now);

    return {
      cardNumber: card.cardNumber,
      cardholderName: card.studentProfile?.user?.fullName ?? null,
      cardStatus: card.status,
      expiresAt: card.expiresAt,
      eligible: eligibility.eligible,
      reason: eligibility.reason,
    };
  }

  /**
   * Null when the card system does not know this card, or cannot be reached right now.
   * Throws with the reason when the card system knows the card but it cannot be used.
   */
  private async lookupInCardSystem(cardNumber: string, now: Date): Promise<CardLookupView | null> {
    let outcome: CardProfileOutcome;
    try {
      outcome = await this.studentSync.fetchProfileOutcome(cardNumber);
    } catch (error) {
      this.logger.warn(
        `Card system lookup failed, using local copy: ${error instanceof Error ? error.message : error}`,
      );
      return null;
    }
    if (outcome.kind === 'not_found') return null;
    if (outcome.kind === 'unavailable') {
      throw new UnprocessableEntityException(
        CARD_UNAVAILABLE_MESSAGE[outcome.code] ?? outcome.message,
      );
    }
    const profile = outcome.profile;

    const status = profile.issuerExpired ? SmartCardStatus.EXPIRED : SmartCardStatus.ACTIVE;
    const expiresAt = profile.expiresAt ? new Date(profile.expiresAt) : null;
    const eligibility = expiresAt
      ? evaluateCardEligibility({ status, expiresAt }, now)
      : { eligible: false, reason: 'This card has no expiry date on record' };

    return {
      cardNumber: profile.cardNumber,
      cardholderName: profile.fullName || null,
      cardStatus: status,
      expiresAt,
      eligible: eligibility.eligible,
      reason: eligibility.reason,
    };
  }

  /**
   * Records a sale in one step. Kept for existing clients: it now uses the same rules as the staff
   * redemption flow (best offer for the bill, cooldown per card, branch rules).
   */
  async recordSale(userId: string, dto: RecordPartnerSaleDto): Promise<PartnerTransactionView> {
    return this.redemptions.confirm(userId, {
      cardNumber: dto.cardNumber,
      qrToken: dto.qrToken,
      billAmount: dto.billAmount,
    });
  }

  async listForPartner(
    userId: string,
    query: ListPartnerTransactionsQueryDto,
  ): Promise<PaginatedResult<PartnerTransactionView>> {
    const { partner, member } = await this.partnersService.getMembership(userId);
    return this.listForPartnerId(partner.id, query, member.branchId);
  }

  /** Used by the partner's own list and by the admin view of one partner. */
  async listForPartnerId(
    partnerId: string,
    query: ListPartnerTransactionsQueryDto,
    branchId: string | null = null,
  ): Promise<PaginatedResult<PartnerTransactionView>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.baseQuery().where('tx.partnerId = :partnerId', { partnerId });
    if (branchId) builder.andWhere('tx.branchId = :branchId', { branchId });
    this.applyDateRange(builder, query);

    const [items, total] = await builder
      .orderBy('tx.createdAt', 'DESC')
      .addOrderBy('tx.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items: items.map(toPartnerTransactionView), total, page, limit };
  }

  async getForPartner(userId: string, id: string): Promise<PartnerTransactionView> {
    const { partner, member } = await this.partnersService.getMembership(userId);
    const tx = await this.baseQuery()
      .where('tx.id = :id', { id })
      .andWhere('tx.partnerId = :partnerId', { partnerId: partner.id })
      .getOne();
    if (!tx || (member.branchId !== null && tx.branchId !== member.branchId)) {
      throw new NotFoundException('Transaction not found');
    }
    return toPartnerTransactionView(tx);
  }

  /** A cardholder's own purchases at partners. Shows net paid, not commission. */
  async listForCustomer(
    customerUserId: string,
    query: ListPartnerTransactionsQueryDto,
  ): Promise<PaginatedResult<CustomerPartnerTransactionView>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.transactionsRepository
      .createQueryBuilder('tx')
      .innerJoin('tx.partner', 'partner')
      .addSelect(['partner.id', 'partner.businessName'])
      .where('tx.customerUserId = :customerUserId', { customerUserId })
      .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED });
    this.applyDateRange(builder, query);

    const [items, total] = await builder
      .orderBy('tx.createdAt', 'DESC')
      .addOrderBy('tx.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items: items.map((tx) => toCustomerTransactionView(tx, tx.partner.businessName)),
      total,
      page,
      limit,
    };
  }

  async overview(userId: string): Promise<PartnerOverviewView> {
    const { partner, member } = await this.partnersService.getMembership(userId);
    const now = new Date();
    const today = pktDayRange(pktDateOf(now));
    const month = pktMonthRange(now);

    const [todayTotals, monthTotals, unsettledCommission, open] = await Promise.all([
      this.ledgerService.windowTotals(partner.id, today.from, today.to, member.branchId),
      this.ledgerService.windowTotals(partner.id, month.from, month.to, member.branchId),
      this.ledgerService.unsettledCommission(partner.id),
      this.ledgerService.openSettlements(partner.id),
    ]);

    return {
      partner: { id: partner.id, businessName: partner.businessName, status: partner.status },
      today: todayTotals,
      month: monthTotals,
      unsettledCommission,
      awaitingSettlementAmount: open.amount,
      commissionOwed: sumMoney([unsettledCommission, open.amount]),
      nextDueSettlement: open.nextDue
        ? {
            id: open.nextDue.id,
            amount: open.nextDue.amount,
            dueDate: open.nextDue.dueDate,
            status: open.nextDue.status,
          }
        : null,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------------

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
    if (!card) {
      throw new NotFoundException('No smart card matches this card number or QR code');
    }
    return card;
  }

  private baseQuery(): SelectQueryBuilder<PartnerTransaction> {
    return this.transactionsRepository
      .createQueryBuilder('tx')
      .leftJoin('tx.customer', 'customer')
      .addSelect(['customer.id', 'customer.fullName']);
  }

  private async loadPartnerView(id: string): Promise<PartnerTransaction> {
    const tx = await this.baseQuery().where('tx.id = :id', { id }).getOne();
    if (!tx) {
      throw new NotFoundException('Transaction not found');
    }
    return tx;
  }

  private applyDateRange<T extends PartnerTransaction>(
    builder: SelectQueryBuilder<T>,
    query: ListPartnerTransactionsQueryDto,
  ): void {
    const range = pktInclusiveRange(query.from, query.to);
    if (range.from) builder.andWhere('tx.createdAt >= :from', { from: range.from });
    if (range.to) builder.andWhere('tx.createdAt < :to', { to: range.to });
  }
}
