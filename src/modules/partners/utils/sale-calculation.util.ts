/**
 * Money math for partner sales. Amounts are converted to integer hundredths (BigInt), so no
 * floating-point drift creeps in and every rounding step is a half-up rounding to 2 decimals.
 */

export interface SaleCalculationInput {
  billAmount: number;
  /** Percent, 0 to 100, at most two decimals. */
  discountPercent: number;
  /** Absolute cap on the discount in currency units. Null means no cap. */
  maxDiscountAmount: number | null;
  /** Percent of the gross bill owed to the platform, 0 to 100, at most two decimals. */
  commissionPercent: number;
}

export interface SaleAmounts {
  discountAmount: number;
  netAmount: number;
  commissionAmount: number;
}

const PERCENT_SCALE = 10_000n; // percent (2 dp) times amount (2 dp) = 4 dp, so divide by 10^4

const toHundredths = (value: number): bigint => BigInt(Math.round(value * 100));

const fromHundredths = (value: bigint): number => Number(value) / 100;

/** Integer division rounding half up. Inputs are never negative here. */
const divideRoundHalfUp = (numerator: bigint, denominator: bigint): bigint =>
  (numerator + denominator / 2n) / denominator;

/** amountHundredths * percentHundredths / 10^4, rounded half up, still in hundredths. */
const percentOf = (amountHundredths: bigint, percentHundredths: bigint): bigint =>
  divideRoundHalfUp(amountHundredths * percentHundredths, PERCENT_SCALE);

/**
 * discount = bill * discount% (capped at max discount when set)
 * net      = bill - discount
 * commission = bill * commission%  (the base is the gross bill, before the discount)
 */
export const computeSaleAmounts = (input: SaleCalculationInput): SaleAmounts => {
  const bill = toHundredths(input.billAmount);

  let discount = percentOf(bill, toHundredths(input.discountPercent));
  if (input.maxDiscountAmount !== null) {
    const cap = toHundredths(input.maxDiscountAmount);
    if (discount > cap) {
      discount = cap;
    }
  }

  const commission = percentOf(bill, toHundredths(input.commissionPercent));

  return {
    discountAmount: fromHundredths(discount),
    netAmount: fromHundredths(bill - discount),
    commissionAmount: fromHundredths(commission),
  };
};

/** Exact sum of currency values (2 dp), without float drift. */
export const sumMoney = (values: readonly number[]): number =>
  fromHundredths(values.reduce((total, value) => total + toHundredths(value), 0n));
