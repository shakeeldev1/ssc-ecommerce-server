import { describe, expect, it } from 'vitest';
import { parseCsv, writeCsv } from '@/modules/catalog-imports/utils/csv';
import { importTemplateCsv } from '@/modules/catalog-imports/utils/import-template';
import {
  ImportLookups,
  missingColumns,
  parseAttributes,
  validateImportRecords,
} from '@/modules/catalog-imports/utils/import-validation';
import { parseImageFilename } from '@/modules/catalog-imports/utils/image-filename';

describe('parseCsv', () => {
  it('handles quoted commas, doubled quotes, CRLF and a byte order mark', () => {
    const text = '﻿name,note\r\n"Pens, gel","say ""hi"""\r\nPlain,ok\r\n';
    const records = parseCsv(text);
    expect(records).toEqual([
      { row: 1, cells: ['name', 'note'] },
      { row: 2, cells: ['Pens, gel', 'say "hi"'] },
      { row: 3, cells: ['Plain', 'ok'] },
    ]);
  });

  it('keeps record numbers when blank lines appear, skipping the blank lines themselves', () => {
    const records = parseCsv('a,b\n\n1,2\n');
    expect(records.map((r) => r.row)).toEqual([1, 3]);
  });

  it('rejects an unclosed quote', () => {
    expect(() => parseCsv('a,"b\n')).toThrow('unclosed quote');
  });

  it('round-trips with writeCsv', () => {
    const rows = [['a', 'b,c'], ['say "x"', 'line']];
    expect(parseCsv(writeCsv(rows)).map((r) => r.cells)).toEqual(rows);
  });
});

describe('import template', () => {
  it('vendor template has the planned columns and an example row', () => {
    const [header] = parseCsv(importTemplateCsv(false)).map((r) => r.cells);
    expect(header).toContain('product_slug');
    expect(header).toContain('branch_name');
    expect(header).not.toContain('vendor_email');
  });

  it('admin template also carries vendor_email', () => {
    const [header] = parseCsv(importTemplateCsv(true)).map((r) => r.cells);
    expect(header[0]).toBe('vendor_email');
  });
});

describe('missingColumns', () => {
  it('lists required columns that are absent, ignoring case and spaces', () => {
    expect(missingColumns(['Product_Slug', ' sku '], ['product_slug', 'sku', 'price'])).toEqual(['price']);
  });
});

describe('parseAttributes', () => {
  it('parses key=value pairs', () => {
    expect(parseAttributes('Pack=3 pieces; Colour=Black')).toEqual({
      ok: true,
      attributes: { Pack: '3 pieces', Colour: 'Black' },
    });
  });

  it('rejects a pair without an equals sign and a repeated key', () => {
    expect(parseAttributes('Colour').ok).toBe(false);
    expect(parseAttributes('Colour=Red;Colour=Blue').ok).toBe(false);
  });

  it('accepts an empty value as no attributes', () => {
    expect(parseAttributes('')).toEqual({ ok: true, attributes: {} });
  });
});

const header = [
  'product_slug', 'product_name', 'description', 'category_slug', 'brand_name',
  'is_student_discount_eligible', 'vendor_card_discount_percent', 'sku',
  'variant_attributes', 'price', 'compare_at_price', 'branch_name', 'quantity',
];

const lookups: ImportLookups = {
  categorySlugs: new Set(['notebooks']),
  brandNames: new Set(['acme stationers']),
  branchNames: new Set(['main branch']),
  existingSkus: new Set(['OLD-1']),
};

const line = (overrides: Record<string, string> = {}) => {
  const base: Record<string, string> = {
    product_slug: 'a5-notebook',
    product_name: 'A5 Notebook',
    description: '',
    category_slug: 'notebooks',
    brand_name: 'Acme Stationers',
    is_student_discount_eligible: 'true',
    vendor_card_discount_percent: '10',
    sku: 'NB-1',
    variant_attributes: 'Pack=3',
    price: '450',
    compare_at_price: '550',
    branch_name: '',
    quantity: '20',
  };
  return header.map((column) => overrides[column] ?? base[column]);
};

const check = (rows: string[][], l: ImportLookups = lookups) =>
  validateImportRecords(header, rows.map((cells, i) => ({ row: i + 2, cells })), l);

describe('validateImportRecords', () => {
  it('accepts a valid row with no errors', () => {
    const [row] = check([line()]);
    expect(row.errors).toEqual([]);
  });

  it('reports every problem in a row, by field, without stopping', () => {
    const [row] = check([
      line({ product_slug: 'Bad Slug!', category_slug: 'nope', price: '-5', quantity: '1.5', sku: 'OLD-1' }),
    ]);
    const fields = row.errors.map((e) => e.field).sort();
    expect(fields).toEqual(['category_slug', 'price', 'product_slug', 'quantity', 'sku'].sort());
  });

  it('requires compare-at price to be at least the price', () => {
    const [row] = check([line({ compare_at_price: '100', price: '450' })]);
    expect(row.errors.map((e) => e.field)).toContain('compare_at_price');
  });

  it('rejects a card discount above 100 and a branch the vendor does not have', () => {
    const [row] = check([line({ vendor_card_discount_percent: '101', branch_name: 'Warehouse' })]);
    const fields = row.errors.map((e) => e.field);
    expect(fields).toContain('vendor_card_discount_percent');
    expect(fields).toContain('branch_name');
  });

  it('reports a SKU repeated inside the file on the later row only', () => {
    const rows = check([line({ sku: 'DUP-1' }), line({ sku: 'DUP-1', product_slug: 'other-product', product_name: 'Other' })]);
    expect(rows[0].errors).toEqual([]);
    expect(rows[1].errors[0].field).toBe('sku');
  });

  it('requires rows of one product to share the product details', () => {
    const rows = check([line({ sku: 'V-1' }), line({ sku: 'V-2', product_name: 'Different name' })]);
    expect(rows[1].errors.map((e) => e.field)).toContain('product_slug');
    expect(rows[0].errors).toEqual([]);
  });

  it('checks vendor_email against the chosen vendor for admin files', () => {
    const adminHeader = ['vendor_email', ...header];
    const adminLookups: ImportLookups = { ...lookups, vendorEmail: 'vendor@example.com' };
    const [row] = validateImportRecords(
      adminHeader,
      [{ row: 2, cells: ['other@example.com', ...line()] }],
      adminLookups,
    );
    expect(row.errors.map((e) => e.field)).toContain('vendor_email');
  });
});

describe('parseImageFilename', () => {
  it('reads SKU, image number and extension', () => {
    expect(parseImageFilename('NB-A5-001_2.jpg')).toEqual({ ok: true, sku: 'NB-A5-001', index: 2, extension: 'jpg' });
  });

  it('keeps underscores that belong to the SKU', () => {
    expect(parseImageFilename('SHIRT_BLUE_M_1.PNG')).toMatchObject({ ok: true, sku: 'SHIRT_BLUE_M', index: 1, extension: 'png' });
  });

  it('ignores folder parts', () => {
    expect(parseImageFilename('photos/NB-1_1.webp')).toMatchObject({ ok: true, sku: 'NB-1' });
  });

  it('explains a name that does not match', () => {
    const result = parseImageFilename('notebook.jpg');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('SKU_1.jpg');
  });

  it('rejects an image number of 0 and an unsupported type', () => {
    expect(parseImageFilename('NB-1_0.jpg').ok).toBe(false);
    const gif = parseImageFilename('NB-1_1.gif');
    expect(gif.ok).toBe(false);
    if (!gif.ok) expect(gif.reason).toContain('.gif');
  });
});
