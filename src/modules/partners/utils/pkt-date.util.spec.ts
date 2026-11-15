import {
  parsePktDate,
  pktDateOf,
  pktDayRange,
  pktInclusiveRange,
  pktMonthRange,
} from '@/modules/partners/utils/pkt-date.util';

describe('PKT date helpers', () => {
  it('reads the calendar date in PKT, not UTC', () => {
    // 2026-11-15 20:00 UTC is already 2026-11-16 01:00 in Pakistan
    expect(pktDateOf(new Date('2026-11-15T20:00:00.000Z'))).toBe('2026-11-16');
    // 2026-11-15 18:00 UTC is 2026-11-15 23:00 in Pakistan
    expect(pktDateOf(new Date('2026-11-15T18:00:00.000Z'))).toBe('2026-11-15');
  });

  it('parses a valid date as the PKT midnight that starts it', () => {
    expect(parsePktDate('2026-11-15')?.toISOString()).toBe('2026-11-14T19:00:00.000Z');
  });

  it('rejects malformed and non-existent dates', () => {
    expect(parsePktDate('15-11-2026')).toBeNull();
    expect(parsePktDate('2026-02-30')).toBeNull();
    expect(parsePktDate('2026-13-01')).toBeNull();
  });

  it('spans exactly one PKT day from midnight to midnight', () => {
    const { from, to } = pktDayRange('2026-11-15');
    expect(to.getTime() - from.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('covers a whole PKT month, including a December rollover', () => {
    const november = pktMonthRange(new Date('2026-11-15T10:00:00.000Z'));
    expect(november.from.toISOString()).toBe('2026-10-31T19:00:00.000Z');
    expect(november.to.toISOString()).toBe('2026-11-30T19:00:00.000Z');

    const december = pktMonthRange(new Date('2026-12-20T10:00:00.000Z'));
    expect(december.to.toISOString()).toBe('2026-12-31T19:00:00.000Z');
  });

  it('makes an inclusive range end at the close of the last day', () => {
    const range = pktInclusiveRange('2026-11-01', '2026-11-03');
    expect(range.from?.toISOString()).toBe('2026-10-31T19:00:00.000Z');
    expect(range.to?.toISOString()).toBe('2026-11-03T19:00:00.000Z');
    expect(pktInclusiveRange(undefined, undefined)).toEqual({ from: null, to: null });
  });
});
