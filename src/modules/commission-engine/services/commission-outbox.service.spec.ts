import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalCommissionEventString, hmacHex } from '../utils/commission-event-signature';
import { buildCommissionEventRequest, CommissionOutboxService } from './commission-outbox.service';

const SECRET = 'a-shared-secret-of-sufficient-length';
const payload = {
  eventId: '11111111-1111-4111-8111-111111111111',
  eventType: 'commission.accrued' as const,
  occurredAt: '2026-11-24T00:00:00.000Z',
  beneficiaryType: 'franchise' as const,
  beneficiaryId: 'fr-9',
  lineId: '22222222-2222-4222-8222-222222222222',
  sourceType: 'order_item',
  sourceRef: 'item-1',
  buyerHolderId: 'holder-1',
  subjectName: 'Acme Stationers',
  baseAmount: 1500,
  amount: 45,
};

describe('buildCommissionEventRequest', () => {
  it('signs the exact canonical string and sends the payload as the body', () => {
    const request = buildCommissionEventRequest(SECRET, 'key-1', payload, '1700000000');
    const canonical = canonicalCommissionEventString('1700000000', payload);
    expect(request.headers['X-Commission-Event-Signature']).toBe(hmacHex(SECRET, canonical));
    expect(request.headers['X-Commission-Event-Id']).toBe(payload.eventId);
    expect(request.headers['X-Commission-Event-Timestamp']).toBe('1700000000');
    expect(request.headers['x-api-key']).toBe('key-1');
    expect(JSON.parse(request.body)).toEqual(payload);
  });
});

describe('CommissionOutboxService.dispatchPending', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const buildService = (configured: boolean, rows: unknown[] = []) => {
    const query = vi.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.startsWith('SELECT id, payload')) return rows;
      return [];
    });
    const config = {
      get: (key: string) => {
        if (key === 'externalStudentSystem') {
          return configured
            ? { baseUrl: 'https://card.example/api/v1', apiKey: 'key-1' }
            : { baseUrl: '', apiKey: '' };
        }
        return { secret: configured ? SECRET : '' };
      },
    };
    const service = new CommissionOutboxService({ query } as never, config as never);
    return { service, query };
  };

  it('skips everything when the card system is not configured', async () => {
    const { service } = buildService(false, [{ id: 'row-1', payload }]);
    expect(await service.dispatchPending()).toEqual({ sent: 0, failed: 0, skipped: true });
  });

  it('marks an accepted event as sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"status":"stored"}', { status: 200 })));
    const { service, query } = buildService(true, [{ id: 'row-1', payload }]);
    const result = await service.dispatchPending();
    expect(result).toEqual({ sent: 1, failed: 0, skipped: false });
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status = 'sent'"))).toBe(true);
  });

  it('keeps a rejected event pending with the error recorded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
    const { service, query } = buildService(true, [{ id: 'row-1', payload }]);
    const result = await service.dispatchPending();
    expect(result).toEqual({ sent: 0, failed: 1, skipped: false });
    const failure = query.mock.calls.find(([sql]) => String(sql).includes('last_error'));
    expect(failure?.[1]).toEqual(['row-1', 'HTTP 503']);
  });

  it('keeps an event pending when the network call throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('socket hang up');
    }));
    const { service } = buildService(true, [{ id: 'row-1', payload }]);
    expect(await service.dispatchPending()).toEqual({ sent: 0, failed: 1, skipped: false });
  });
});
