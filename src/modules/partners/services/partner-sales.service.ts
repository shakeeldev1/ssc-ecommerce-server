import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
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
  ) {}

  /** Card details for a partner's counter: name, card number, status, expiry and eligibility. */
  async lookupCard(userId: string, query: LookupCardQueryDto): Promise<CardLookupView> {
    const { partner } = await this.partnersService.getMembership(userId);
    this.partnersService.assertApproved(partner);

    const card = await this.findCard(query.cardNumber, query.qrToken);
    const eligibility = evaluateCardEligibility(card, new Date());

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
