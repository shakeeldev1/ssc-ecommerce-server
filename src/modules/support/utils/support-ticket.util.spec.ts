import { describe, expect, it } from 'vitest';
import { SupportStatus } from '@/modules/support/enums/support-enums';
import {
  canMoveStatus,
  newTicketNumber,
  statusAfterRequesterReply,
} from './support-ticket.util';

describe('support status moves', () => {
  it('allows the normal flow from open to resolved and closed', () => {
    expect(canMoveStatus(SupportStatus.OPEN, SupportStatus.IN_PROGRESS)).toBe(true);
    expect(canMoveStatus(SupportStatus.IN_PROGRESS, SupportStatus.RESOLVED)).toBe(true);
    expect(canMoveStatus(SupportStatus.RESOLVED, SupportStatus.CLOSED)).toBe(true);
  });

  it('keeps a closed ticket closed', () => {
    expect(canMoveStatus(SupportStatus.CLOSED, SupportStatus.OPEN)).toBe(false);
    expect(canMoveStatus(SupportStatus.CLOSED, SupportStatus.RESOLVED)).toBe(false);
  });

  it('lets a resolved ticket be reopened, but not put back in progress directly', () => {
    expect(canMoveStatus(SupportStatus.RESOLVED, SupportStatus.OPEN)).toBe(true);
    expect(canMoveStatus(SupportStatus.RESOLVED, SupportStatus.IN_PROGRESS)).toBe(false);
  });

  it('treats the same status as a no-op', () => {
    expect(canMoveStatus(SupportStatus.OPEN, SupportStatus.OPEN)).toBe(true);
  });
});

describe('statusAfterRequesterReply', () => {
  it('reopens a resolved ticket when the requester replies', () => {
    expect(statusAfterRequesterReply(SupportStatus.RESOLVED)).toBe(SupportStatus.OPEN);
  });

  it('moves a waiting ticket back to in progress', () => {
    expect(statusAfterRequesterReply(SupportStatus.WAITING_CUSTOMER)).toBe(SupportStatus.IN_PROGRESS);
  });

  it('refuses a reply on a closed ticket', () => {
    expect(statusAfterRequesterReply(SupportStatus.CLOSED)).toBeNull();
  });
});

describe('newTicketNumber', () => {
  it('has the SUP-date-code shape and uses the Pakistan-independent UTC date', () => {
    const number = newTicketNumber(new Date('2026-11-19T10:00:00Z'));
    expect(number).toMatch(/^SUP-20261119-[23456789A-HJ-NP-Z]{6}$/);
  });

  it('gives a different number each time', () => {
    const now = new Date('2026-11-19T10:00:00Z');
    expect(newTicketNumber(now)).not.toBe(newTicketNumber(now));
  });
});
