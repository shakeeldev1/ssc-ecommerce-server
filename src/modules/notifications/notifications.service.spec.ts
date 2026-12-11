import { NotificationEvent } from '@/modules/notifications/enums/notification-event.enum';
import { NotificationProvider } from '@/modules/notifications/interfaces/notification-provider.interface';
import { MAX_NOTIFICATION_ATTEMPTS, NotificationsService } from '@/modules/notifications/notifications.service';

type Row = Record<string, unknown>;

/** Routes each SQL statement to canned rows. The first matching pattern wins. */
const fakeDb = (routes: [RegExp, Row[]][]) => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const hit = routes.find(([pattern]) => pattern.test(sql));
    return hit ? hit[1] : [];
  });
  return { query, calls };
};

const customer = (verified = true): Row => ({
  user_id: 'u1',
  email: 'buyer@example.com',
  is_email_verified: verified,
});

const BRAND = {
  storeName: 'SS Store',
  frontendUrl: 'https://store.example.com',
  supportEmail: 'help@example.com',
  supportAddress: '',
};

const outboxRow = (overrides: Row = {}): Row => ({
  id: 'out-1',
  recipient: 'buyer@example.com',
  event: NotificationEvent.ORDER_DISPATCHED,
  subject: 'Order ORD-1 has been dispatched',
  body: 'Your order ORD-1 is on its way.',
  html: '<p>Your order ORD-1 is on its way.</p>',
  attempts: 0,
  ...overrides,
});

const build = (routes: [RegExp, Row[]][], send = vi.fn().mockResolvedValue(undefined)) => {
  const db = fakeDb(routes);
  const provider = { send } as unknown as NotificationProvider;
  const config = { get: vi.fn(() => BRAND) } as never;
  const service = new NotificationsService(db as never, provider, config);
  return { service, db, send };
};

const orderRoutes: [RegExp, Row[]][] = [
  [/FROM orders o JOIN users u/, [customer()]],
  [/SELECT order_number, total_amount/, [{ order_number: 'ORD-1', total_amount: '500.00' }]],
  [/SELECT id, recipient, event/, [outboxRow()]],
];

const insertCalls = (calls: { sql: string; params: unknown[] }[]) =>
  calls.filter((c) => c.sql.includes('INSERT INTO notification_outbox'));

describe('NotificationsService', () => {
  it('queues one email for a verified customer and sends it exactly once', async () => {
    const { service, db, send } = build(orderRoutes);

    await service.orderDispatched('order-1');

    expect(insertCalls(db.calls)).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].recipient).toBe('buyer@example.com');
    expect(send.mock.calls[0][0].subject).toContain('ORD-1');
  });

  it('sends nothing to a customer whose email is not verified', async () => {
    const { service, db, send } = build([[/FROM orders o JOIN users u/, [customer(false)]]]);

    await service.orderDispatched('order-1');

    expect(insertCalls(db.calls)).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('uses one dedupe key per order and event, so a repeated call cannot queue twice', async () => {
    const { service, db } = build(orderRoutes);

    await service.orderDispatched('order-1');
    await service.orderDispatched('order-1');

    const keys = insertCalls(db.calls).map((c) => c.params[0]);
    expect(keys).toEqual([
      `order:order-1:${NotificationEvent.ORDER_DISPATCHED}`,
      `order:order-1:${NotificationEvent.ORDER_DISPATCHED}`,
    ]);
    expect(db.calls.find((c) => c.sql.includes('INSERT'))?.sql).toContain('ON CONFLICT (dedupe_key) DO NOTHING');
  });

  it('keeps vendor acceptance per vendor, so two vendors each send their own email', async () => {
    const { service, db } = build(orderRoutes);

    await service.orderAcceptedByVendor('order-1', 'vendor-a');
    await service.orderAcceptedByVendor('order-1', 'vendor-b');

    const keys = insertCalls(db.calls).map((c) => c.params[0]);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('never throws when the provider fails, and leaves the row pending for retry', async () => {
    const send = vi.fn().mockRejectedValue(new Error('SMTP send failed: ETIMEDOUT'));
    const { service, db } = build(orderRoutes, send);

    await expect(service.orderDispatched('order-1')).resolves.toBeUndefined();

    const update = db.calls.find((c) => c.sql.includes('attempts = attempts + 1') && c.sql.includes('CASE'));
    expect(update).toBeDefined();
    expect(update?.params[2]).toBe('Error');
  });

  it('never stores the provider error message, since SMTP replies can echo addresses', async () => {
    const send = vi.fn().mockRejectedValue(new Error('550 buyer@example.com mailbox unknown'));
    const { service, db } = build(orderRoutes, send);

    await service.orderDispatched('order-1');

    const stored = db.calls.flatMap((c) => c.params).map(String).join(' ');
    expect(stored).not.toContain('buyer@example.com mailbox unknown');
  });

  it('marks a row failed once it reaches the attempt limit', async () => {
    const send = vi.fn().mockRejectedValue(new Error('down'));
    const { service, db } = build(
      [[/SELECT id, recipient, event/, [outboxRow({ attempts: MAX_NOTIFICATION_ATTEMPTS - 1 })]], ...orderRoutes.slice(0, 2)],
      send,
    );

    await service.dispatchPending(10);

    const update = db.calls.find((c) => c.sql.includes('CASE'));
    expect(update?.params[1]).toBe(MAX_NOTIFICATION_ATTEMPTS);
  });

  it('a database error while queueing is logged and never reaches the caller', async () => {
    const db = { query: vi.fn().mockRejectedValue(new Error('connection reset')) };
    const service = new NotificationsService(db as never, { send: vi.fn() } as never, { get: () => BRAND } as never);

    await expect(service.orderCancelled('order-1')).resolves.toBeUndefined();
  });

  it('masks the card number in the activation email', async () => {
    const { service, db } = build([
      [/FROM users WHERE|SELECT email, is_email_verified FROM users/, [{ email: 'holder@example.com', is_email_verified: true }]],
      [/SELECT id, recipient, event/, []],
    ]);

    await service.cardActivated('u1', 'SSC-20260001234567');

    const insert = insertCalls(db.calls)[0];
    expect(String(insert.params[4])).toContain('4567');
    expect(String(insert.params[4])).not.toContain('SSC-20260001234567');
    expect(String(insert.params[3])).not.toContain('SSC-20260001234567');
  });

  it('refund approval and payment each queue one email, on the refund dedupe key', async () => {
    const refundRow = {
      amount: '1200.00',
      order_number: 'ORD-9',
      user_id: 'u1',
      email: 'buyer@example.com',
      is_email_verified: true,
    };
    const { service, db } = build([
      [/FROM refunds r/, [refundRow]],
      [/SELECT id, recipient, event/, []],
    ]);

    await service.refundApproved('refund-1');
    await service.refundPaid('refund-1');

    const keys = insertCalls(db.calls).map((c) => c.params[0]);
    expect(keys).toEqual([
      `refund:refund-1:${NotificationEvent.REFUND_APPROVED}`,
      `refund:refund-1:${NotificationEvent.REFUND_PROCESSED}`,
    ]);
  });
});
