import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { roundMoney } from '@/common/money/round-money';
import { amountForReturn } from '@/modules/returns/utils/partial-return.util';
import { CommissionAgreement } from '../entities/commission-agreement.entity';
import { CommissionLedgerLine } from '../entities/commission-ledger-line.entity';
import type { CommissionLedgerStatus, LineBeneficiaryType } from '../enums/commission.enums';
import {
  calculateCommission,
  type CommissionAllocation,
  type CommissionLine,
  type CommissionSplit,
  type ResolvedBeneficiaries,
} from '../utils/calculate-commission';
import {
  VENDOR_LINE_CHANNELS,
  VENDOR_LINE_SOURCE,
  VENDOR_LINE_TABLE,
  type VendorLineChannel,
} from '../enums/line-channel';
import type { CommissionEventType } from '../utils/commission-event-signature';

export const PARTNER_SALE_SOURCE = 'partner_transaction';
export const ORDER_ITEM_SOURCE = VENDOR_LINE_SOURCE.retail;
export const WHOLESALE_ITEM_SOURCE = VENDOR_LINE_SOURCE.wholesale;
/** The attribution source used for orders (sale_attributions.source_type). */
const ORDER_ATTRIBUTION_SOURCE = 'order';

export interface PartnerSaleForLedger {
  id: string;
  partnerId: string;
  billAmount: number;
}

export interface OrderItemForLedger {
  id: string;
  orderId: string;
  vendorId: string;
  listedAmount: number;
}

export interface LedgerRebuildResult {
  rebuilt: boolean;
  reason: string;
}

interface LedgerLineForOutbox {
  id: string;
  source_type: string;
  source_id: string;
  subject_id: string | null;
  beneficiary_type: LineBeneficiaryType;
  beneficiary_id: string;
  base_amount: string;
  amount: string;
  created_at: Date;
}

const NO_BENEFICIARIES: ResolvedBeneficiaries = { schoolId: null, franchiseId: null };

/** Lines a sale may still be re-priced or reversed from: nothing paid out yet. */
const REVISABLE: CommissionLedgerStatus[] = ['accrued', 'reversed'];

const beneficiaryKey = (type: LineBeneficiaryType, id: string | null): string => `${type}:${id ?? ''}`;

/**
 * Append-only commission ledger (commission design, sections 5.2 and 7).
 * Every sale writes its lines in the same transaction. A later change never edits an amount:
 * it reverses the open lines and writes new ones. Every school and franchise line is also queued in
 * the commission outbox (design 16.2), in the same transaction, so the card system is always told.
 */
@Injectable()
export class CommissionLedgerService {
  private readonly logger = new Logger(CommissionLedgerService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Writes the lines of a partner sale. Call it inside the sale's own transaction, after the
   * partner transaction has been saved (its id is the source). The school and franchise shares
   * go to the platform unless a resolved attribution exists for the sale.
   */
  async recordPartnerSale(
    em: EntityManager,
    sale: PartnerSaleForLedger,
    agreement: CommissionAgreement,
  ): Promise<CommissionAllocation> {
    const resolved = await this.resolvedFor(em, PARTNER_SALE_SOURCE, sale.id);
    const allocation = this.allocate(sale.billAmount, agreement, resolved);
    if (allocation.capped) {
      this.logger.warn(`Commission shares capped for partner sale ${sale.id} (cap rule)`);
    }

    const rows = allocation.lines.map((line) =>
      this.lineRow({
        sourceType: PARTNER_SALE_SOURCE,
        sourceId: sale.id,
        subjectType: 'partner',
        subjectId: sale.partnerId,
        baseAmount: sale.billAmount,
        agreement,
        line,
        idempotencyKey: `${PARTNER_SALE_SOURCE}:${sale.id}:${line.beneficiaryType}`,
      }),
    );
    await this.insertLines(em, rows);
    return allocation;
  }

  /**
   * Writes the lines of one vendor order line (design 16.1: the base is the listed price).
   * Call it inside the order's transaction, after the order item has been saved.
   */
  async recordOrderItem(
    em: EntityManager,
    item: OrderItemForLedger,
    agreement: CommissionAgreement,
  ): Promise<CommissionAllocation> {
    const resolved = await this.resolvedFor(em, ORDER_ATTRIBUTION_SOURCE, item.orderId);
    return this.writeItemLines(em, 'retail', item, agreement, resolved);
  }

  /**
   * Writes the lines of one wholesale order line (M5: the same commission as retail). Wholesale buyers
   * are businesses, so no school or franchise is attributed and the whole commission goes to the platform.
   */
  async recordWholesaleOrderItem(
    em: EntityManager,
    item: OrderItemForLedger,
    agreement: CommissionAgreement,
  ): Promise<CommissionAllocation> {
    return this.writeItemLines(em, 'wholesale', item, agreement, NO_BENEFICIARIES);
  }

  private async writeItemLines(
    em: EntityManager,
    channel: VendorLineChannel,
    item: OrderItemForLedger,
    agreement: CommissionAgreement,
    resolved: ResolvedBeneficiaries,
  ): Promise<CommissionAllocation> {
    const sourceType = VENDOR_LINE_SOURCE[channel];
    const allocation = this.allocate(item.listedAmount, agreement, resolved);
    if (allocation.capped) {
      this.logger.warn(`Commission shares capped for ${sourceType} ${item.id} (cap rule)`);
    }

    const rows = allocation.lines.map((line) =>
      this.lineRow({
        sourceType,
        sourceId: item.id,
        subjectType: 'vendor',
        subjectId: item.vendorId,
        baseAmount: item.listedAmount,
        agreement,
        line,
        idempotencyKey: `${sourceType}:${item.id}:${line.beneficiaryType}`,
      }),
    );
    await this.insertLines(em, rows);
    return allocation;
  }

  /**
   * Re-prices a partner sale after its attribution changed (for example from pending to resolved).
   * Open lines are reversed and the new lines are written. Does nothing when the lines are already
   * paid out, or when the result would be the same. Never throws: attribution must not fail.
   */
  async rebuildForPartnerSale(sourceId: string): Promise<LedgerRebuildResult> {
    try {
      return await this.dataSource.transaction((em) => this.rebuildPartnerSale(em, sourceId));
    } catch (error) {
      this.logger.error(`Ledger rebuild failed for partner sale ${sourceId}: ${String(error)}`);
      return { rebuilt: false, reason: 'error' };
    }
  }

  /**
   * Re-prices every vendor line of an order after the order's attribution changed. Lines already
   * paid out are left alone. Never throws: attribution must not fail.
   */
  async rebuildForOrder(orderId: string): Promise<number> {
    let rebuilt = 0;
    try {
      const items: { id: string }[] = await this.dataSource.query(
        `SELECT id FROM order_items
          WHERE order_id = $1 AND vendor_id IS NOT NULL AND commission_agreement_id IS NOT NULL`,
        [orderId],
      );
      for (const item of items) {
        const result = await this.dataSource.transaction((em) =>
          this.rebuildOrderItem(em, item.id),
        );
        if (result.rebuilt) rebuilt += 1;
      }
    } catch (error) {
      this.logger.error(`Ledger rebuild failed for order ${orderId}: ${String(error)}`);
    }
    return rebuilt;
  }

  /**
   * Cancels a partner sale's commission: reverses its open lines. Lines that are already payable
   * or paid stay as they are; clawing them back is handled at payout time (Phase 5).
   */
  async reverseForPartnerSale(
    sourceId: string,
    manager?: EntityManager,
  ): Promise<LedgerRebuildResult> {
    const work = async (em: EntityManager): Promise<LedgerRebuildResult> => {
      await this.lockSource(em, PARTNER_SALE_SOURCE, sourceId);
      const lines = await em.getRepository(CommissionLedgerLine).find({
        where: { sourceType: PARTNER_SALE_SOURCE, sourceId },
      });
      if (lines.some((line) => !REVISABLE.includes(line.status))) {
        this.logger.warn(`Sale ${sourceId} has commission already payable or paid; reversal deferred`);
        return { rebuilt: false, reason: 'lines already payable or paid' };
      }
      const accrued = lines.filter((line) => line.status === 'accrued');
      await this.reverseLines(em, accrued);
      return { rebuilt: accrued.length > 0, reason: 'cancelled' };
    };
    // Inside the caller's transaction when one is given, so the sale and its reversal commit together.
    return manager ? work(manager) : this.dataSource.transaction(work);
  }

  /**
   * Reverses the commission of every vendor line of an order (cancellation or return).
   * Called inside the order's transaction. Lines already paid or requested get a negative line
   * only: the original stays as it was, and the reversal nets against the next payout.
   */
  async reverseForOrder(em: EntityManager, orderId: string): Promise<void> {
    // An order id lives in one table only, so this reverses retail or wholesale lines, whichever it is.
    for (const channel of VENDOR_LINE_CHANNELS) {
      const items: { id: string }[] = await em.query(
        `SELECT id FROM ${VENDOR_LINE_TABLE[channel]} WHERE order_id = $1 AND vendor_id IS NOT NULL`,
        [orderId],
      );
      for (const item of items) {
        await this.reverseOrderItem(em, item.id, channel);
      }
    }
  }

  /** Reverses one order line's commission once. A second call finds the reversal and does nothing. */
  async reverseOrderItem(
    em: EntityManager,
    itemId: string,
    channel: VendorLineChannel = 'retail',
  ): Promise<boolean> {
    const sourceType = VENDOR_LINE_SOURCE[channel];
    await this.lockSource(em, sourceType, itemId);

    const lines = await em.getRepository(CommissionLedgerLine).find({
      where: { sourceType, sourceId: itemId },
    });
    // A line is open when it is an original and no reversal points at it. A rebuild may have
    // reversed the platform line and written new school and franchise lines; those still get reversed.
    const reversedIds = new Set(
      lines.map((line) => line.reversalOfId).filter((id): id is string => id !== null),
    );
    const open = lines.filter(
      (line) =>
        line.reversalOfId === null && line.status !== 'reversed' && !reversedIds.has(line.id),
    );
    if (open.length === 0) return false;
    await this.reverseLines(em, open);
    return true;
  }

  /**
   * Reverses the share of one order line's commission for `units` returned units (partial returns).
   * Each original line is released by units: the reversal for the final unit takes the rounding
   * remainder, so all returns of a line add up to exactly the original amount. Idempotent per return item.
   */
  async reverseOrderItemUnits(
    em: EntityManager,
    params: {
      itemId: string;
      returnItemId: string;
      units: number;
      lineUnits: number;
      returnedUnitsBefore: number;
      channel?: VendorLineChannel;
    },
  ): Promise<void> {
    const { itemId, returnItemId, units, lineUnits, returnedUnitsBefore } = params;
    const sourceType = VENDOR_LINE_SOURCE[params.channel ?? 'retail'];
    await this.lockSource(em, sourceType, itemId);

    const lines = await em.getRepository(CommissionLedgerLine).find({
      where: { sourceType, sourceId: itemId },
    });
    const originals = lines.filter((line) => line.reversalOfId === null);
    for (const line of originals) {
      const releasedSoFar = -lines
        .filter((candidate) => candidate.reversalOfId === line.id)
        .reduce((sum, candidate) => sum + Number(candidate.amount), 0);
      const release = amountForReturn({
        total: Number(line.amount),
        alreadyReleased: roundMoney(releasedSoFar),
        units,
        lineUnits,
        returnedUnitsBefore,
      });
      if (release === 0) continue;

      const repository = em.getRepository(CommissionLedgerLine);
      if (roundMoney(releasedSoFar + release) >= roundMoney(Number(line.amount))) {
        await repository.update({ id: line.id }, { status: 'reversed' });
      }
      await this.insertLines(
        em,
        [
          repository.create({
            sourceType: line.sourceType,
            sourceId: line.sourceId,
            subjectType: line.subjectType,
            subjectId: line.subjectId,
            beneficiaryType: line.beneficiaryType,
            beneficiaryId: line.beneficiaryId,
            agreementId: line.agreementId,
            agreementVersion: line.agreementVersion,
            rateType: line.rateType,
            rateValue: line.rateValue,
            baseAmount: line.baseAmount,
            amount: roundMoney(-release),
            reversalOfId: line.id,
            status: 'reversed',
            idempotencyKey: `${line.idempotencyKey}:reversal:${returnItemId}`,
          }),
        ],
        'commission.reversed',
      );
    }
  }

  private async rebuildPartnerSale(em: EntityManager, sourceId: string): Promise<LedgerRebuildResult> {
    await this.lockSource(em, PARTNER_SALE_SOURCE, sourceId);

    const sale = (
      await em.query(
        'SELECT id, partner_id, bill_amount, status, commission_agreement_id FROM partner_transactions WHERE id = $1',
        [sourceId],
      )
    )[0] as
      | {
          id: string;
          partner_id: string;
          bill_amount: string;
          status: string;
          commission_agreement_id: string | null;
        }
      | undefined;
    if (!sale) return { rebuilt: false, reason: 'sale not found' };
    if (sale.status !== 'completed') return { rebuilt: false, reason: 'sale is not completed' };
    if (!sale.commission_agreement_id) return { rebuilt: false, reason: 'sale has no agreement' };

    const agreement = await em.getRepository(CommissionAgreement).findOne({
      where: { id: sale.commission_agreement_id },
      relations: { splits: true },
    });
    if (!agreement) return { rebuilt: false, reason: 'agreement not found' };

    const lines = await em.getRepository(CommissionLedgerLine).find({
      where: { sourceType: PARTNER_SALE_SOURCE, sourceId },
    });
    if (lines.some((line) => !REVISABLE.includes(line.status))) {
      return { rebuilt: false, reason: 'lines already payable or paid' };
    }

    const accrued = lines.filter((line) => line.status === 'accrued');
    const resolved = await this.resolvedFor(em, PARTNER_SALE_SOURCE, sourceId);
    const allocation = this.allocate(Number(sale.bill_amount), agreement, resolved);
    if (sameAllocation(accrued, allocation.lines)) {
      return { rebuilt: false, reason: 'no change' };
    }
    if (allocation.capped) {
      this.logger.warn(`Commission shares capped on re-attribution of partner sale ${sourceId}`);
    }

    await this.reverseLines(em, accrued);
    const rows = allocation.lines.map((line) =>
      this.lineRow({
        sourceType: PARTNER_SALE_SOURCE,
        sourceId,
        subjectType: 'partner',
        subjectId: sale.partner_id,
        baseAmount: Number(sale.bill_amount),
        agreement,
        line,
        idempotencyKey: `${PARTNER_SALE_SOURCE}:${sourceId}:${line.beneficiaryType}:${line.beneficiaryId ?? 'none'}:r${lines.length}`,
      }),
    );
    await this.insertLines(em, rows);
    return { rebuilt: true, reason: 're-attributed' };
  }

  /** Re-prices one order line after the order's attribution changed. Same rules as a partner sale. */
  private async rebuildOrderItem(em: EntityManager, itemId: string): Promise<LedgerRebuildResult> {
    await this.lockSource(em, ORDER_ITEM_SOURCE, itemId);

    const item = (
      await em.query(
        'SELECT id, order_id, vendor_id, listed_amount, commission_agreement_id FROM order_items WHERE id = $1',
        [itemId],
      )
    )[0] as
      | {
          id: string;
          order_id: string;
          vendor_id: string | null;
          listed_amount: string | null;
          commission_agreement_id: string | null;
        }
      | undefined;
    if (!item || !item.vendor_id || !item.commission_agreement_id || item.listed_amount === null) {
      return { rebuilt: false, reason: 'not a vendor line with an agreement' };
    }

    const lines = await em.getRepository(CommissionLedgerLine).find({
      where: { sourceType: ORDER_ITEM_SOURCE, sourceId: itemId },
    });
    if (lines.some((line) => !REVISABLE.includes(line.status))) {
      return { rebuilt: false, reason: 'lines already payable or paid' };
    }
    if (lines.some((line) => line.reversalOfId !== null)) {
      return { rebuilt: false, reason: 'line already reversed' };
    }

    const agreement = await em.getRepository(CommissionAgreement).findOne({
      where: { id: item.commission_agreement_id },
      relations: { splits: true },
    });
    if (!agreement) return { rebuilt: false, reason: 'agreement not found' };

    const accrued = lines.filter((line) => line.status === 'accrued');
    const resolved = await this.resolvedFor(em, ORDER_ATTRIBUTION_SOURCE, item.order_id);
    const allocation = this.allocate(Number(item.listed_amount), agreement, resolved);
    if (sameAllocation(accrued, allocation.lines)) {
      return { rebuilt: false, reason: 'no change' };
    }

    await this.reverseLines(em, accrued);
    const rows = allocation.lines.map((line) =>
      this.lineRow({
        sourceType: ORDER_ITEM_SOURCE,
        sourceId: itemId,
        subjectType: 'vendor',
        subjectId: item.vendor_id as string,
        baseAmount: Number(item.listed_amount),
        agreement,
        line,
        idempotencyKey: `${ORDER_ITEM_SOURCE}:${itemId}:${line.beneficiaryType}:${line.beneficiaryId ?? 'none'}:r${lines.length}`,
      }),
    );
    await this.insertLines(em, rows);
    return { rebuilt: true, reason: 're-attributed' };
  }

  /**
   * Reverses the given lines. An accrued line is marked reversed; every given line gets a negative
   * line. School and franchise reversals are queued for the card system (design 16.2).
   */
  private async reverseLines(em: EntityManager, lines: CommissionLedgerLine[]): Promise<void> {
    if (lines.length === 0) return;
    const repository = em.getRepository(CommissionLedgerLine);
    for (const line of lines) {
      if (line.status === 'accrued') {
        await repository.update({ id: line.id }, { status: 'reversed' });
      }
    }
    const reversals = lines.map((line) =>
      repository.create({
        sourceType: line.sourceType,
        sourceId: line.sourceId,
        subjectType: line.subjectType,
        subjectId: line.subjectId,
        beneficiaryType: line.beneficiaryType,
        beneficiaryId: line.beneficiaryId,
        agreementId: line.agreementId,
        agreementVersion: line.agreementVersion,
        rateType: line.rateType,
        rateValue: line.rateValue,
        baseAmount: line.baseAmount,
        amount: roundMoney(-line.amount),
        reversalOfId: line.id,
        status: 'reversed',
        idempotencyKey: `${line.idempotencyKey}:reversal`,
      }),
    );
    await this.insertLines(em, reversals, 'commission.reversed');
  }

  private allocate(
    base: number,
    agreement: CommissionAgreement,
    resolved: ResolvedBeneficiaries,
  ): CommissionAllocation {
    const splits: CommissionSplit[] = (agreement.splits ?? []).map((split) => ({
      beneficiaryType: split.beneficiaryType,
      valueType: split.valueType,
      value: split.value,
      beneficiaryId: split.beneficiaryId,
    }));
    return calculateCommission({
      base,
      total: { type: agreement.totalType, value: agreement.totalValue },
      splits,
      resolved,
    });
  }

  private lineRow(params: {
    sourceType: string;
    sourceId: string;
    subjectType: 'partner' | 'vendor';
    subjectId: string;
    baseAmount: number;
    agreement: CommissionAgreement;
    line: CommissionLine;
    idempotencyKey: string;
  }): Partial<CommissionLedgerLine> {
    const { sourceType, sourceId, subjectType, subjectId, baseAmount, agreement, line, idempotencyKey } =
      params;
    return {
      sourceType,
      sourceId,
      subjectType,
      subjectId,
      beneficiaryType: line.beneficiaryType,
      beneficiaryId: line.beneficiaryId,
      agreementId: agreement.id,
      agreementVersion: agreement.version,
      rateType: agreement.totalType,
      rateValue: agreement.totalValue,
      baseAmount,
      amount: line.amount,
      reversalOfId: null,
      status: 'accrued',
      idempotencyKey,
    };
  }

  /**
   * The buyer's school and franchise from a resolved attribution. Pending or missing means none.
   * `attributionSource` is the sale_attributions source: 'partner_transaction' or 'order'.
   */
  private async resolvedFor(
    em: EntityManager,
    attributionSource: string,
    sourceId: string,
  ): Promise<ResolvedBeneficiaries> {
    const rows: { school_id: string | null; franchise_id: string | null }[] = await em.query(
      `SELECT school_id, franchise_id FROM sale_attributions
        WHERE source_type = $1 AND source_id = $2 AND status = 'resolved'`,
      [attributionSource, sourceId],
    );
    const row = rows[0];
    if (!row) return NO_BENEFICIARIES;
    return { schoolId: row.school_id ?? null, franchiseId: row.franchise_id ?? null };
  }

  private async lockSource(em: EntityManager, sourceType: string, sourceId: string): Promise<void> {
    await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `commission-ledger:${sourceType}:${sourceId}`,
    ]);
  }

  /**
   * Inserts lines (ON CONFLICT DO NOTHING on the idempotency key, so writing the same line twice
   * keeps one), then queues an outbox event for each new school or franchise line.
   */
  private async insertLines(
    em: EntityManager,
    rows: Partial<CommissionLedgerLine>[],
    eventType: CommissionEventType = 'commission.accrued',
  ): Promise<void> {
    if (rows.length === 0) return;
    await em
      .createQueryBuilder()
      .insert()
      .into(CommissionLedgerLine)
      .values(rows)
      .orIgnore()
      .execute();
    await this.enqueueOutbox(
      em,
      rows.map((row) => row.idempotencyKey as string),
      eventType,
    );
  }

  /** One outbox row per school or franchise line. Platform lines are never sent. */
  private async enqueueOutbox(
    em: EntityManager,
    keys: string[],
    eventType: CommissionEventType,
  ): Promise<void> {
    if (keys.length === 0) return;
    const lines: LedgerLineForOutbox[] = await em.query(
      `SELECT id, source_type, source_id, subject_id, beneficiary_type, beneficiary_id,
              base_amount, amount, created_at
         FROM commission_ledger_lines
        WHERE idempotency_key = ANY($1) AND beneficiary_type <> 'platform' AND beneficiary_id IS NOT NULL`,
      [keys],
    );
    for (const line of lines) {
      const meta = await this.outboxMeta(em, line.source_type, line.source_id, line.subject_id);
      const eventId = randomUUID();
      const payload = {
        eventId,
        eventType,
        occurredAt: new Date(line.created_at).toISOString(),
        beneficiaryType: line.beneficiary_type,
        beneficiaryId: line.beneficiary_id,
        lineId: line.id,
        sourceType: line.source_type,
        sourceRef: line.source_id,
        buyerHolderId: meta.holderId,
        subjectName: meta.subjectName,
        baseAmount: Number(line.base_amount),
        amount: Number(line.amount),
      };
      await em.query(
        `INSERT INTO commission_outbox (event_id, line_id, event_type, payload)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (line_id, event_type) DO NOTHING`,
        [eventId, line.id, eventType, JSON.stringify(payload)],
      );
    }
  }

  /** The card-system holder id of the buyer (from the resolved attribution) and the vendor or partner name. */
  private async outboxMeta(
    em: EntityManager,
    sourceType: string,
    sourceId: string,
    subjectId: string | null,
  ): Promise<{ holderId: string | null; subjectName: string | null }> {
    let attributionSource: string;
    let attributionSourceId: string;
    let subjectTable: 'partners' | 'vendors';
    if (sourceType === PARTNER_SALE_SOURCE) {
      attributionSource = PARTNER_SALE_SOURCE;
      attributionSourceId = sourceId;
      subjectTable = 'partners';
    } else {
      const lineTable =
        sourceType === WHOLESALE_ITEM_SOURCE ? VENDOR_LINE_TABLE.wholesale : VENDOR_LINE_TABLE.retail;
      const orders: { order_id: string }[] = await em.query(
        `SELECT order_id FROM ${lineTable} WHERE id = $1`,
        [sourceId],
      );
      attributionSource = ORDER_ATTRIBUTION_SOURCE;
      attributionSourceId = orders[0]?.order_id ?? sourceId;
      subjectTable = 'vendors';
    }

    const holders: { holder_id: string | null }[] = await em.query(
      `SELECT holder_id FROM sale_attributions
        WHERE source_type = $1 AND source_id = $2 AND status = 'resolved'`,
      [attributionSource, attributionSourceId],
    );

    let subjectName: string | null = null;
    if (subjectId) {
      const names: { business_name: string }[] = await em.query(
        `SELECT business_name FROM ${subjectTable} WHERE id = $1`,
        [subjectId],
      );
      subjectName = names[0]?.business_name ?? null;
    }
    return { holderId: holders[0]?.holder_id ?? null, subjectName };
  }
}

/** True when the open lines already show exactly the allocation (no change needed). */
export function sameAllocation(open: CommissionLedgerLine[], lines: CommissionLine[]): boolean {
  const sums = (entries: { beneficiaryType: string; beneficiaryId: string | null; amount: number }[]) => {
    const map = new Map<string, number>();
    for (const entry of entries) {
      const key = beneficiaryKey(entry.beneficiaryType as LineBeneficiaryType, entry.beneficiaryId);
      map.set(key, roundMoney((map.get(key) ?? 0) + entry.amount));
    }
    return map;
  };
  const current = sums(open);
  const wanted = sums(lines);
  const keys = new Set([...current.keys(), ...wanted.keys()]);
  for (const key of keys) {
    if (Math.abs((current.get(key) ?? 0) - (wanted.get(key) ?? 0)) >= 0.005) return false;
  }
  return true;
}
