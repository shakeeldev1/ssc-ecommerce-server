import { describe, expect, it } from 'vitest';
import { msUntilPktTime } from './pkt-time.util';

describe('msUntilPktTime', () => {
  it('waits until the next 00:30 Pakistan time when it is earlier in the day', () => {
    // 2026-11-18 10:00 PKT is 05:00 UTC.
    const now = Date.UTC(2026, 10, 18, 5, 0);
    // Next 00:30 PKT is 2026-11-19 00:30 PKT = 2026-11-18 19:30 UTC.
    const expected = Date.UTC(2026, 10, 18, 19, 30) - now;
    expect(msUntilPktTime(0, 30, now)).toBe(expected);
  });

  it('moves to the next day when the time has already passed today', () => {
    // 2026-11-18 01:00 PKT is 2026-11-17 20:00 UTC; 00:30 PKT today has passed.
    const now = Date.UTC(2026, 10, 17, 20, 0);
    expect(msUntilPktTime(0, 30, now)).toBe(23.5 * 60 * 60 * 1000);
  });
});
