import { describe, expect, it } from 'vitest';
import { mergeTerms, officialDistrict, validateTerms } from './partner-offers.service';
import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';

const percent = {
  discountType: PartnerOfferDiscountType.PERCENT,
  value: 10,
  maxDiscountAmount: null,
  minBillAmount: 0,
  validFrom: null,
  validTo: null,
};

describe('officialDistrict', () => {
  it('returns the official spelling of a district from the area list', () => {
    expect(officialDistrict('  bahawalpur ')).toBe('Bahawalpur');
  });

  it('rejects a district that is not in the area list', () => {
    expect(() => officialDistrict('Bahawalpor')).toThrow(/not in the area list/);
  });
});

describe('mergeTerms', () => {
  it('keeps stored terms that an update leaves out', () => {
    const merged = mergeTerms(percent, { value: 15 });
    expect(merged.value).toBe(15);
    expect(merged.discountType).toBe(PartnerOfferDiscountType.PERCENT);
    expect(merged.minBillAmount).toBe(0);
  });

  it('clears the cap and the dates when the update sends null', () => {
    const stored = {
      ...percent,
      maxDiscountAmount: 200,
      validFrom: new Date('2026-12-01T00:00:00Z'),
    };
    const merged = mergeTerms(stored, { maxDiscountAmount: null, validFrom: null });
    expect(merged.maxDiscountAmount).toBeNull();
    expect(merged.validFrom).toBeNull();
  });

  it('parses dates sent as ISO text', () => {
    const merged = mergeTerms(undefined, { validTo: '2026-12-31T23:59:59+05:00' });
    expect(merged.validTo?.toISOString()).toBe('2026-12-31T18:59:59.000Z');
  });
});

describe('validateTerms', () => {
  it('accepts a sensible percentage offer', () => {
    expect(() => validateTerms(percent)).not.toThrow();
  });

  it('rejects a percentage above 100', () => {
    expect(() => validateTerms({ ...percent, value: 120 })).toThrow(/cannot be more than 100%/);
  });

  it('rejects a maximum discount on a fixed amount offer', () => {
    expect(() =>
      validateTerms({
        ...percent,
        discountType: PartnerOfferDiscountType.FIXED,
        value: 100,
        maxDiscountAmount: 50,
      }),
    ).toThrow(/fixed amount offer has no maximum/);
  });

  it('rejects an end date that is not after the start date', () => {
    const from = new Date('2026-12-10T00:00:00Z');
    expect(() => validateTerms({ ...percent, validFrom: from, validTo: from })).toThrow(
      /end date must be after/,
    );
  });
});
