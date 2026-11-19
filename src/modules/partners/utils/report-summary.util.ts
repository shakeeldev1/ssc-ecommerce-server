/**
 * Totals for partner reports. Money is summed in whole hundredths so the totals never drift, and every
 * group is returned in a stable order (largest bill first).
 */

export interface ReportSaleRow {
  branchId: string | null;
  branchName: string | null;
  offerName: string | null;
  billAmount: number;
  discountAmount: number;
  commissionAmount: number;
}

export interface GroupTotal {
  key: string;
  label: string;
  transactionCount: number;
  billTotal: number;
  discountTotal: number;
  netTotal: number;
  commissionTotal: number;
}

const toHundredths = (value: number): number => Math.round(value * 100);
const fromHundredths = (value: number): number => Math.round(value) / 100;

const newGroup = (key: string, label: string): GroupTotal => ({
  key,
  label,
  transactionCount: 0,
  billTotal: 0,
  discountTotal: 0,
  netTotal: 0,
  commissionTotal: 0,
});

/** Groups sales by a key and totals each group. */
export const groupSales = (
  rows: readonly ReportSaleRow[],
  keyOf: (row: ReportSaleRow) => { key: string; label: string },
): GroupTotal[] => {
  const groups = new Map<
    string,
    { group: GroupTotal; bill: number; discount: number; commission: number }
  >();
  for (const row of rows) {
    const { key, label } = keyOf(row);
    let entry = groups.get(key);
    if (!entry) {
      entry = { group: newGroup(key, label), bill: 0, discount: 0, commission: 0 };
      groups.set(key, entry);
    }
    entry.group.transactionCount += 1;
    entry.bill += toHundredths(row.billAmount);
    entry.discount += toHundredths(row.discountAmount);
    entry.commission += toHundredths(row.commissionAmount);
  }
  return Array.from(groups.values())
    .map(({ group, bill, discount, commission }) => ({
      ...group,
      billTotal: fromHundredths(bill),
      discountTotal: fromHundredths(discount),
      netTotal: fromHundredths(bill - discount),
      commissionTotal: fromHundredths(commission),
    }))
    .sort((a, b) => b.billTotal - a.billTotal || a.label.localeCompare(b.label));
};

export const totalOf = (rows: readonly ReportSaleRow[]): GroupTotal =>
  groupSales(rows, () => ({ key: 'all', label: 'All sales' }))[0] ?? newGroup('all', 'All sales');

export const byBranch = (rows: readonly ReportSaleRow[]): GroupTotal[] =>
  groupSales(rows, (row) => ({
    key: row.branchId ?? 'none',
    label: row.branchName ?? 'Business level (no branch)',
  }));

export const byOffer = (rows: readonly ReportSaleRow[]): GroupTotal[] =>
  groupSales(rows, (row) => ({
    key: row.offerName ?? 'none',
    label: row.offerName ?? 'No offer applied',
  }));
