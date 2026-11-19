import { randomBytes } from 'crypto';
import { SupportStatus } from '@/modules/support/enums/support-enums';

/** Which status moves staff and requesters may make. Closed tickets are final. */
export const ALLOWED_STATUS_TRANSITIONS: Readonly<Record<SupportStatus, readonly SupportStatus[]>> = {
  [SupportStatus.OPEN]: [SupportStatus.IN_PROGRESS, SupportStatus.WAITING_CUSTOMER, SupportStatus.RESOLVED, SupportStatus.CLOSED],
  [SupportStatus.IN_PROGRESS]: [SupportStatus.WAITING_CUSTOMER, SupportStatus.RESOLVED, SupportStatus.CLOSED],
  [SupportStatus.WAITING_CUSTOMER]: [SupportStatus.IN_PROGRESS, SupportStatus.RESOLVED, SupportStatus.CLOSED],
  [SupportStatus.RESOLVED]: [SupportStatus.OPEN, SupportStatus.CLOSED],
  [SupportStatus.CLOSED]: [],
};

export const canMoveStatus = (from: SupportStatus, to: SupportStatus): boolean =>
  from === to || ALLOWED_STATUS_TRANSITIONS[from].includes(to);

/** A reply from the requester reopens a resolved ticket, and is refused on a closed one. */
export const statusAfterRequesterReply = (current: SupportStatus): SupportStatus | null => {
  if (current === SupportStatus.CLOSED) return null;
  if (current === SupportStatus.RESOLVED) return SupportStatus.OPEN;
  if (current === SupportStatus.WAITING_CUSTOMER) return SupportStatus.IN_PROGRESS;
  return current;
};

/** Human-readable ticket number, such as SUP-20261119-7K3F9Q. Random part avoids guessable numbers. */
export const newTicketNumber = (now: Date): string => {
  const day = now.toISOString().slice(0, 10).replace(/-/g, '');
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = randomBytes(6);
  let suffix = '';
  for (const byte of bytes) suffix += alphabet[byte % alphabet.length];
  return `SUP-${day}-${suffix}`;
};
