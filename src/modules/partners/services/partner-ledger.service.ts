import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { PeriodTotalsView } from '@/modules/partners/interfaces/partner-views.interface';

/** Settlements that still owe money: requested, or proof uploaded and awaiting confirmation. */
export const OPEN_SETTLEMENT_STATUSES: readonly PartnerSettlementStatus[] = [
  PartnerSettlementStatus.REQUESTED,
  PartnerSettlementStatus.PROOF_SUBMITTED,
];

interface TotalsRow {
  transactionCount: string;
  billTotal: string;
  discountTotal: string;
  commissionTotal: string;
}

const toMoney = (value: string | null | undefined): number =>
  Math.round(parseFloat(value ?? '0') * 100) / 100;

/** Commission ledger and settlement balances for a partner. Read-only; writes live in the settlement service. */
@Injectable()
export class PartnerLedgerService {
  constructor(
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
    @InjectRepository(PartnerSettlement)
    private readonly settlementsRepository: Repository<PartnerSettlement>,
  ) {}

  /** Commission on completed sales that no settlement has picked up yet. */
  async unsettledCommission(partnerId: string): Promise<number> {
    const row = await this.transactionsRepository
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.commission_amount), 0)', 'total')
      .where('tx.partner_id = :partnerId', { partnerId })
      .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED })
      .andWhere('tx.settlement_id IS NULL')
      .getRawOne<{ total: string }>();
    return toMoney(row?.total);
  }

  /**
   * Sales totals for completed transactions created in [from, to). A branch-assigned member passes the
   * branch, so the totals cover only that branch.
   */
  async windowTotals(
    partnerId: string,
    from: Date,
    to: Date,
    branchId: string | null = null,
  ): Promise<PeriodTotalsView> {
    const builder = this.transactionsRepository
      .createQueryBuilder('tx')
      .select('COUNT(*)', 'transactionCount')
      .addSelect('COALESCE(SUM(tx.bill_amount), 0)', 'billTotal')
      .addSelect('COALESCE(SUM(tx.discount_amount), 0)', 'discountTotal')
      .addSelect('COALESCE(SUM(tx.commission_amount), 0)', 'commissionTotal')
      .where('tx.partner_id = :partnerId', { partnerId })
      .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED })
      .andWhere('tx.created_at >= :from', { from })
      .andWhere('tx.created_at < :to', { to });
    if (branchId) builder.andWhere('tx.branch_id = :branchId', { branchId });
    const row = await builder.getRawOne<TotalsRow>();
    return {
      transactionCount: parseInt(row?.transactionCount ?? '0', 10),
      billTotal: toMoney(row?.billTotal),
      discountTotal: toMoney(row?.discountTotal),
      commissionTotal: toMoney(row?.commissionTotal),
    };
  }

  /** Amount still owed through open settlements, and the open settlement due soonest. */
  async openSettlements(partnerId: string): Promise<{
    count: number;
    amount: number;
    nextDue: PartnerSettlement | null;
  }> {
    const row = await this.settlementsRepository
      .createQueryBuilder('s')
      .select('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(s.amount), 0)', 'amount')
      .where('s.partner_id = :partnerId', { partnerId })
      .andWhere('s.status IN (:...statuses)', { statuses: [...OPEN_SETTLEMENT_STATUSES] })
      .getRawOne<{ count: string; amount: string }>();

    const nextDue = await this.settlementsRepository.findOne({
      where: { partnerId, status: In([...OPEN_SETTLEMENT_STATUSES]) },
      order: { dueDate: 'ASC' },
    });

    return {
      count: parseInt(row?.count ?? '0', 10),
      amount: toMoney(row?.amount),
      nextDue,
    };
  }
}
