/** Who the ticket is about, so the right team sees it first. */
export enum SupportCategory {
  STUDENT = 'student_support',
  PARENT = 'parent_support',
  SCHOOL = 'school_support',
  VENDOR = 'vendor_support',
  MERCHANT = 'merchant_support',
  WHOLESALE_BUYER = 'wholesale_buyer_support',
  FRANCHISE = 'franchise_support',
  REGIONAL = 'regional_support',
  ORDER = 'order_complaint',
  DELIVERY = 'delivery_complaint',
  PAYMENT = 'payment_complaint',
  CARD = 'card_complaint',
  TECHNICAL = 'technical_complaint',
}

export enum SupportPriority {
  LOW = 'low',
  NORMAL = 'normal',
  HIGH = 'high',
  URGENT = 'urgent',
}

export enum SupportStatus {
  OPEN = 'open',
  IN_PROGRESS = 'in_progress',
  WAITING_CUSTOMER = 'waiting_customer',
  RESOLVED = 'resolved',
  CLOSED = 'closed',
}

/** Priorities a requester may choose. Staff can set any priority, including urgent. */
export const REQUESTER_PRIORITIES: readonly SupportPriority[] = [
  SupportPriority.LOW,
  SupportPriority.NORMAL,
];
