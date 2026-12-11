import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { CommissionAgreement } from '../entities/commission-agreement.entity';
import { CommissionLedgerService } from './commission-ledger.service';

const VENDOR = 'vendor-1';
const ORDER = 'wholesale-order-1';
const ITEM = 'wholesale-item-1';

type Row = Record<string, unknown> & { id?: string };

const agreement = {
  id: 'agreement-1',
  version: 1,
  totalType: 'percent',
  totalValue: 3,
  splits: [{ beneficiaryType: 'school', valueType: 'percent', value: 0.5, beneficiaryId: null }],
} as unknown as CommissionAgreement;

/** Minimal entity manager: records inserted ledger rows and ignores repeated idempotency keys. */
function fakeEntityManager() {
  const lines: Row[] = [];
  let seq = 0;

  const query = vi.fn(async () => []);
  const lineRepo = {
    find: vi.fn(async () => []),
    update: vi.fn(async () => undefined),
    create: vi.fn((row: Row) => ({ ...row })),
  };
  const getRepository = vi.fn(() => lineRepo);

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

describe('CommissionLedgerService.recordWholesaleOrderItem (M5)', () => {
  it('writes wholesale lines against the vendor and the wholesale item, not the retail order item', async () => {
    const { em, lines } = fakeEntityManager();
    const ledger = new CommissionLedgerService({
      transaction: async (cb: (m: EntityManager) => unknown) => cb(em),
    } as never);

    const allocation = await ledger.recordWholesaleOrderItem(
      em,
      { id: ITEM, orderId: ORDER, vendorId: VENDOR, listedAmount: 1000 },
      agreement,
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.sourceType).toBe('wholesale_order_item');
      expect(line.sourceId).toBe(ITEM);
      expect(line.subjectType).toBe('vendor');
      expect(line.subjectId).toBe(VENDOR);
      expect(line.idempotencyKey).toMatch(new RegExp(`^wholesale_order_item:${ITEM}:`));
    }
    const written = lines.reduce((sum, line) => sum + Number(line.amount), 0);
    const returned = allocation.lines.reduce((sum, line) => sum + line.amount, 0);
    expect(Math.round(written * 100)).toBe(Math.round(returned * 100));
  });

  it('writes the lines once when the same wholesale item is recorded twice', async () => {
    const { em, lines } = fakeEntityManager();
    const ledger = new CommissionLedgerService({
      transaction: async (cb: (m: EntityManager) => unknown) => cb(em),
    } as never);
    const item = { id: ITEM, orderId: ORDER, vendorId: VENDOR, listedAmount: 1000 };

    await ledger.recordWholesaleOrderItem(em, item, agreement);
    const afterFirst = lines.length;
    await ledger.recordWholesaleOrderItem(em, item, agreement);

    expect(afterFirst).toBeGreaterThan(0);
    expect(lines.length).toBe(afterFirst);
  });
});
