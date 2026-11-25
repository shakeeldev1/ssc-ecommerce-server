/**
 * The one money rounding rule for commission calculations: half-up (away from zero) to a
 * fixed number of decimals. Matches studentSmartCard's roundMoney so both systems round alike.
 *
 * Amounts are stored as numeric(12,2) (rupees to two decimals). Use decimals = 2 unless a
 * field is documented otherwise.
 */
export function roundMoney(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`roundMoney expects a finite number, got ${value}`);
  }
  const factor = 10 ** decimals;
  // toPrecision(15) removes binary noise such as 1.005 * 100 = 100.49999999999999.
  const scaled = Number((Math.abs(value) * factor).toPrecision(15));
  const rounded = Math.round(scaled) / factor;
  return value < 0 ? -rounded : rounded;
}
