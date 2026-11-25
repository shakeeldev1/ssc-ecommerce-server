import { describe, expect, it, vi } from 'vitest';
import { CommissionLedgerService } from './commission-ledger.service';

const ITEM_ID = 'item-1';
const ORIGINAL = {
  id: 'line-1',
  sourceType: 'order_item',
  sourceId: ITEM_ID,
  subjectType: 'vendor',
  subjectId: 'vendor-1',
  beneficiaryType: 'school',
  beneficiaryId: 'sch-1',
  agreementId: 'agreement-1',
  agreementVersion: 1,
  rateType: 'percent',
  rateValue: 10,
  baseAmount: 1500,
  amount: 30,
  reversalOfId: null,
  status: 'accrued',
  idempotencyKey: `order_item:${ITEM_ID}:school`,
};

const REVERSAL_OF_ORIGINAL = {
  ...ORIGINAL,
  id: 'line-1-rev',
  amount: -30,
  reversalOfId: 'line-1',
  status: 'reversed',
  idempotencyKey: `order_item:${ITEM_ID}:school:reversal`,
};

/** An entity manager stub that answers the queries reverseOrderItem and its outbox step make. */
const buildManager = (alreadyReversed: boolean) => {
  const outboxInserts: unknown[][] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('pg_advisory')) return [];
    if (sql.includes('reversal_of_id IS NOT NULL') && sql.includes('LIMIT 1')) {
      return alreadyReversed ? [{ '?column?': 1 }] : [];
    }
    if (sql.includes('idempotency_key = ANY')) {
      return [
        {
          id: 'reversal-1',
          source_type: 'order_item',
          source_id: ITEM_ID,
          subject_id: 'vendor-1',
          beneficiary_type: 'school',
          beneficiary_id: 'sch-1',
          base_amount: '1500',
          amount: '-30',
          created_at: new Date('2026-11-24T00:00:00Z'),
        },
      ];
    }
    if (sql.includes('FROM order_items WHERE id')) return [{ order_id: 'order-1' }];
    if (sql.includes('FROM sale_attributions')) return [{ holder_id: 'holder-1' }];
    if (sql.includes('business_name')) return [{ business_name: 'Acme Stationers' }];
    if (sql.startsWith('INSERT INTO commission_outbox')) outboxInserts.push(params);
    return [];
  });
  const repository = {
    find: vi.fn(async () =>
      alreadyReversed
        ? [{ ...ORIGINAL, status: 'reversed' }, { ...REVERSAL_OF_ORIGINAL }]
        : [{ ...ORIGINAL }],
    ),
    update: vi.fn(async () => undefined),
    create: vi.fn((row: unknown) => row),
  };
  const insertQuery = {
    insert: () => insertQuery,
    into: () => insertQuery,
    values: () => insertQuery,
    orIgnore: () => insertQuery,
    execute: async () => ({}),
  };
  const manager = {
    query,
    getRepository: vi.fn(() => repository),
    createQueryBuilder: vi.fn(() => insertQuery),
  };
  return { manager, query, outboxInserts, repository };
};

describe('CommissionLedgerService.reverseOrderItem', () => {
  it('reverses an open school line once and queues a commission.reversed event for the card system', async () => {
    const { manager, outboxInserts, repository } = buildManager(false);
    const service = new CommissionLedgerService({} as never);

    const reversed = await service.reverseOrderItem(manager as never, ITEM_ID);

    expect(reversed).toBe(true);
    expect(repository.update).toHaveBeenCalledWith({ id: ORIGINAL.id }, { status: 'reversed' });
    expect(outboxInserts).toHaveLength(1);
    expect(outboxInserts[0][2]).toBe('commission.reversed');
  });

  it('does nothing when the line was already reversed (no double reversal)', async () => {
    const { manager, outboxInserts, repository } = buildManager(true);
    const service = new CommissionLedgerService({} as never);

    const reversed = await service.reverseOrderItem(manager as never, ITEM_ID);

    expect(reversed).toBe(false);
    expect(repository.update).not.toHaveBeenCalled();
    expect(outboxInserts).toHaveLength(0);
  });

  it('after a rebuild moved commission to school and franchise, cancel reverses those lines and nets to zero', async () => {
    // State after attribution resolved: the placement booked the platform line, the rebuild
    // reversed it, and wrote school and franchise lines.
    const platformOriginal = {
      ...ORIGINAL,
      id: 'line-platform',
      beneficiaryType: 'platform',
      beneficiaryId: null,
      amount: 140,
      status: 'reversed',
      idempotencyKey: `order_item:${ITEM_ID}:platform`,
    };
    const platformReversal = {
      ...platformOriginal,
      id: 'line-platform-rev',
      amount: -140,
      reversalOfId: 'line-platform',
      status: 'reversed',
      idempotencyKey: `order_item:${ITEM_ID}:platform:reversal`,
    };
    const school = { ...ORIGINAL, id: 'line-school', amount: 40, status: 'accrued' };
    const franchise = {
      ...ORIGINAL,
      id: 'line-franchise',
      beneficiaryType: 'franchise',
      beneficiaryId: 'fr-1',
      amount: 20,
      status: 'accrued',
      idempotencyKey: `order_item:${ITEM_ID}:franchise`,
    };
    const lines = [platformOriginal, platformReversal, school, franchise];

    const created: { beneficiaryType: string; amount: number }[] = [];
    const outboxInserts: unknown[][] = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('pg_advisory')) return [];
      if (sql.includes('idempotency_key = ANY')) {
        // The reversal rows just written, read back so the outbox can be filled.
        return [
          {
            id: 'rev-school',
            source_type: 'order_item',
            source_id: ITEM_ID,
            subject_id: 'vendor-1',
            beneficiary_type: 'school',
            beneficiary_id: 'sch-1',
            base_amount: '1500',
            amount: '-40',
            created_at: new Date('2026-11-24T00:00:00Z'),
          },
          {
            id: 'rev-franchise',
            source_type: 'order_item',
            source_id: ITEM_ID,
            subject_id: 'vendor-1',
            beneficiary_type: 'franchise',
            beneficiary_id: 'fr-1',
            base_amount: '1500',
            amount: '-20',
            created_at: new Date('2026-11-24T00:00:00Z'),
          },
        ];
      }
      if (sql.includes('FROM order_items WHERE id')) return [{ order_id: 'order-1' }];
      if (sql.includes('FROM sale_attributions')) return [{ holder_id: 'holder-1' }];
      if (sql.includes('business_name')) return [{ business_name: 'Acme Stationers' }];
      if (sql.startsWith('INSERT INTO commission_outbox')) outboxInserts.push(params);
      return [];
    });
    const repository = {
      find: vi.fn(async () => lines.map((line) => ({ ...line }))),
      update: vi.fn(async () => undefined),
      create: vi.fn((row: { beneficiaryType: string; amount: number }) => {
        created.push({ beneficiaryType: row.beneficiaryType, amount: row.amount });
        return row;
      }),
    };
    const insertQuery = {
      insert: () => insertQuery,
      into: () => insertQuery,
      values: () => insertQuery,
      orIgnore: () => insertQuery,
      execute: async () => ({}),
    };
    const manager = {
      query,
      getRepository: vi.fn(() => repository),
      createQueryBuilder: vi.fn(() => insertQuery),
    };
    const service = new CommissionLedgerService({} as never);

    const reversed = await service.reverseOrderItem(manager as never, ITEM_ID);

    expect(reversed).toBe(true);
    // School and franchise originals are reversed; the already-reversed platform line is not touched.
    expect(repository.update).toHaveBeenCalledWith({ id: 'line-school' }, { status: 'reversed' });
    expect(repository.update).toHaveBeenCalledWith({ id: 'line-franchise' }, { status: 'reversed' });
    expect(repository.update).not.toHaveBeenCalledWith({ id: 'line-platform' }, expect.anything());
    // Each open line gets exactly one negative line of the same size.
    expect(created).toEqual([
      { beneficiaryType: 'school', amount: -40 },
      { beneficiaryType: 'franchise', amount: -20 },
    ]);
    // Only school and franchise reversals are queued for the card system.
    expect(outboxInserts).toHaveLength(2);
  });
});
