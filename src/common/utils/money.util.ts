/** Rounds a currency amount to 2 decimal places, nudging half-cent values up (1.005 becomes 1.01). */
export const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;
