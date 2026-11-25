import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { Configuration } from '@/config/configuration';
import type { CardSystemPayoutNoticeDto } from '../dto/card-system-payout-notice.dto';
import {
  canonicalPayoutNoticeString,
  hmacHex,
  isFreshTimestamp,
  isValidSignature,
} from '../utils/commission-event-signature';

export interface PayoutNoticeHeaders {
  eventId?: string;
  timestamp?: string;
  signature?: string;
}

export interface PayoutNoticeResult {
  status: 'stored' | 'duplicate';
  /** Ledger lines that were accrued and are now marked paid. */
  markedPaid: number;
}

/**
 * Receives "paid" notices from the card system (design 16.3). A notice is verified (fresh timestamp,
 * exact signature, same event id in header and body), applied once, and then marks the matching
 * accrued school or franchise lines as paid.
 */
@Injectable()
export class CardSystemNoticeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  async receive(headers: PayoutNoticeHeaders, notice: CardSystemPayoutNoticeDto): Promise<PayoutNoticeResult> {
    const secret = this.config.get('commissionEvents', { infer: true }).secret;
    if (!secret) {
      throw new ServiceUnavailableException('Commission events are not configured on this server');
    }
    if (!headers.eventId || headers.eventId !== notice.eventId) {
      throw new BadRequestException('X-Commission-Event-Id must match the notice eventId');
    }
    if (!isFreshTimestamp(headers.timestamp)) {
      throw new UnauthorizedException('Notice timestamp is missing, invalid or too old');
    }
    const expected = hmacHex(secret, canonicalPayoutNoticeString(headers.timestamp as string, notice));
    if (!isValidSignature(expected, headers.signature)) {
      throw new UnauthorizedException('Invalid notice signature');
    }

    return this.dataSource.transaction(async (em) => {
      const inserted: unknown[] = await em.query(
        `INSERT INTO processed_commission_payout_notices (event_id) VALUES ($1)
         ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
        [notice.eventId],
      );
      if (inserted.length === 0) {
        return { status: 'duplicate', markedPaid: 0 };
      }
      // TypeORM returns [rows, rowCount] for UPDATE, so the rows are the first element.
      const [updated]: [{ id: string }[], number] = await em.query(
        `UPDATE commission_ledger_lines SET status = 'paid'
          WHERE id = ANY($1) AND status = 'accrued'
            AND beneficiary_type = $2 AND beneficiary_id = $3
         RETURNING id`,
        [notice.lineIds, notice.beneficiaryType, notice.beneficiaryId],
      );
      return { status: 'stored', markedPaid: updated.length };
    });
  }
}
