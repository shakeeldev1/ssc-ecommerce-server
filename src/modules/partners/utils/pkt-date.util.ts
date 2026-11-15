import { BadRequestException } from '@nestjs/common';

/**
 * Pakistan Standard Time (UTC+5, no daylight saving). Day and month boundaries for partner
 * reports, date filters and settlement periods are read in PKT, not in server-local or UTC time.
 */

export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar date (YYYY-MM-DD) in PKT that a given instant falls on. */
export const pktDateOf = (instant: Date): string =>
  new Date(instant.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);

/**
 * Parses a YYYY-MM-DD string as a PKT calendar date. Returns null for malformed input and for
 * dates that do not exist (such as 2026-02-30).
 */
export const parsePktDate = (value: string): Date | null => {
  if (!DATE_ONLY_PATTERN.test(value)) return null;
  const start = new Date(`${value}T00:00:00.000+05:00`);
  if (Number.isNaN(start.getTime()) || pktDateOf(start) !== value) return null;
  return start;
};

/** Start (inclusive) and end (exclusive) of a PKT calendar day. */
export const pktDayRange = (dateString: string): { from: Date; to: Date } => {
  const from = new Date(`${dateString}T00:00:00.000+05:00`);
  return { from, to: new Date(from.getTime() + DAY_MS) };
};

/** Start (inclusive) and end (exclusive) of the PKT calendar month containing `instant`. */
export const pktMonthRange = (instant: Date): { from: Date; to: Date } => {
  const [year, month] = pktDateOf(instant).split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return {
    from: new Date(`${year}-${pad(month)}-01T00:00:00.000+05:00`),
    to: new Date(`${nextYear}-${pad(nextMonth)}-01T00:00:00.000+05:00`),
  };
};

/**
 * Inclusive PKT date range for report filters: from the first moment of `from` to the end of `to`.
 * Throws a 400 when a supplied date is not a real calendar date.
 */
export const pktInclusiveRange = (
  from: string | undefined,
  to: string | undefined,
): { from: Date | null; to: Date | null } => {
  const fromDate = from ? parsePktDate(from) : null;
  const toDate = to ? parsePktDate(to) : null;
  if ((from && !fromDate) || (to && !toDate)) {
    throw new BadRequestException('from and to must be real calendar dates in YYYY-MM-DD format');
  }
  return {
    from: fromDate,
    to: toDate ? new Date(toDate.getTime() + DAY_MS) : null,
  };
};
