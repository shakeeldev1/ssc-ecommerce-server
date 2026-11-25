import { writeCsv } from '@/modules/catalog-imports/utils/csv';

/** Columns of the product import, in order. One row per variant; rows with the same product_slug form one product. */
export const VENDOR_IMPORT_COLUMNS = [
  'product_slug',
  'product_name',
  'description',
  'category_slug',
  'brand_name',
  'is_student_discount_eligible',
  'vendor_card_discount_percent',
  'sku',
  'variant_attributes',
  'price',
  'compare_at_price',
  'branch_name',
  'quantity',
] as const;

/** Admin imports act on one vendor (chosen in the request) and also carry the vendor email as a check. */
export const ADMIN_IMPORT_COLUMNS = ['vendor_email', ...VENDOR_IMPORT_COLUMNS] as const;

const EXAMPLE_ROW: Record<string, string> = {
  product_slug: 'a5-ruled-notebook',
  product_name: 'A5 Ruled Notebook',
  description: 'Ruled A5 notebook, 80 pages.',
  category_slug: 'notebooks',
  brand_name: '',
  is_student_discount_eligible: 'true',
  vendor_card_discount_percent: '10',
  sku: 'NB-A5-001',
  variant_attributes: 'Pack=3 pieces',
  price: '450.00',
  compare_at_price: '550.00',
  branch_name: '',
  quantity: '20',
  vendor_email: '',
};

export function importTemplateCsv(admin: boolean): string {
  const columns = admin ? ADMIN_IMPORT_COLUMNS : VENDOR_IMPORT_COLUMNS;
  const example = columns.map((column) => EXAMPLE_ROW[column] ?? '');
  return writeCsv([[...columns], example]);
}
