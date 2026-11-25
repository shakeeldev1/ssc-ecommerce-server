import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { CommissionAgreement } from '../entities/commission-agreement.entity';
import { CommissionLedgerLine } from '../entities/commission-ledger-line.entity';
import { CommissionLedgerService, sameAllocation } from './commission-ledger.service';

const SALE = 'sale-1';
const PARTNER = 'partner-1';

type Row = Record<string, unknown> & { id?: string };

const agreement = {
  id: 'agreement-1',
  version: 1,
  totalType: 'percent',
  totalValue: 3,
  splits: [
    { beneficiaryType: 'school', valueType: 'percent', value: 0.5, beneficiaryId: null },
    { beneficiaryType: 'franchise', valueType: 'percent', value: 0.5, beneficiaryId: null },
  ],
} as unknown as CommissionAgreement;

/**
 * In-memory stand-in for the parts of the entity manager the ledger uses: raw queries,
 * the line repository, and an insert that ignores duplicate idempotency keys.
 */
function fakeEntityManager(options: {
  sale?: Record<string, unknown> | null;
  resolved?: Record<string, unknown> | null;
  agreementRow?: CommissionAgreement | null;
  lines?: Row[];
}) {
  const lines: Row[] = [...(options.lines ?? [])];
  let seq = 0;

  const query = vi.fn(async (sql: string) => {
    if (sql.includes('pg_advisory')) return [];
    if (sql.includes('FROM partner_transactions')) return options.sale ? [options.sale] : [];
    if (sql.includes('FROM sale_attributions')) return options.resolved ? [options.resolved] : [];
    return [];
  });

  const lineRepo = {
    find: vi.fn(async ({ where }: { where: { sourceType: string; sourceId: string } }) =>
      lines.filter((l) => l.sourceType === where.sourceType && l.sourceId === where.sourceId),
    ),
    update: vi.fn(async ({ id }: { id: string }, patch: Row) => {
      const line = lines.find((l) => l.id === id);
      if (line) Object.assign(line, patch);
    }),
    create: vi.fn((row: Row) => ({ ...row })),
  };
  const agreementRepo = {
    findOne: vi.fn(async () => options.agreementRow ?? null),
  };
  const getRepository = vi.fn((entity: unknown) =>
    entity === CommissionLedgerLine ? lineRepo : agreementRepo,
  );

  const insertBuilder = () => {
    let rows: Row[] = [];
    const builder = {
      insert: () => builder,
      into: () => builder,
      values: (value: Row | Row[]) => {
        rows = Array.isArray(value) ? value : [value];
        return builder;
      },
      orIgnore: () => builder,
      execute: async () => {
        for (const row of rows) {
          if (lines.some((l) => l.idempotencyKey === row.idempotencyKey)) continue;
          lines.push({ id: `line-${++seq}`, ...row });
        }
        return {};
      },
    };
    return builder;
  };

  const em = {
    query,
    getRepository,
    createQueryBuilder: () => insertBuilder(),
  } as unknown as EntityManager;

  return { em, lines };
}

const service = (em: EntityManager) =>
  new CommissionLedgerService({ transaction: async (cb: (m: EntityManager) => unknown) => cb(em) } as never);

const sumBy = (rows: Row[], type: string) =>
  rows
    .filter((r) => r.beneficiaryType === type && r.status === 'accrued')
    .reduce((sum, r) => sum + Number(r.amount), 0);

const sale = {
  id: SALE,
  partner_id: PARTNER,
  bill_amount: '2000',
  status: 'completed',
  commission_agreement_id: 'agreement-1',
};

const originalPlatformLine: Row = {
  id: 'line-original',
  sourceType: 'partner_transaction',
  sourceId: SALE,
  subjectType: 'partner',
  subjectId: PARTNER,
  beneficiaryType: 'platform',
  beneficiaryId: null,
  agreementId: 'agreement-1',
  agreementVersion: 1,
  rateType: 'percent',
  rateValue: 3,
  baseAmount: 2000,
  amount: 60,
  reversalOfId: null,
  status: 'accrued',
  idempotencyKey: `partner_transaction:${SALE}:platform`,
};

describe('CommissionLedgerService.recordPartnerSale', () => {
  it('writes the sale lines once, even when the same sale is recorded twice', async () => {
    const { em, lines } = fakeEntityManager({});
    const ledger = service(em);
    const sale2 = { id: 'sale-2', partnerId: PARTNER, billAmount: 2000 };

    await ledger.recordPartnerSale(em, sale2, agreement);
    await ledger.recordPartnerSale(em, sale2, agreement);

    const written = lines.filter((l) => l.sourceId === 'sale-2');
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ beneficiaryType: 'platform', amount: 60, status: 'accrued' });
  });
});

describe('CommissionLedgerService.rebuildForPartnerSale', () => {
  it('reverses the platform line and writes the school and franchise shares once attribution resolves', async () => {
    const { em, lines } = fakeEntityManager({
      sale,
      resolved: { school_id: 'school-1', franchise_id: 'franchise-1' },
      agreementRow: agreement,
      lines: [{ ...originalPlatformLine }],
    });

    const result = await service(em).rebuildForPartnerSale(SALE);

    expect(result).toEqual({ rebuilt: true, reason: 're-attributed' });
    const original = lines.find((l) => l.id === 'line-original');
    expect(original?.status).toBe('reversed');
    const reversal = lines.find((l) => l.reversalOfId === 'line-original');
    expect(reversal).toMatchObject({ amount: -60, status: 'reversed' });
    expect(sumBy(lines, 'school')).toBe(10);
    expect(sumBy(lines, 'franchise')).toBe(10);
    expect(sumBy(lines, 'platform')).toBe(40);
  });

  it('does nothing when the rebuilt result is the same as the open lines', async () => {
    const { em, lines } = fakeEntityManager({
      sale,
      resolved: { school_id: 'school-1', franchise_id: 'franchise-1' },
      agreementRow: agreement,
      lines: [{ ...originalPlatformLine }],
    });
    const ledger = service(em);
    await ledger.rebuildForPartnerSale(SALE);
    const countAfterFirst = lines.length;

    const second = await ledger.rebuildForPartnerSale(SALE);

    expect(second).toEqual({ rebuilt: false, reason: 'no change' });
    expect(lines.length).toBe(countAfterFirst);
  });

  it('leaves lines alone once they are payable or paid', async () => {
    const payable = { ...originalPlatformLine, status: 'payable' };
    const { em, lines } = fakeEntityManager({
      sale,
      resolved: { school_id: 'school-1', franchise_id: 'franchise-1' },
      agreementRow: agreement,
      lines: [payable],
    });

    const result = await service(em).rebuildForPartnerSale(SALE);

    expect(result).toEqual({ rebuilt: false, reason: 'lines already payable or paid' });
    expect(lines).toHaveLength(1);
    expect(lines[0].status).toBe('payable');
  });

  it('skips sales that are not completed', async () => {
    const { em } = fakeEntityManager({
      sale: { ...sale, status: 'cancelled' },
      agreementRow: agreement,
    });

    const result = await service(em).rebuildForPartnerSale(SALE);

    expect(result).toEqual({ rebuilt: false, reason: 'sale is not completed' });
  });

  it('never throws: a failure is reported as a skipped rebuild', async () => {
    const failing = {
      transaction: async () => {
        throw new Error('database down');
      },
    };
    const result = await new CommissionLedgerService(failing as never).rebuildForPartnerSale(SALE);

    expect(result).toEqual({ rebuilt: false, reason: 'error' });
  });
});

describe('CommissionLedgerService.reverseForPartnerSale', () => {
  it('reverses the open lines of a cancelled sale without writing new ones', async () => {
    const { em, lines } = fakeEntityManager({ lines: [{ ...originalPlatformLine }] });

    const result = await service(em).reverseForPartnerSale(SALE);

    expect(result).toEqual({ rebuilt: true, reason: 'cancelled' });
    expect(lines.find((l) => l.id === 'line-original')?.status).toBe('reversed');
    expect(lines.filter((l) => l.status === 'accrued')).toHaveLength(0);
    expect(lines.find((l) => l.reversalOfId === 'line-original')).toMatchObject({ amount: -60 });
  });
});

describe('sameAllocation', () => {
  it('matches when the amounts per beneficiary are equal', () => {
    const open = [{ beneficiaryType: 'platform', beneficiaryId: null, amount: 40 }] as never;
    const lines = [{ beneficiaryType: 'platform', beneficiaryId: null, amount: 40 }] as never;
    expect(sameAllocation(open, lines)).toBe(true);
  });

  it('does not match when a beneficiary has a different amount', () => {
    const open = [{ beneficiaryType: 'platform', beneficiaryId: null, amount: 60 }] as never;
    const lines = [
      { beneficiaryType: 'school', beneficiaryId: 's', amount: 10 },
      { beneficiaryType: 'platform', beneficiaryId: null, amount: 50 },
    ] as never;
    expect(sameAllocation(open, lines)).toBe(false);
  });
});
