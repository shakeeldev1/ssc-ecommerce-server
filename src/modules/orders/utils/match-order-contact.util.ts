/** Minimum digit count before a phone comparison is trusted. */
const MIN_PHONE_DIGITS = 7;

/**
 * Reduces a phone number to a comparable local form, so "+92 300-1234567", "00923001234567",
 * "03001234567" and "3001234567" all compare equal. Returns null when there are too few digits
 * to compare safely.
 */
export const canonicalPhoneDigits = (value: string): string | null => {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('92') && digits.length === 12) {
    digits = `0${digits.slice(2)}`;
  }
  if (digits.length === 10 && digits.startsWith('3')) {
    digits = `0${digits}`;
  }
  return digits.length >= MIN_PHONE_DIGITS ? digits : null;
};

/**
 * True when the contact a visitor typed matches the email or the phone number used at checkout.
 * An entry containing "@" is only ever compared as an email.
 */
export const matchesOrderContact = (
  contact: string,
  customerEmail: string | null,
  shippingPhone: string | null,
): boolean => {
  const typed = contact.trim();
  if (typed.includes('@')) {
    return customerEmail !== null && typed.toLowerCase() === customerEmail.trim().toLowerCase();
  }

  const typedDigits = canonicalPhoneDigits(typed);
  const orderDigits = shippingPhone ? canonicalPhoneDigits(shippingPhone) : null;
  return typedDigits !== null && orderDigits !== null && typedDigits === orderDigits;
};
