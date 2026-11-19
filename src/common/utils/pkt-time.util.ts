const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan Standard Time, UTC+5, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;

/** Milliseconds from `now` until the next occurrence of hh:mm in Pakistan time. */
export function msUntilPktTime(hour: number, minute: number, now = Date.now()): number {
  // The UTC fields of this shifted date read as Pakistan wall-clock time.
  const pkt = new Date(now + PKT_OFFSET_MS);
  let next =
    Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), pkt.getUTCDate(), hour, minute) -
    PKT_OFFSET_MS;
  if (next <= now) next += DAY_MS;
  return next - now;
}
