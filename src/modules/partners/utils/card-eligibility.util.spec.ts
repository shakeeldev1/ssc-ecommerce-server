import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { evaluateCardEligibility } from '@/modules/partners/utils/card-eligibility.util';

const NOW = new Date('2026-11-15T10:00:00.000Z');
const FUTURE = new Date('2027-06-01T00:00:00.000Z');
const PAST = new Date('2026-01-01T00:00:00.000Z');

describe('evaluateCardEligibility', () => {
  it('accepts an active card that has not expired', () => {
    expect(
      evaluateCardEligibility({ status: SmartCardStatus.ACTIVE, expiresAt: FUTURE }, NOW),
    ).toEqual({ eligible: true, reason: null });
  });

  it('rejects an active card whose expiry is in the past, even if the status was not updated', () => {
    const result = evaluateCardEligibility(
      { status: SmartCardStatus.ACTIVE, expiresAt: PAST },
      NOW,
    );
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe('This card has expired');
  });

  it('rejects an active card whose expiry is exactly now (expiry must be in the future)', () => {
    expect(
      evaluateCardEligibility({ status: SmartCardStatus.ACTIVE, expiresAt: NOW }, NOW).eligible,
    ).toBe(false);
  });

  it('rejects a card already marked expired, even with a future date', () => {
    expect(
      evaluateCardEligibility({ status: SmartCardStatus.EXPIRED, expiresAt: FUTURE }, NOW),
    ).toEqual({ eligible: false, reason: 'This card has expired' });
  });

  it('rejects suspended cards with a reason', () => {
    expect(
      evaluateCardEligibility({ status: SmartCardStatus.SUSPENDED, expiresAt: FUTURE }, NOW),
    ).toEqual({ eligible: false, reason: 'This card is suspended' });
  });

  it('rejects blocked cards with a reason', () => {
    const result = evaluateCardEligibility(
      { status: SmartCardStatus.BLOCKED, expiresAt: FUTURE },
      NOW,
    );
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain('blocked');
  });

  it('rejects re-issued cards with a reason', () => {
    const result = evaluateCardEligibility(
      { status: SmartCardStatus.RE_ISSUED, expiresAt: FUTURE },
      NOW,
    );
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain('replaced');
  });
});
