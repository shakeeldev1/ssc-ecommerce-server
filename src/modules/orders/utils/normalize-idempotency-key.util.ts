import { BadRequestException } from '@nestjs/common';

/** Must match the length of `orders.idempotency_key`. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

/**
 * Trims an `Idempotency-Key` header. Returns undefined when no key was sent, and rejects a key
 * that is blank or too long to store.
 */
export function normalizeIdempotencyKey(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const key = raw.trim();
  if (key.length === 0 || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new BadRequestException(
      `Idempotency-Key must be 1-${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
    );
  }
  return key;
}
