import { roundMoney } from '@/common/money/round-money';

export interface AllocationLine {
  id: string;
  lineTotal: number;
}

/**
 * Splits an order's paid total across its lines in proportion to each line total.
 * Every line but the last is rounded to money scale; the last line takes the remainder so the
 * shares always add up to the order total exactly (docs/money-safety-plan.md section 2).
 */
export function allocatePaidShares(lines: AllocationLine[], orderTotal: number): Map<string, number> {
  const shares = new Map<string, number>();
  if (lines.length === 0) return shares;

  const sumLines = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  let allocated = 0;
  lines.forEach((line, index) => {
    if (index === lines.length - 1) {
      shares.set(line.id, roundMoney(orderTotal - allocated));
      return;
    }
    const share = sumLines > 0 ? roundMoney((orderTotal * line.lineTotal) / sumLines) : 0;
    allocated = roundMoney(allocated + share);
    shares.set(line.id, share);
  });
  return shares;
}
