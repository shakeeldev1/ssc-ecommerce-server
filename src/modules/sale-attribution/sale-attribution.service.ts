import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommissionLedgerService } from '@/modules/commission-engine/services/commission-ledger.service';
import { CommissionOutboxService } from '@/modules/commission-engine/services/commission-outbox.service';
import {
  CardProfileOutcome,
  STUDENT_SYNC_PROVIDER,
  type StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import {
  AttributionStatus,
  SaleAttribution,
  SaleSourceType,
} from '@/modules/sale-attribution/entities/sale-attribution.entity';

/** A pending attribution is retried until it has been tried this many times. */
export const MAX_ATTEMPTS = 1000;
const RETRY_BATCH_SIZE = 200;

interface RetryRow {
  id: string;
  source_type: SaleSourceType;
  source_id: string;
  card_number: string | null;
}

/**
 * Records who the buyer is for each sale, using the card system's profile at the time of sale.
 * A sale is never blocked by attribution: every failure is stored as 'pending' and retried.
 */
@Injectable()
export class SaleAttributionService {
  private readonly logger = new Logger(SaleAttributionService.name);

  constructor(
    @InjectRepository(SaleAttribution)
    private readonly repository: Repository<SaleAttribution>,
    @Inject(STUDENT_SYNC_PROVIDER)
    private readonly studentSync: StudentSyncProvider,
    private readonly commissionLedger: CommissionLedgerService,
    private readonly commissionOutbox: CommissionOutboxService,
  ) {}

  /**
   * Attributes one sale. Idempotent: a sale that already has a final result ('resolved' or
   * 'unresolved') is returned as it is and the card system is not called again.
   * Never throws; returns null only if the row could not be stored at all.
   */
  async attributeSale(
    sourceType: SaleSourceType,
    sourceId: string,
    cardNumber: string,
  ): Promise<SaleAttribution | null> {
    const number = cardNumber.replace(/[\s-]/g, '');
    try {
      const existing = await this.repository.findOne({ where: { sourceType, sourceId } });
      if (existing && existing.status !== 'pending') {
        return existing;
      }

      const outcome = await this.studentSync.fetchProfileOutcome(number);
      const row = existing ?? this.repository.create({ sourceType, sourceId });
      row.attempts = (existing?.attempts ?? 0) + 1;
      this.applyOutcome(row, outcome);
      const saved = await this.repository.save(row);
      if (saved.status === 'resolved' && sourceType === 'partner_transaction') {
        // The sale's commission was booked to the platform while attribution was pending;
        // move the school and franchise shares to their beneficiaries (commission design, Q13).
        await this.commissionLedger.rebuildForPartnerSale(sourceId);
      }
      if (saved.status === 'resolved' && sourceType === 'order') {
        // The order's vendor lines were booked to the platform while attribution was pending.
        await this.commissionLedger.rebuildForOrder(sourceId);
      }
      if (saved.status === 'resolved') {
        // The rebuild queued school and franchise events; send them after the commit (best effort).
        await this.commissionOutbox.dispatchAfterCommit();
      }
      return saved;
    } catch (error) {
      return this.recordPending(sourceType, sourceId, error);
    }
  }

  /**
   * Retries pending attributions that have not reached MAX_ATTEMPTS. A pending row needs the
   * card number of its sale, which is read from the partner transaction or the order.
   */
  async retryPendingAttributions(): Promise<{
    checked: number;
    resolved: number;
    stillPending: number;
  }> {
    const rows: RetryRow[] = await this.repository.query(
      `SELECT a.id, a.source_type, a.source_id,
              COALESCE(pt.card_number, o.smart_card_number) AS card_number
         FROM sale_attributions a
         LEFT JOIN partner_transactions pt
                ON a.source_type = 'partner_transaction' AND pt.id = a.source_id
         LEFT JOIN orders o
                ON a.source_type = 'order' AND o.id = a.source_id
        WHERE a.status = 'pending' AND a.attempts < $1
        ORDER BY a.updated_at ASC
        LIMIT $2`,
      [MAX_ATTEMPTS, RETRY_BATCH_SIZE],
    );

    let resolved = 0;
    let stillPending = 0;
    for (const row of rows) {
      if (!row.card_number) {
        stillPending += 1;
        continue;
      }
      const result = await this.attributeSale(row.source_type, row.source_id, row.card_number);
      if (result && result.status !== 'pending') {
        resolved += 1;
      } else {
        stillPending += 1;
      }
    }
    return { checked: rows.length, resolved, stillPending };
  }

  private applyOutcome(row: SaleAttribution, outcome: CardProfileOutcome): void {
    row.lastError = null;
    if (outcome.kind === 'profile') {
      const profile = outcome.profile;
      row.status = 'resolved' as AttributionStatus;
      row.holderId = profile.holderId ?? null;
      row.holderType = String(profile.holderType);
      row.schoolId = profile.institutionId ?? null;
      row.schoolName = profile.institutionName ?? null;
      row.franchiseId = profile.franchiseId ?? null;
      row.profileResolvedAt = new Date();
      return;
    }

    row.status = 'unresolved';
    row.holderId = null;
    row.holderType = null;
    row.schoolId = null;
    row.schoolName = null;
    row.franchiseId = null;
    row.profileResolvedAt = null;
    row.lastError = outcome.kind === 'unavailable' ? outcome.code.slice(0, 500) : null;
  }

  private async recordPending(
    sourceType: SaleSourceType,
    sourceId: string,
    error: unknown,
  ): Promise<SaleAttribution | null> {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Attribution pending for ${sourceType} ${sourceId}: ${message}`);
    try {
      const existing = await this.repository.findOne({ where: { sourceType, sourceId } });
      if (existing && existing.status !== 'pending') {
        return existing;
      }
      const row = existing ?? this.repository.create({ sourceType, sourceId });
      row.status = 'pending';
      row.attempts = (existing?.attempts ?? 0) + 1;
      row.lastError = message.slice(0, 500);
      return await this.repository.save(row);
    } catch (saveError) {
      this.logger.error(
        `Could not store pending attribution for ${sourceType} ${sourceId}: ${String(saveError)}`,
      );
      return null;
    }
  }
}
