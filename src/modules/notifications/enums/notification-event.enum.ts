/** Events that send a notification. Stored with each outbox row, so keep values stable. */
export enum NotificationEvent {
  REGISTRATION = 'registration',
  CARD_ACTIVATION = 'card_activation',
  CARD_ALREADY_ACTIVE = 'card_already_active',
  ORDER_CONFIRMATION = 'order_confirmation',
  ORDER_ACCEPTED = 'order_accepted',
  ORDER_DISPATCHED = 'order_dispatched',
  ORDER_DELIVERED = 'order_delivered',
  ORDER_CANCELLED = 'order_cancelled',
  VENDOR_ORDER_RECEIVED = 'vendor_order_received',
  REFUND_APPROVED = 'refund_approved',
  REFUND_PROCESSED = 'refund_processed',
  SECURITY_ALERT = 'security_alert',
}
