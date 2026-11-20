import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { pakistanDayStart } from './pakistan-day.util';

describe('pakistanDayStart', () => {
  it('starts the Pakistan day at midnight local time, which is 19:00 UTC the day before', () => {
    expect(pakistanDayStart('2026-11-19').toISOString()).toBe('2026-11-18T19:00:00.000Z');
  });

  it('rejects a date that does not exist', () => {
    expect(() => pakistanDayStart('2026-13-45')).toThrow(BadRequestException);
  });
});
