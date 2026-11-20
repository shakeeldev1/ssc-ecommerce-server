import { describe, expect, it } from 'vitest';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import {
  branchesOf,
  summariseLines,
  toVendorLine,
  vendorLinesOf,
} from '@/modules/orders/utils/vendor-order-view.util';

const VENDOR = 'a0000000-0000-4000-8000-000000000001';
const OTHER_VENDOR = 'a0000000-0000-4000-8000-000000000002';
const SHOWROOM = 'b0000000-0000-4000-8000-000000000001';
const WAREHOUSE = 'b0000000-0000-4000-8000-000000000002';

const line = (overrides: Partial<OrderItem>): OrderItem =>
  ({
    id: `line-${Math.random()}`,
    vendorId: VENDOR,
    branchId: SHOWROOM,
    branch: { id: SHOWROOM, name: 'Gulberg showroom' },
    quantity: 1,
    lineTotal: 100,
    productName: 'Notebook',
    sku: 'NB-1',
    ...overrides,
  }) as OrderItem;

describe('vendorLinesOf', () => {
  const items = [
    line({ branchId: SHOWROOM }),
    line({ branchId: WAREHOUSE, branch: { id: WAREHOUSE, name: 'Warehouse' } as never }),
    line({ vendorId: OTHER_VENDOR, branchId: null, branch: null }),
    line({ vendorId: null, branchId: null, branch: null }),
  ];

  it('keeps only this vendor’s lines when no branch is asked for', () => {
    expect(vendorLinesOf(items, VENDOR, null)).toHaveLength(2);
  });

  it('keeps only the requested branch’s lines', () => {
    const lines = vendorLinesOf(items, VENDOR, WAREHOUSE);
    expect(lines).toHaveLength(1);
    expect(lines[0].branchId).toBe(WAREHOUSE);
  });

  it('never returns another vendor’s or the store’s lines, even for the same branch id', () => {
    expect(vendorLinesOf(items, OTHER_VENDOR, null)).toHaveLength(1);
    expect(vendorLinesOf(items, OTHER_VENDOR, SHOWROOM)).toHaveLength(0);
  });
});

describe('toVendorLine', () => {
  it('keeps only the branch id and name, and drops the parent order', () => {
    const converted = toVendorLine({
      ...line({}),
      order: { id: 'order-1' },
    } as unknown as OrderItem);

    expect(converted.branch).toEqual({ id: SHOWROOM, name: 'Gulberg showroom' });
    expect(converted).not.toHaveProperty('order');
  });

  it('gives a null branch for a line without one', () => {
    expect(toVendorLine(line({ branch: null })).branch).toBeNull();
  });
});

describe('branchesOf', () => {
  it('lists each branch once, sorted by name', () => {
    const lines = [
      toVendorLine(line({ branch: { id: WAREHOUSE, name: 'Warehouse' } as never })),
      toVendorLine(line({ branch: { id: SHOWROOM, name: 'Gulberg showroom' } as never })),
      toVendorLine(line({ branch: { id: WAREHOUSE, name: 'Warehouse' } as never })),
    ];
    expect(branchesOf(lines)).toEqual([
      { id: SHOWROOM, name: 'Gulberg showroom' },
      { id: WAREHOUSE, name: 'Warehouse' },
    ]);
  });
});

describe('summariseLines', () => {
  it('sums quantities and line totals, rounding the money once', () => {
    expect(
      summariseLines([
        { quantity: 2, lineTotal: 10.1 },
        { quantity: 3, lineTotal: 20.2 },
      ]),
    ).toEqual({ vendorItemCount: 5, vendorSubtotal: 30.3 });
  });

  it('is zero for no lines', () => {
    expect(summariseLines([])).toEqual({ vendorItemCount: 0, vendorSubtotal: 0 });
  });
});
