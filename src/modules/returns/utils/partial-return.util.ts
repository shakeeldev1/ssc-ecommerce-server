import { roundMoney } from '@/common/money/round-money';

/**
 * Partial-quantity return maths (docs/money-safety-plan.md sections 2 and 4).
 * Every amount of a line (refund, commission reversal, vendor payable reversal) is split by units.
 * The return that completes the line takes whatever is left, so all returns of a line add up to
 * its total exactly, with no paisa lost or created.
 */

/** Share of `total` for `units` out of `lineUnits`, rounded to 2 decimals (half-up). */
export const shareForUnits = (total: number, units: number, lineUnits: number): number => {
  if (!Number.isInteger(lineUnits) || lineUnits <= 0) {
    throw new RangeError('lineUnits must be a positive integer');
  }
  if (!Number.isInteger(units) || units <= 0 || units > lineUnits) {
    throw new RangeError('units must be an integer from 1 to lineUnits');
  }
  return roundMoney((total * units) / lineUnits);
};

/**
 * Amount to release for one approved return of `units`, given the amount already released for the
 * line (`alreadyReleased`) and the units already returned before this one (`returnedUnitsBefore`).
 * The final return of the line releases the remainder exactly.
 */
export const amountForReturn = (params: {
  total: number;
  alreadyReleased: number;
  units: number;
  lineUnits: number;
  returnedUnitsBefore: number;
}): number => {
  const { total, alreadyReleased, units, lineUnits, returnedUnitsBefore } = params;
  const remaining = roundMoney(total - alreadyReleased);
  if (returnedUnitsBefore + units === lineUnits) {
    return remaining;
  }
  return Math.min(shareForUnits(total, units, lineUnits), remaining);
};

/** Units of a line that can still be requested for return. */
export const returnableUnits = (lineUnits: number, returnedOrPendingUnits: number): number =>
  Math.max(0, lineUnits - returnedOrPendingUnits);

/** True when every line has had all of its units approved for return. */
export const isFullyReturned = (
  lines: { quantity: number; returnedUnits: number }[],
): boolean => lines.length > 0 && lines.every((line) => line.returnedUnits >= line.quantity);
