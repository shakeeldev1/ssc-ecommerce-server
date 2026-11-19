import { describe, expect, it } from 'vitest';
import { byBranch, byOffer, totalOf, type ReportSaleRow } from './report-summary.util';

const sale = (overrides: Partial<ReportSaleRow>): ReportSaleRow => ({
  branchId: 'b1',
  branchName: 'Gulberg',
  offerName: 'Standard discount',
  billAmount: 1000,
  discountAmount: 100,
  commissionAmount: 50,
  ...overrides,
});

describe('report summary', () => {
  it('totals bill, discount and net without float drift', () => {
    const rows = [
      sale({ billAmount: 0.1, discountAmount: 0.01 }),
      sale({ billAmount: 0.2, discountAmount: 0.02 }),
    ];
    const total = totalOf(rows);
    expect(total.transactionCount).toBe(2);
    expect(total.billTotal).toBe(0.3);
    expect(total.discountTotal).toBe(0.03);
    expect(total.netTotal).toBe(0.27);
  });

  it('groups by branch, and shows sales with no branch at business level', () => {
    const rows = [
      sale({ branchId: 'b1', branchName: 'Gulberg', billAmount: 500 }),
      sale({ branchId: 'b2', branchName: 'DHA', billAmount: 900 }),
      sale({ branchId: null, branchName: null, billAmount: 200 }),
    ];
    const groups = byBranch(rows);
    expect(groups.map((g) => g.label)).toEqual(['DHA', 'Gulberg', 'Business level (no branch)']);
    expect(groups[1]?.transactionCount).toBe(1);
  });

  it('groups by offer and labels sales with no offer', () => {
    const rows = [
      sale({ offerName: null, discountAmount: 0 }),
      sale({ offerName: 'Lunch deal', discountAmount: 80 }),
    ];
    const groups = byOffer(rows);
    expect(groups.find((g) => g.key === 'none')?.label).toBe('No offer applied');
    expect(groups.find((g) => g.key === 'Lunch deal')?.discountTotal).toBe(80);
  });

  it('returns an empty result for no sales', () => {
    expect(totalOf([]).transactionCount).toBe(0);
    expect(byBranch([])).toEqual([]);
  });
});
