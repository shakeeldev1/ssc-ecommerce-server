import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { canonicalPayoutNoticeString, hmacHex } from '../utils/commission-event-signature';
import { CardSystemNoticeService } from './card-system-notice.service';

const SECRET = 'a-shared-secret-of-sufficient-length';
const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const LINE_ID = '22222222-2222-4222-8222-222222222222';
const NOW = Math.floor(Date.now() / 1000);

const notice = {
  eventId: EVENT_ID,
  beneficiaryType: 'school' as const,
  beneficiaryId: 'sch-1',
  lineIds: [LINE_ID],
  amount: 40,
  paidAt: '2026-11-30T10:00:00.000Z',
};

const signedHeaders = (timestamp = String(NOW), body = notice) => ({
  eventId: EVENT_ID,
  timestamp,
  signature: hmacHex(SECRET, canonicalPayoutNoticeString(timestamp, body)),
});

/** A DataSource stub. `inserted` decides whether the notice is new (true) or a replay (false). */
const buildService = (inserted: boolean, secret = SECRET) => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('processed_commission_payout_notices')) {
      return inserted ? [{ event_id: EVENT_ID }] : [];
    }
    if (sql.includes('UPDATE commission_ledger_lines')) {
      // A driver returns [rows, rowCount] for UPDATE ... RETURNING (confirmed by the end-to-end run).
      return [[{ id: LINE_ID }], 1];
    }
    return [];
  });
  const dataSource = {
    transaction: async (cb: (em: { query: typeof query }) => unknown) => cb({ query }),
  };
  const config = { get: () => ({ secret }) };
  const service = new CardSystemNoticeService(dataSource as never, config as never);
  return { service, query };
};

describe('CardSystemNoticeService', () => {
  it('applies a correctly signed notice and marks the accrued lines paid', async () => {
    const { service, query } = buildService(true);
    const result = await service.receive(signedHeaders(), notice);
    expect(result).toEqual({ status: 'stored', markedPaid: 1 });
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status = 'paid'"))).toBe(true);
  });

  it('treats a repeated notice as a duplicate and changes nothing', async () => {
    const { service, query } = buildService(false);
    const result = await service.receive(signedHeaders(), notice);
    expect(result).toEqual({ status: 'duplicate', markedPaid: 0 });
    expect(query.mock.calls.some(([sql]) => String(sql).includes('UPDATE commission_ledger_lines'))).toBe(false);
  });

  it('rejects a bad signature', async () => {
    const { service } = buildService(true);
    const headers = { ...signedHeaders(), signature: 'f'.repeat(64) };
    await expect(service.receive(headers, notice)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a stale timestamp even when the signature is right', async () => {
    const { service } = buildService(true);
    const old = String(NOW - 3600);
    await expect(service.receive(signedHeaders(old), notice)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a header event id that does not match the body', async () => {
    const { service } = buildService(true);
    const headers = { ...signedHeaders(), eventId: '33333333-3333-4333-8333-333333333333' };
    await expect(service.receive(headers, notice)).rejects.toThrow(BadRequestException);
  });

  it('refuses to run when the secret is not configured', async () => {
    const { service } = buildService(true, '');
    await expect(service.receive(signedHeaders(), notice)).rejects.toThrow();
  });
});
