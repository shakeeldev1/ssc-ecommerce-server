import { describe, expect, it } from 'vitest';
import { OrderItemFulfillmentStatus } from '@/modules/orders/enums/order-item-fulfillment-status.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { buildOrderProgress, ProgressInput } from '@/modules/orders/utils/order-progress.util';

const at = (iso: string): Date => new Date(iso);

const base = (overrides: Partial<ProgressInput> = {}): ProgressInput => ({
  orderStatus: OrderStatus.CONFIRMED,
  placedAt: at('2026-12-01T09:00:00Z'),
  storeName: 'SS Store',
  history: [{ status: OrderStatus.CONFIRMED, createdAt: at('2026-12-01T10:00:00Z') }],
  items: [],
  lineEvents: [],
  vendorNames: new Map(),
  shipments: [],
  ...overrides,
});

describe('buildOrderProgress', () => {
  it('marks placed as done and the next step as upcoming for a confirmed order', () => {
    const progress = buildOrderProgress(base());
    const byStatus = Object.fromEntries(progress.steps.map((s) => [s.status, s]));
    expect(byStatus.pending).toMatchObject({ state: 'done', at: at('2026-12-01T09:00:00Z') });
    expect(byStatus.confirmed).toMatchObject({ state: 'current', at: at('2026-12-01T10:00:00Z') });
    expect(byStatus.processing).toMatchObject({ state: 'upcoming', at: null });
    expect(byStatus.delivered).toMatchObject({ state: 'upcoming', at: null });
    expect(progress.ended).toBeNull();
  });

  it('uses the first time a step was reached, not a later repeat', () => {
    const progress = buildOrderProgress(
      base({
        orderStatus: OrderStatus.SHIPPED,
        history: [
          { status: OrderStatus.SHIPPED, createdAt: at('2026-12-03T08:00:00Z') },
          { status: OrderStatus.SHIPPED, createdAt: at('2026-12-02T08:00:00Z') },
        ],
      }),
    );
    expect(progress.steps.find((s) => s.status === OrderStatus.SHIPPED)?.at).toEqual(
      at('2026-12-02T08:00:00Z'),
    );
  });

  it('shows a cancelled order as an ended branch, with the step reached before it', () => {
    const progress = buildOrderProgress(
      base({
        orderStatus: OrderStatus.CANCELLED,
        history: [
          { status: OrderStatus.CONFIRMED, createdAt: at('2026-12-01T10:00:00Z') },
          { status: OrderStatus.CANCELLED, createdAt: at('2026-12-01T11:00:00Z') },
        ],
      }),
    );
    expect(progress.ended).toEqual({ status: OrderStatus.CANCELLED, at: at('2026-12-01T11:00:00Z') });
    expect(progress.steps.find((s) => s.status === OrderStatus.CONFIRMED)?.state).toBe('current');
  });

  it('keeps each vendor and the store separate, with their own line progress', () => {
    const progress = buildOrderProgress(
      base({
        orderStatus: OrderStatus.PROCESSING,
        items: [
          {
            id: 'line-a',
            productName: 'Tee',
            quantity: 1,
            vendorId: 'vendor-a',
            fulfillmentStatus: OrderItemFulfillmentStatus.PACKED,
            vendorAcceptedAt: at('2026-12-01T10:05:00Z'),
          },
          {
            id: 'line-b',
            productName: 'Mug',
            quantity: 2,
            vendorId: 'vendor-b',
            fulfillmentStatus: OrderItemFulfillmentStatus.PENDING,
            vendorAcceptedAt: null,
          },
          {
            id: 'line-s',
            productName: 'Card',
            quantity: 1,
            vendorId: null,
            fulfillmentStatus: OrderItemFulfillmentStatus.SHIPPED,
            vendorAcceptedAt: null,
          },
        ],
        lineEvents: [
          { orderItemId: 'line-a', status: OrderItemFulfillmentStatus.PACKED, createdAt: at('2026-12-01T12:00:00Z') },
        ],
        vendorNames: new Map([
          ['vendor-a', 'Alpha Wear'],
          ['vendor-b', 'Beta Goods'],
        ]),
      }),
    );

    expect(progress.groups.map((g) => g.name)).toEqual(['SS Store', 'Alpha Wear', 'Beta Goods']);
    const alpha = progress.groups.find((g) => g.name === 'Alpha Wear');
    expect(alpha?.acceptedAt).toEqual(at('2026-12-01T10:05:00Z'));
    expect(alpha?.lines[0]).toMatchObject({
      fulfillmentStatus: OrderItemFulfillmentStatus.PACKED,
      packedAt: at('2026-12-01T12:00:00Z'),
      shippedAt: null,
    });
    const beta = progress.groups.find((g) => g.name === 'Beta Goods');
    expect(beta?.lines[0].fulfillmentStatus).toBe(OrderItemFulfillmentStatus.PENDING);
    expect(beta?.acceptedAt).toBeNull();
  });

  it('attaches courier and tracking details to the seller they belong to', () => {
    const progress = buildOrderProgress(
      base({
        items: [
          {
            id: 'line-a',
            productName: 'Tee',
            quantity: 1,
            vendorId: 'vendor-a',
            fulfillmentStatus: OrderItemFulfillmentStatus.SHIPPED,
            vendorAcceptedAt: null,
          },
        ],
        vendorNames: new Map([['vendor-a', 'Alpha Wear']]),
        shipments: [
          {
            vendorId: 'vendor-a',
            shipmentNumber: 'SH-1',
            courierName: 'Leopards',
            trackingNumber: 'LX-123',
            status: 'in_transit',
          },
        ],
      }),
    );
    const alpha = progress.groups.find((g) => g.name === 'Alpha Wear');
    expect(alpha?.shipments).toEqual([
      { shipmentNumber: 'SH-1', courierName: 'Leopards', trackingNumber: 'LX-123', status: 'in_transit' },
    ]);
  });
});
