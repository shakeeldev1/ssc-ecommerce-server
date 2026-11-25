import { createHmac, timingSafeEqual } from 'crypto';
import { roundMoney } from '@/common/money/round-money';

/** Signed requests whose timestamp is further than this from now are rejected (replay protection). */
export const COMMISSION_EVENT_MAX_SKEW_SECONDS = 300;

export type CommissionEventType = 'commission.accrued' | 'commission.reversed';

/** An outbound event for one school or franchise ledger line (design section 16.2). */
export interface OutboundCommissionEvent {
  eventId: string;
  eventType: CommissionEventType;
  beneficiaryType: 'school' | 'franchise';
  beneficiaryId: string;
  sourceType: string;
  sourceRef: string;
  amount: number;
  occurredAt: string;
}

/** A paid notice from the card system (design section 16.3). */
export interface PayoutNotice {
  eventId: string;
  beneficiaryType: 'school' | 'franchise';
  beneficiaryId: string;
  amount: number;
  paidAt: string;
}

/** Amounts are always signed with exactly two decimals, so both systems build the same string. */
export const formatAmount2dp = (amount: number): string => roundMoney(amount).toFixed(2);

/** The exact string signed for an outbound commission event. */
export function canonicalCommissionEventString(
  timestamp: string,
  event: OutboundCommissionEvent,
): string {
  return [
    timestamp,
    event.eventId,
    event.eventType,
    event.beneficiaryType,
    event.beneficiaryId,
    event.sourceType,
    event.sourceRef,
    formatAmount2dp(event.amount),
    event.occurredAt,
  ].join('|');
}

/** The exact string signed for a paid notice. */
export function canonicalPayoutNoticeString(timestamp: string, notice: PayoutNotice): string {
  return [
    timestamp,
    notice.eventId,
    notice.beneficiaryType,
    notice.beneficiaryId,
    formatAmount2dp(notice.amount),
    notice.paidAt,
  ].join('|');
}

/** Lowercase-hex HMAC-SHA256 of a canonical string. */
export function hmacHex(secret: string, canonical: string): string {
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

/** Constant-time comparison of two hex signatures. Missing or malformed input is never valid. */
export function isValidSignature(expectedHex: string, providedHex: string | undefined): boolean {
  if (!providedHex) return false;
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(providedHex.trim().toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** True when the unix-seconds timestamp is a whole number within the allowed skew of `nowSeconds`. */
export function isFreshTimestamp(
  timestamp: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!timestamp || !/^\d+$/.test(timestamp)) return false;
  return Math.abs(nowSeconds - Number(timestamp)) <= COMMISSION_EVENT_MAX_SKEW_SECONDS;
}
