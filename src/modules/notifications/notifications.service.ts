import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Configuration } from '@/config/configuration';
import { NotificationChannel } from '@/modules/notifications/enums/notification-channel.enum';
import { NotificationEvent } from '@/modules/notifications/enums/notification-event.enum';
import {
  NOTIFICATION_PROVIDER,
  NotificationProvider,
} from '@/modules/notifications/interfaces/notification-provider.interface';
import {
  EmailBrand,
  EmailDocument,
  EmailItemRow,
  firstNameOf,
  formatOptions,
  renderEmail,
} from '@/modules/notifications/notification-email';
import { emailTemplates, OrderEmailData } from '@/modules/notifications/notification-templates';

/** A failed send is retried by the scheduler; after this many failures the row is marked failed. */
export const MAX_NOTIFICATION_ATTEMPTS = 5;
/** Sent right after a request's commit, so most emails leave without waiting for the scheduler. */
const INLINE_BATCH = 10;

interface OutboxRow {
  id: string;
  recipient: string;
  event: NotificationEvent;
  subject: string;
  body: string;
  html: string;
  attempts: number;
}

interface EmailTarget {
  userId?: string;
  email: string;
  fullName: string | null;
  isEmailVerified: boolean;
}

/**
 * Email notifications through an outbox. Each event is queued with a dedupe key, so a retry or a
 * double-click cannot send it twice. Methods here are called only after the change they announce has
 * committed, and they never throw: a failed email must not fail an order, refund or card activation.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(NOTIFICATION_PROVIDER) private readonly provider: NotificationProvider,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  // ---- Customer and vendor events -------------------------------------------------------------

  orderPlaced(orderId: string): Promise<void> {
    return this.guarded('order_placed', orderId, async () => {
      const target = await this.customerForOrder(orderId);
      if (!target) return;
      const order = await this.orderSummary(orderId);
      await this.queue(`order:${orderId}:${NotificationEvent.ORDER_CONFIRMATION}`, target, NotificationEvent.ORDER_CONFIRMATION, emailTemplates.orderPlaced(order));
    });
  }

  vendorOrderReceived(orderId: string, vendorId: string): Promise<void> {
    return this.guarded('vendor_order_received', orderId, async () => {
      const target = await this.vendorUser(vendorId);
      if (!target) return;
      const order = await this.orderSummary(orderId, vendorId);
      await this.queue(`order:${orderId}:vendor:${vendorId}:${NotificationEvent.VENDOR_ORDER_RECEIVED}`, target, NotificationEvent.VENDOR_ORDER_RECEIVED, emailTemplates.vendorOrderReceived(order));
    });
  }

  orderAcceptedByVendor(orderId: string, vendorId: string): Promise<void> {
    return this.guarded('order_accepted', orderId, async () => {
      const target = await this.customerForOrder(orderId);
      if (!target) return;
      const order = await this.orderSummary(orderId, vendorId);
      await this.queue(`order:${orderId}:vendor:${vendorId}:${NotificationEvent.ORDER_ACCEPTED}`, target, NotificationEvent.ORDER_ACCEPTED, emailTemplates.orderAccepted(order));
    });
  }

  orderDispatched(orderId: string): Promise<void> {
    return this.customerOrderEvent(orderId, NotificationEvent.ORDER_DISPATCHED, emailTemplates.orderDispatched);
  }

  orderDelivered(orderId: string): Promise<void> {
    return this.customerOrderEvent(orderId, NotificationEvent.ORDER_DELIVERED, emailTemplates.orderDelivered);
  }

  orderCancelled(orderId: string): Promise<void> {
    return this.customerOrderEvent(orderId, NotificationEvent.ORDER_CANCELLED, emailTemplates.orderCancelled);
  }

  refundApproved(refundId: string): Promise<void> {
    return this.guarded('refund_approved', refundId, async () => {
      const row = await this.refundRow(refundId);
      if (!row) return;
      await this.queue(`refund:${refundId}:${NotificationEvent.REFUND_APPROVED}`, row.target, NotificationEvent.REFUND_APPROVED, emailTemplates.refundApproved(row.orderNumber, row.amount));
    });
  }

  refundPaid(refundId: string): Promise<void> {
    return this.guarded('refund_paid', refundId, async () => {
      const row = await this.refundRow(refundId);
      if (!row) return;
      await this.queue(`refund:${refundId}:${NotificationEvent.REFUND_PROCESSED}`, row.target, NotificationEvent.REFUND_PROCESSED, emailTemplates.refundPaid(row.orderNumber, row.amount));
    });
  }

  cardActivated(userId: string, cardNumber: string): Promise<void> {
    return this.guarded('card_activation', userId, async () => {
      const target = await this.userById(userId);
      if (!target) return;
      const masked = cardNumber.slice(-4);
      await this.queue(`card:${cardNumber}:${NotificationEvent.CARD_ACTIVATION}`, target, NotificationEvent.CARD_ACTIVATION, emailTemplates.cardActivated(masked));
    });
  }

  /**
   * Sent when a holder runs activation for a card that is already active on
   * their account. A distinct event key from CARD_ACTIVATION so it is never
   * suppressed by the dedupe on the original activation email.
   */
  cardAlreadyActive(userId: string, cardNumber: string): Promise<void> {
    return this.guarded('card_already_active', userId, async () => {
      const target = await this.userById(userId);
      if (!target) return;
      const masked = cardNumber.slice(-4);
      await this.queue(`card:${cardNumber}:${NotificationEvent.CARD_ALREADY_ACTIVE}`, target, NotificationEvent.CARD_ALREADY_ACTIVE, emailTemplates.cardAlreadyActive(masked));
    });
  }

  // ---- Outbox ---------------------------------------------------------------------------------

  /** Sends a small batch right after a commit. Never throws. Rows left pending are retried by the scheduler. */
  async sendAfterCommit(): Promise<void> {
    try {
      await this.dispatchPending(INLINE_BATCH);
    } catch (error) {
      this.logger.warn(`Inline notification dispatch failed: ${errorLabel(error)}`);
    }
  }

  /**
   * Sends up to `limit` pending emails, oldest first. A failure stays pending until the attempt limit,
   * then the row is marked failed. Error text is never logged, since SMTP replies can echo addresses.
   */
  async dispatchPending(limit = 50): Promise<{ sent: number; failed: number }> {
    const rows: OutboxRow[] = await this.dataSource.query(
      `SELECT id, recipient, event, subject, body, html, attempts
         FROM notification_outbox
        WHERE status = 'pending'
        ORDER BY created_at
        LIMIT $1`,
      [limit],
    );

    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await this.provider.send({
          channel: NotificationChannel.EMAIL,
          recipient: row.recipient,
          event: row.event,
          subject: row.subject,
          body: row.body,
          html: row.html,
        });
        await this.dataSource.query(
          `UPDATE notification_outbox
              SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL
            WHERE id = $1`,
          [row.id],
        );
        sent += 1;
      } catch (error) {
        const label = errorLabel(error);
        await this.dataSource.query(
          `UPDATE notification_outbox
              SET attempts = attempts + 1,
                  status = CASE WHEN attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END,
                  last_error = $3
            WHERE id = $1`,
          [row.id, MAX_NOTIFICATION_ATTEMPTS, label],
        );
        failed += 1;
        this.logger.warn(`Email ${row.event} (outbox ${row.id}) failed: ${label}`);
      }
    }
    return { sent, failed };
  }

  // ---- Internals ------------------------------------------------------------------------------

  private async customerOrderEvent(
    orderId: string,
    event: NotificationEvent,
    template: (order: OrderEmailData) => EmailDocument,
  ): Promise<void> {
    return this.guarded(event, orderId, async () => {
      const target = await this.customerForOrder(orderId);
      if (!target) return;
      const order = await this.orderSummary(orderId);
      await this.queue(`order:${orderId}:${event}`, target, event, template(order));
    });
  }

  /** Runs one event's queueing, then sends a batch. Any failure is logged with the event and id only. */
  private async guarded(event: string, id: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
      await this.sendAfterCommit();
    } catch (error) {
      this.logger.warn(`Notification ${event} for ${id} was not queued: ${errorLabel(error)}`);
    }
  }

  /**
   * Renders one email with the recipient's first name and the brand, then queues it. A recipient who
   * has not verified their address gets nothing, and a repeated key is ignored by the unique index.
   */
  private async queue(
    dedupeKey: string,
    target: EmailTarget,
    event: NotificationEvent,
    document: EmailDocument,
  ): Promise<void> {
    if (!target.isEmailVerified || !target.email) return;
    const rendered = renderEmail(document, {
      brand: this.brand(),
      firstName: firstNameOf(target.fullName),
      sentAt: new Date(),
    });
    await this.dataSource.query(
      `INSERT INTO notification_outbox (dedupe_key, recipient, event, subject, body, html)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [dedupeKey, target.email, event, rendered.subject, rendered.body, rendered.html],
    );
  }

  private brand(): EmailBrand {
    return this.config.get('brand', { infer: true });
  }

  private async customerForOrder(orderId: string): Promise<EmailTarget | null> {
    const rows: { user_id: string; email: string; full_name: string | null; is_email_verified: boolean }[] =
      await this.dataSource.query(
        `SELECT u.id AS user_id, u.email, u.full_name, u.is_email_verified
           FROM orders o JOIN users u ON u.id = o.user_id
          WHERE o.id = $1`,
        [orderId],
      );
    const row = rows[0];
    return row
      ? { userId: row.user_id, email: row.email, fullName: row.full_name ?? null, isEmailVerified: row.is_email_verified }
      : null;
  }

  private async vendorUser(vendorId: string): Promise<EmailTarget | null> {
    const rows: { email: string; full_name: string | null; is_email_verified: boolean }[] = await this.dataSource.query(
      `SELECT u.email, u.full_name, u.is_email_verified
         FROM vendors v JOIN users u ON u.id = v.user_id
        WHERE v.id = $1`,
      [vendorId],
    );
    const row = rows[0];
    return row
      ? { email: row.email, fullName: row.full_name ?? null, isEmailVerified: row.is_email_verified }
      : null;
  }

  private async userById(userId: string): Promise<EmailTarget | null> {
    const rows: { email: string; full_name: string | null; is_email_verified: boolean }[] = await this.dataSource.query(
      `SELECT email, full_name, is_email_verified FROM users WHERE id = $1`,
      [userId],
    );
    const row = rows[0];
    return row
      ? { userId, email: row.email, fullName: row.full_name ?? null, isEmailVerified: row.is_email_verified }
      : null;
  }

  /**
   * Order number, total and line items for an email. With a vendor id, only that vendor's lines are
   * returned, so a seller's email never lists another seller's items.
   */
  private async orderSummary(orderId: string, vendorId?: string): Promise<OrderEmailData> {
    const orderRows: { order_number: string; total_amount: string }[] = await this.dataSource.query(
      `SELECT order_number, total_amount FROM orders WHERE id = $1`,
      [orderId],
    );
    const itemRows: {
      product_name: string;
      variant_attributes: Record<string, unknown> | null;
      quantity: number;
      line_total: string;
    }[] = await this.dataSource.query(
      `SELECT product_name, variant_attributes, quantity, line_total
         FROM order_items
        WHERE order_id = $1 AND ($2::uuid IS NULL OR vendor_id = $2::uuid)
        ORDER BY product_name`,
      [orderId, vendorId ?? null],
    );
    const items: EmailItemRow[] = itemRows.map((row) => ({
      name: String(row.product_name),
      options: formatOptions(row.variant_attributes),
      quantity: Number(row.quantity),
      amount: Number(row.line_total),
    }));
    return {
      orderNumber: orderRows[0]?.order_number ?? '',
      total: Number(orderRows[0]?.total_amount ?? 0),
      items,
    };
  }

  /** Refunds on retail orders only. Wholesale refunds have no customer email yet. */
  private async refundRow(
    refundId: string,
  ): Promise<{ target: EmailTarget; orderNumber: string; amount: number } | null> {
    const rows: {
      amount: string;
      order_number: string;
      user_id: string;
      email: string;
      full_name: string | null;
      is_email_verified: boolean;
    }[] = await this.dataSource.query(
      `SELECT r.amount, o.order_number, u.id AS user_id, u.email, u.full_name, u.is_email_verified
         FROM refunds r
         JOIN orders o ON o.id = r.order_id AND r.order_channel = 'retail'
         JOIN users u ON u.id = o.user_id
        WHERE r.id = $1`,
      [refundId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      target: {
        userId: row.user_id,
        email: row.email,
        fullName: row.full_name ?? null,
        isEmailVerified: row.is_email_verified,
      },
      orderNumber: row.order_number,
      amount: Number(row.amount),
    };
  }
}

/** Error class only: messages can echo addresses or account details. */
function errorLabel(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}
