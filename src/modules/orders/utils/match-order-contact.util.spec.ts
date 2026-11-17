import {
  canonicalPhoneDigits,
  matchesOrderContact,
} from '@/modules/orders/utils/match-order-contact.util';

describe('canonicalPhoneDigits', () => {
  it.each([
    ['03001234567', '03001234567'],
    ['0300-123 4567', '03001234567'],
    ['+92 300 1234567', '03001234567'],
    ['0092-300-1234567', '03001234567'],
    ['3001234567', '03001234567'],
  ])('reduces %s to %s', (input, expected) => {
    expect(canonicalPhoneDigits(input)).toBe(expected);
  });

  it('returns null when there are too few digits to compare safely', () => {
    expect(canonicalPhoneDigits('12-34')).toBeNull();
    expect(canonicalPhoneDigits('abc')).toBeNull();
  });
});

describe('matchesOrderContact', () => {
  it('matches the email case-insensitively and ignores surrounding spaces', () => {
    expect(matchesOrderContact('  Buyer@Example.COM ', 'buyer@example.com', '03001234567')).toBe(
      true,
    );
  });

  it('matches the shipping phone regardless of formatting', () => {
    expect(matchesOrderContact('+92 300-123 4567', 'buyer@example.com', '03001234567')).toBe(true);
  });

  it('does not match a different email or phone', () => {
    expect(matchesOrderContact('other@example.com', 'buyer@example.com', '03001234567')).toBe(
      false,
    );
    expect(matchesOrderContact('03009999999', 'buyer@example.com', '03001234567')).toBe(false);
  });

  it('never compares an email-shaped entry as a phone number', () => {
    expect(matchesOrderContact('user03001234567@example.com', null, '03001234567')).toBe(false);
  });

  it('does not match an email when the customer has no email on file', () => {
    expect(matchesOrderContact('buyer@example.com', null, '03001234567')).toBe(false);
  });
});
