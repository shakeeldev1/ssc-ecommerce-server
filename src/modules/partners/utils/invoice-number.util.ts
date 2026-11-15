import { randomBytes } from 'node:crypto';
import { pktDateOf } from '@/modules/partners/utils/pkt-date.util';

/** Human-readable, effectively unique invoice number, e.g. PINV-20261115-3F9A0C7B. */
export const generateInvoiceNumber = (now: Date = new Date()): string => {
  const datePart = pktDateOf(now).replace(/-/g, '');
  const randomPart = randomBytes(4).toString('hex').toUpperCase();
  return `PINV-${datePart}-${randomPart}`;
};
