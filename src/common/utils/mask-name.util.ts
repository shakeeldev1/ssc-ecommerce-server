/**
 * A name for public display, so a shop can match a card to a person without
 * the full name being shown to anyone who scans the QR code.
 * "Ayesha Khan" becomes "Ay***n". Names of three characters or fewer keep only
 * their first letter, e.g. "Ali" becomes "A***".
 */
export function maskName(fullName: string): string {
  const name = fullName.trim();
  if (name.length === 0) return '';
  if (name.length <= 3) return `${name.charAt(0)}***`;
  return `${name.slice(0, 2)}***${name.slice(-1)}`;
}
