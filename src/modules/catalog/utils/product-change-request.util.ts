/**
 * Pure rules for admin change requests on vendor products. Kept free of Nest and TypeORM so the
 * same logic drives the server checks and the tests.
 */

/** The product fields an admin may ask a vendor to change. Images, variants and stock stay with the vendor. */
export const CHANGEABLE_PRODUCT_FIELDS = [
  'name',
  'description',
  'categoryId',
  'brandId',
  'isStudentDiscountEligible',
] as const;

export type ChangeableProductField = (typeof CHANGEABLE_PRODUCT_FIELDS)[number];

/** Proposed values. `undefined` means "leave as is"; `null` clears description or brand. */
export type ProductChanges = Partial<Record<ChangeableProductField, string | boolean | null>>;

export type FieldValue = string | boolean | null;

export interface FieldDiff {
  field: ChangeableProductField;
  from: FieldValue;
  to: FieldValue;
}

/** Trims text and turns empty text into null, so "" and null compare as the same empty value. */
export const normalizeFieldValue = (value: unknown): FieldValue => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'boolean') return value;
  return null;
};

/** The fields a request actually sets, in a stable order. */
export const requestedFields = (changes: ProductChanges): ChangeableProductField[] =>
  CHANGEABLE_PRODUCT_FIELDS.filter((field) => changes[field] !== undefined);

/** Before and after values for each field the request changes. Fields that already match are left out. */
export const diffProductChanges = (
  current: Record<ChangeableProductField, unknown>,
  changes: ProductChanges,
): FieldDiff[] =>
  requestedFields(changes).flatMap((field) => {
    const from = normalizeFieldValue(current[field]);
    const to = normalizeFieldValue(changes[field]);
    return from === to ? [] : [{ field, from, to }];
  });

/** Typed column values for a product row. Only the requested fields are present. */
export interface ProductColumnValues {
  name?: string;
  description?: string | null;
  categoryId?: string;
  brandId?: string | null;
  isStudentDiscountEligible?: boolean;
}

const asText = (value: FieldValue): string | null => (typeof value === 'string' ? value : null);

/** The column values to write when a request is accepted. Only the requested fields are included. */
export const toColumnValues = (changes: ProductChanges): ProductColumnValues => {
  const values: ProductColumnValues = {};
  if (changes.name !== undefined) values.name = asText(normalizeFieldValue(changes.name)) ?? '';
  if (changes.description !== undefined) {
    values.description = asText(normalizeFieldValue(changes.description));
  }
  if (changes.categoryId !== undefined) {
    values.categoryId = asText(normalizeFieldValue(changes.categoryId)) ?? '';
  }
  if (changes.brandId !== undefined) values.brandId = asText(normalizeFieldValue(changes.brandId));
  if (changes.isStudentDiscountEligible !== undefined) {
    values.isStudentDiscountEligible = changes.isStudentDiscountEligible === true;
  }
  return values;
};

/**
 * Admins edit platform products directly. A vendor product is changed by its vendor, or by an admin
 * sending a change request that the vendor accepts.
 */
export const canEditDirectly = (vendorId: string | null, isStoreManager: boolean): boolean =>
  vendorId === null || !isStoreManager;
