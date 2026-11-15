/**
 * Strips spaces, dashes and parentheses from CNIC and phone input before the digit-only
 * validators run, so a correctly formatted number is not rejected for its punctuation.
 */
export function normalizeDigits({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.replace(/[\s\-()]/g, '') : value;
}
