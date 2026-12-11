/** Attribute keys and values compare ignoring case and extra spaces, so "Color" and "color " are the same option. */
const normaliseText = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** Order-independent identity of one attribute combination, e.g. "color=red|size=m". */
export const attributeSignature = (attributes: Record<string, string> | null | undefined): string =>
  Object.entries(attributes ?? {})
    .map(([key, value]) => `${normaliseText(key)}=${normaliseText(value)}`)
    .sort()
    .join('|');

/**
 * Returns the sibling variant that already has the same attribute combination, if any.
 * Two variants with the same combination cannot be told apart by a shopper, so they are rejected.
 */
export const findDuplicateAttributeVariant = <
  T extends { id: string; attributes: Record<string, string> },
>(
  siblings: T[],
  attributes: Record<string, string> | null | undefined,
  excludeVariantId?: string,
): T | undefined => {
  const signature = attributeSignature(attributes);
  return siblings.find(
    (sibling) =>
      sibling.id !== excludeVariantId && attributeSignature(sibling.attributes) === signature,
  );
};

/**
 * Suggested attribute names for vendors. Anything else is still allowed as free text ("Other"),
 * but a name that matches one of these (ignoring case and spacing) is stored with the spelling below,
 * so "color" and "Color " cannot become two separate option groups.
 */
export const VARIANT_ATTRIBUTE_NAMES = [
  'Color',
  'Size',
  'Material',
  'Pack',
  'Flavour',
  'Model',
  'Length',
  'Width',
  'Capacity',
  'Weight',
  'Style',
] as const;

const MAX_ATTRIBUTES_PER_VARIANT = 4;
const MAX_NAME_LENGTH = 30;
const MAX_VALUE_LENGTH = 60;
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} \-&/()]*$/u;

/** The stored spelling for a name: the list entry when it matches, otherwise the name as typed. */
export const canonicalAttributeName = (name: string): string => {
  const collapsed = name.trim().replace(/\s+/g, ' ');
  const known = VARIANT_ATTRIBUTE_NAMES.find(
    (entry) => entry.toLowerCase() === collapsed.toLowerCase(),
  );
  return known ?? collapsed;
};

/** Returns the attributes with canonical names and trimmed values. Does not validate. */
export const canonicaliseAttributes = (
  attributes: Record<string, string> | null | undefined,
): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(attributes ?? {})) {
    result[canonicalAttributeName(name)] = String(value ?? '').trim().replace(/\s+/g, ' ');
  }
  return result;
};

/**
 * The first problem with a set of variant attributes, as a message the vendor can act on, or null.
 * Applied to new variants and to changed attributes only, so existing rows are never rejected
 * just because they were saved before this rule existed.
 */
export const variantAttributeProblem = (
  attributes: Record<string, string> | null | undefined,
): string | null => {
  const entries = Object.entries(attributes ?? {});
  if (entries.length > MAX_ATTRIBUTES_PER_VARIANT) {
    return `A variant can have at most ${MAX_ATTRIBUTES_PER_VARIANT} attributes.`;
  }
  const seen = new Set<string>();
  for (const [rawName, rawValue] of entries) {
    const name = canonicalAttributeName(rawName);
    if (!name) return 'Attribute names cannot be empty.';
    if (name.length > MAX_NAME_LENGTH) {
      return `Attribute name "${name.slice(0, 20)}…" is longer than ${MAX_NAME_LENGTH} characters.`;
    }
    if (!NAME_PATTERN.test(name)) {
      return `Attribute name "${name}" can only use letters, numbers, spaces and - & / ( ).`;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) return `Attribute "${name}" is listed more than once.`;
    seen.add(key);

    const value = String(rawValue ?? '').trim();
    if (!value) return `"${name}" needs a value.`;
    if (value.length > MAX_VALUE_LENGTH) {
      return `The value for "${name}" is longer than ${MAX_VALUE_LENGTH} characters.`;
    }
  }
  return null;
};
