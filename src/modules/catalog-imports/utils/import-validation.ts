import { CsvRecord } from '@/modules/catalog-imports/utils/csv';

export const MAX_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_MONEY = 10_000_000;
const MAX_QUANTITY = 1_000_000;
const MAX_ATTRIBUTE_PAIRS = 20;

export interface ImportLookups {
  /** Category slugs that exist. */
  categorySlugs: Set<string>;
  /** Brand names that exist, lower-cased. */
  brandNames: Set<string>;
  /** Branch names of the vendor, lower-cased. */
  branchNames: Set<string>;
  /** SKUs already in the database (SKUs are unique platform-wide). */
  existingSkus: Set<string>;
  /** Admin imports only: the vendor's login email, lower-cased, used to check vendor_email. */
  vendorEmail?: string;
}

export interface RowError {
  row: number;
  field: string;
  message: string;
}

export interface ValidatedRow {
  row: number;
  raw: Record<string, string>;
  errors: RowError[];
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MONEY = /^\d+(?:\.\d{1,2})?$/;
const INTEGER = /^\d+$/;
const PERCENT = /^\d+(?:\.\d{1,2})?$/;
const TRUE_VALUES = ['true', 'yes', '1'];
const FALSE_VALUES = ['false', 'no', '0', ''];

/** Checks that the header has every required column; returns the missing names. */
export function missingColumns(header: string[], required: readonly string[]): string[] {
  const present = new Set(header.map((column) => column.trim().toLowerCase()));
  return required.filter((column) => !present.has(column));
}

/** Parses "Pack=3 pieces;Colour=Black" into a map. Returns an error message on bad input. */
export function parseAttributes(
  value: string,
): { ok: true; attributes: Record<string, string> } | { ok: false; message: string } {
  const attributes: Record<string, string> = {};
  if (!value.trim()) return { ok: true, attributes };
  const pairs = value.split(';').map((pair) => pair.trim()).filter((pair) => pair.length > 0);
  if (pairs.length > MAX_ATTRIBUTE_PAIRS) {
    return { ok: false, message: `At most ${MAX_ATTRIBUTE_PAIRS} attributes are allowed` };
  }
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at <= 0 || at === pair.length - 1) {
      return { ok: false, message: 'Attributes must look like key=value;key=value' };
    }
    const key = pair.slice(0, at).trim();
    const val = pair.slice(at + 1).trim();
    if (!key || !val) return { ok: false, message: 'Attributes must look like key=value;key=value' };
    if (key in attributes) return { ok: false, message: `Attribute "${key}" is repeated` };
    attributes[key] = val;
  }
  return { ok: true, attributes };
}

/** The product-level fields that must match for every row of the same product_slug. */
const PRODUCT_FIELDS = [
  'product_name',
  'description',
  'category_slug',
  'brand_name',
  'is_student_discount_eligible',
  'vendor_card_discount_percent',
] as const;

function normaliseProductFields(raw: Record<string, string>): string {
  return PRODUCT_FIELDS.map((field) => (raw[field] ?? '').trim().toLowerCase()).join('|');
}

/**
 * Validates every record of an import file. Returns one entry per record, with all of its
 * errors. Errors never stop the rest of the file from being checked.
 */
export function validateImportRecords(
  header: string[],
  records: CsvRecord[],
  lookups: ImportLookups,
): ValidatedRow[] {
  const columns = header.map((column) => column.trim().toLowerCase());
  const seenSkus = new Set<string>();
  const productReference = new Map<string, { row: number; fields: string }>();

  return records.map((record) => {
    const raw: Record<string, string> = {};
    columns.forEach((column, index) => {
      raw[column] = (record.cells[index] ?? '').trim();
    });
    const errors: RowError[] = [];
    const fail = (field: string, message: string) => errors.push({ row: record.row, field, message });
    const get = (field: string) => raw[field] ?? '';

    if (!SLUG.test(get('product_slug'))) {
      fail('product_slug', 'Use lowercase letters, numbers and dashes, for example a5-ruled-notebook');
    }
    const name = get('product_name');
    if (name.length < 2 || name.length > 255) fail('product_name', 'Product name must be 2 to 255 characters');
    if (!lookups.categorySlugs.has(get('category_slug'))) {
      fail('category_slug', `Category "${get('category_slug')}" does not exist`);
    }
    if (get('brand_name') && !lookups.brandNames.has(get('brand_name').toLowerCase())) {
      fail('brand_name', `Brand "${get('brand_name')}" does not exist`);
    }

    const student = get('is_student_discount_eligible').toLowerCase();
    if (!TRUE_VALUES.includes(student) && !FALSE_VALUES.includes(student)) {
      fail('is_student_discount_eligible', 'Use true or false');
    }

    const percent = get('vendor_card_discount_percent');
    if (percent !== '') {
      if (!PERCENT.test(percent) || Number(percent) > 100) {
        fail('vendor_card_discount_percent', 'Card discount must be a number from 0 to 100 (2 decimals at most)');
      }
    }

    const sku = get('sku');
    if (!sku || sku.length > 64 || !SKU.test(sku)) {
      fail('sku', 'SKU is required (letters, numbers, dot, dash or underscore; up to 64 characters)');
    } else if (lookups.existingSkus.has(sku)) {
      fail('sku', `SKU "${sku}" already exists`);
    } else if (seenSkus.has(sku)) {
      fail('sku', `SKU "${sku}" appears more than once in this file`);
    } else {
      seenSkus.add(sku);
    }

    const attributes = parseAttributes(get('variant_attributes'));
    if (!attributes.ok) fail('variant_attributes', attributes.message);

    const price = get('price');
    const priceValue = Number(price);
    if (!MONEY.test(price) || priceValue > MAX_MONEY) {
      fail('price', 'Price must be a number with at most 2 decimals, 0 or more');
    }
    const compare = get('compare_at_price');
    if (compare !== '') {
      if (!MONEY.test(compare) || Number(compare) > MAX_MONEY) {
        fail('compare_at_price', 'Compare-at price must be a number with at most 2 decimals');
      } else if (MONEY.test(price) && Number(compare) < priceValue) {
        fail('compare_at_price', 'Compare-at price must be at least the price');
      }
    }

    const branch = get('branch_name');
    if (branch && !lookups.branchNames.has(branch.toLowerCase())) {
      fail('branch_name', `Branch "${branch}" does not exist for this vendor`);
    }

    const quantity = get('quantity');
    if (quantity !== '' && (!INTEGER.test(quantity) || Number(quantity) > MAX_QUANTITY)) {
      fail('quantity', 'Quantity must be a whole number, 0 or more');
    }

    if (lookups.vendorEmail !== undefined && 'vendor_email' in raw) {
      const email = get('vendor_email').toLowerCase();
      if (email && email !== lookups.vendorEmail) {
        fail('vendor_email', 'vendor_email does not match the chosen vendor');
      }
    }

    // Rows of one product must agree on product-level fields.
    const slug = get('product_slug');
    if (SLUG.test(slug)) {
      const fields = normaliseProductFields(raw);
      const reference = productReference.get(slug);
      if (!reference) {
        productReference.set(slug, { row: record.row, fields });
      } else if (reference.fields !== fields) {
        fail(
          'product_slug',
          `Rows for "${slug}" must have the same product details as row ${reference.row}`,
        );
      }
    }

    return { row: record.row, raw, errors };
  });
}
