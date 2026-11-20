import { BadRequestException } from '@nestjs/common';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Pakistan has no daylight saving, so a fixed +05:00 offset gives the right calendar day. */
const PKT_OFFSET = '+05:00';

/** The instant at which a Pakistan calendar day (YYYY-MM-DD) starts. */
export const pakistanDayStart = (day: string): Date => {
  const instant = new Date(`${day}T00:00:00${PKT_OFFSET}`);
  if (Number.isNaN(instant.getTime())) {
    throw new BadRequestException(`"${day}" is not a valid date (use YYYY-MM-DD)`);
  }
  return instant;
};
