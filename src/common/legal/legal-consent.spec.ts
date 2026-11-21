import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { LEGAL_VERSION, LegalConsentDto, consentRecord } from '@/common/legal/legal-consent';

const check = async (overrides: Record<string, unknown>) => {
  const dto = plainToInstance(LegalConsentDto, {
    acceptTerms: true,
    acceptPrivacy: true,
    ...overrides,
  });
  return validate(dto);
};

describe('legal consent', () => {
  it('accepts a request where both boxes are ticked', async () => {
    expect(await check({})).toHaveLength(0);
  });

  it('refuses a request where the terms box is not ticked', async () => {
    const errors = await check({ acceptTerms: false });
    expect(errors.map((error) => error.property)).toEqual(['acceptTerms']);
  });

  it('refuses a request where the privacy box is missing', async () => {
    const errors = await check({ acceptPrivacy: undefined });
    expect(errors.map((error) => error.property)).toEqual(['acceptPrivacy']);
  });

  it('records when and which version of the terms was accepted', () => {
    const now = new Date('2026-11-21T10:00:00Z');
    expect(consentRecord(now)).toEqual({
      termsAcceptedAt: now,
      privacyAcceptedAt: now,
      legalVersion: LEGAL_VERSION,
    });
  });
});
