import { EmailDocument, EmailItemRow, formatPkr } from '@/modules/notifications/notification-email';

/**
 * Content for each notification email. Pure: no database, no clock, no config. The service fills in
 * the recipient's name, the brand and the send time when it renders. Only order numbers, amounts,
 * item names and the masked card tail appear here. Email addresses and full card numbers never do.
 */

export interface OrderEmailData {
  orderNumber: string;
  /** Lines to show. For seller-specific emails this is only that seller's lines. */
  items: EmailItemRow[];
  /** Order total. Used for customer emails that show the whole order. */
  total: number;
}

const subtotal = (items: EmailItemRow[]): number => items.reduce((sum, item) => sum + item.amount, 0);

const ORDERS_PATH = '/customer/orders';
const VENDOR_ORDERS_PATH = '/vendor/orders';

export const emailTemplates = {
  orderPlaced: (order: OrderEmailData): EmailDocument => ({
    subject: `Your order ${order.orderNumber} has been placed`,
    preheader: `We received order ${order.orderNumber}. Total ${formatPkr(order.total)}.`,
    title: 'Order placed',
    paragraphs: [
      `Thank you for shopping with SS Store. We have received your order ${order.orderNumber}.`,
      'We will email you again when each seller confirms the order and when it ships.',
    ],
    items: order.items,
    total: { label: 'Total', amount: order.total },
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  vendorOrderReceived: (order: OrderEmailData): EmailDocument => ({
    subject: `New order ${order.orderNumber}`,
    preheader: `You have a new order ${order.orderNumber} to accept and prepare.`,
    title: 'New order received',
    paragraphs: [
      `You have a new order ${order.orderNumber}.`,
      'Sign in to your vendor dashboard to accept it and prepare it for dispatch.',
    ],
    items: order.items,
    total: { label: 'Subtotal', amount: subtotal(order.items) },
    cta: { label: 'Open vendor dashboard', path: VENDOR_ORDERS_PATH },
  }),

  orderAccepted: (order: OrderEmailData): EmailDocument => ({
    subject: `A seller confirmed part of order ${order.orderNumber}`,
    preheader: `A seller has confirmed their items in order ${order.orderNumber}.`,
    title: 'Seller confirmed your items',
    paragraphs: [
      `A seller has confirmed their items in order ${order.orderNumber}.`,
      'Your order will ship once every seller has confirmed.',
    ],
    items: order.items,
    total: { label: 'Subtotal for this seller', amount: subtotal(order.items) },
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  orderDispatched: (order: OrderEmailData): EmailDocument => ({
    subject: `Order ${order.orderNumber} has been dispatched`,
    preheader: `Order ${order.orderNumber} is on its way to you.`,
    title: 'Your order is on its way',
    paragraphs: [`Order ${order.orderNumber} has been dispatched and is on its way to you.`],
    items: order.items,
    total: { label: 'Total', amount: order.total },
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  orderDelivered: (order: OrderEmailData): EmailDocument => ({
    subject: `Order ${order.orderNumber} has been delivered`,
    preheader: `Order ${order.orderNumber} has been delivered.`,
    title: 'Your order has been delivered',
    paragraphs: [
      `Order ${order.orderNumber} has been delivered. Thank you for shopping with SS Store.`,
    ],
    items: order.items,
    total: { label: 'Total', amount: order.total },
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  orderCancelled: (order: OrderEmailData): EmailDocument => ({
    subject: `Order ${order.orderNumber} was cancelled`,
    preheader: `Order ${order.orderNumber} has been cancelled.`,
    title: 'Order cancelled',
    paragraphs: [
      `Your order ${order.orderNumber} has been cancelled.`,
      'If you paid, your refund will follow the usual refund process.',
    ],
    items: order.items,
    total: { label: 'Total', amount: order.total },
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  refundApproved: (orderNumber: string, amount: number): EmailDocument => ({
    subject: `Refund approved for order ${orderNumber}`,
    preheader: `Your refund of ${formatPkr(amount)} has been approved.`,
    title: 'Refund approved',
    paragraphs: [
      `Your refund of ${formatPkr(amount)} for order ${orderNumber} has been approved and will be paid by bank transfer.`,
    ],
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  refundPaid: (orderNumber: string, amount: number): EmailDocument => ({
    subject: `Refund paid for order ${orderNumber}`,
    preheader: `Your refund of ${formatPkr(amount)} has been paid.`,
    title: 'Refund paid',
    paragraphs: [
      `Your refund of ${formatPkr(amount)} for order ${orderNumber} has been paid by bank transfer.`,
    ],
    cta: { label: 'View your orders', path: ORDERS_PATH },
  }),

  cardActivated: (maskedCardNumber: string): EmailDocument => ({
    subject: 'Your Student Smart Card is active',
    preheader: `Your Student Smart Card ending ${maskedCardNumber} is now active.`,
    title: 'Your card is active',
    paragraphs: [
      `Your Student Smart Card ending ${maskedCardNumber} is now active. Enjoy your student benefits!`,
    ],
  }),

  cardAlreadyActive: (maskedCardNumber: string): EmailDocument => ({
    subject: 'Your Student Smart Card is already active',
    preheader: `Your Student Smart Card ending ${maskedCardNumber} is already active \u2014 nothing more to do.`,
    title: 'Your card is already active',
    paragraphs: [
      `Good news \u2014 your Student Smart Card ending ${maskedCardNumber} is already active, so there is nothing more to activate.`,
      'You can sign in any time to view your digital card and QR code, and your cardholder pricing applies automatically at checkout.',
    ],
    cta: { label: 'View your Smart Card', path: '/customer/smart-card' },
  }),
};
