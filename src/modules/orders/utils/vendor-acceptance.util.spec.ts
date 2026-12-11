import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import {
  allVendorLinesAccepted,
  isAwaitingVendorAcceptance,
  onlyOwnedBy,
} from '@/modules/orders/utils/vendor-acceptance.util';

const ACCEPTED = new Date('2026-12-01T09:00:00Z');

describe('isAwaitingVendorAcceptance', () => {
  it('is true only for a pending cash-on-delivery order', () => {
    expect(
      isAwaitingVendorAcceptance({
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      }),
    ).toBe(true);
    expect(
      isAwaitingVendorAcceptance({
        status: OrderStatus.CONFIRMED,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      }),
    ).toBe(false);
    expect(
      isAwaitingVendorAcceptance({
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.ONLINE_STUB,
      }),
    ).toBe(false);
  });
});

describe('allVendorLinesAccepted', () => {
  it('is false while one of two vendors has not accepted', () => {
    expect(
      allVendorLinesAccepted([
        { vendorId: 'a', vendorAcceptedAt: ACCEPTED },
        { vendorId: 'b', vendorAcceptedAt: null },
      ]),
    ).toBe(false);
  });

  it('is true once every vendor has accepted', () => {
    expect(
      allVendorLinesAccepted([
        { vendorId: 'a', vendorAcceptedAt: ACCEPTED },
        { vendorId: 'b', vendorAcceptedAt: ACCEPTED },
      ]),
    ).toBe(true);
  });

  it('ignores store-owned lines, which an admin confirms', () => {
    expect(
      allVendorLinesAccepted([
        { vendorId: 'a', vendorAcceptedAt: ACCEPTED },
        { vendorId: null, vendorAcceptedAt: null },
      ]),
    ).toBe(true);
  });

  it('is false for an order with no vendor lines at all', () => {
    expect(allVendorLinesAccepted([{ vendorId: null, vendorAcceptedAt: null }])).toBe(false);
  });
});

describe('onlyOwnedBy', () => {
  it('is true only when every line belongs to that vendor', () => {
    expect(onlyOwnedBy([{ vendorId: 'a' }, { vendorId: 'a' }] as never, 'a')).toBe(true);
    expect(onlyOwnedBy([{ vendorId: 'a' }, { vendorId: 'b' }] as never, 'a')).toBe(false);
    expect(onlyOwnedBy([{ vendorId: null }] as never, 'a')).toBe(false);
  });
});
