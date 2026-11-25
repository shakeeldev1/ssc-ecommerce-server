import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { Configuration } from '@/config/configuration';
import {
  canonicalCommissionEventString,
  hmacHex,
  type OutboundCommissionEvent,
} from '../utils/commission-event-signature';

/** Path on the card system, relative to its base URL (which already ends in /api/v1). */
export const COMMISSION_EVENTS_PATH = '/integrations/ecommerce/commission-events';

export interface CommissionEventRequest {
  headers: Record<string, string>;
  body: string;
}

export interface DispatchResult {
  sent: number;
  failed: number;
  /** True when the card system is not configured (base URL, API key or secret missing). */
  skipped: boolean;
}

/**
 * Builds the signed request for one outbox payload (design 16.2). Pure, so the exact headers and
 * the signed string can be tested without a network.
 */
export function buildCommissionEventRequest(
  secret: string,
  apiKey: string,
  payload: OutboundCommissionEvent & Record<string, unknown>,
  timestamp: string,
): CommissionEventRequest {
  const signature = hmacHex(secret, canonicalCommissionEventString(timestamp, payload));
  return {
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'X-Commission-Event-Id': payload.eventId,
      'X-Commission-Event-Timestamp': timestamp,
      'X-Commission-Event-Signature': signature,
    },
    body: JSON.stringify(payload),
  };
}

/**
 * Sends commission events to the card system after the transaction that wrote them has committed.
 * A failed send stays pending and is retried by retryPending(). Nothing here ever fails a sale.
 */
@Injectable()
export class CommissionOutboxService {
  private readonly logger = new Logger(CommissionOutboxService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  /**
   * Inline dispatch after a commit: a small batch with a short timeout, so a slow card system
   * cannot hold up the user's request. Never throws. Rows left pending are sent by the retry route.
   */
  async dispatchAfterCommit(): Promise<void> {
    try {
      await this.dispatchPending(10, 3_000);
    } catch (error) {
      this.logger.warn(`Inline commission dispatch failed: ${String(error)}`);
    }
  }

  /**
   * Sends up to `limit` pending events, oldest first, waiting at most `timeoutMs` per request.
   * Never throws. The full retry route uses the defaults.
   */
  async dispatchPending(limit = 100, timeoutMs = 10_000): Promise<DispatchResult> {
    const card = this.config.get('externalStudentSystem', { infer: true });
    const secret = this.config.get('commissionEvents', { infer: true }).secret;
    if (!card.baseUrl || !card.apiKey || !secret) {
      return { sent: 0, failed: 0, skipped: true };
    }

    let sent = 0;
    let failed = 0;
    try {
      const rows: { id: string; payload: OutboundCommissionEvent & Record<string, unknown> }[] =
        await this.dataSource.query(
          `SELECT id, payload FROM commission_outbox
            WHERE status = 'pending' ORDER BY created_at LIMIT $1`,
          [limit],
        );
      for (const row of rows) {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const request = buildCommissionEventRequest(secret, card.apiKey, row.payload, timestamp);
        try {
          const response = await fetch(`${card.baseUrl}${COMMISSION_EVENTS_PATH}`, {
            method: 'POST',
            headers: request.headers,
            body: request.body,
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (response.ok) {
            await this.dataSource.query(
              `UPDATE commission_outbox
                  SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL
                WHERE id = $1`,
              [row.id],
            );
            sent += 1;
          } else {
            await this.markFailed(row.id, `HTTP ${response.status}`);
            failed += 1;
          }
        } catch (error) {
          await this.markFailed(row.id, error instanceof Error ? error.message : String(error));
          failed += 1;
        }
      }
    } catch (error) {
      this.logger.error(`Commission outbox dispatch failed: ${String(error)}`);
    }
    return { sent, failed, skipped: false };
  }

  /** Retries everything still pending (admin route). */
  retryPending(): Promise<DispatchResult> {
    return this.dispatchPending(500);
  }

  private async markFailed(id: string, message: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE commission_outbox
          SET attempts = attempts + 1, last_error = $2
        WHERE id = $1`,
      [id, message.slice(0, 500)],
    );
  }
}
