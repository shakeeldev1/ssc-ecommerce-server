export enum PaymentMethod {
  CASH_ON_DELIVERY = 'cod',
  /** Stands in for a real payment gateway until Phase 8 wires one in  always "succeeds". */
  ONLINE_STUB = 'online_stub',
}

/**
 * Payment methods customers may choose at checkout. The launch runs cash on delivery only. Add a method
 * here when it is ready to take real money (for example a gateway), and not before.
 */
export const ACCEPTED_PAYMENT_METHODS: readonly PaymentMethod[] = [PaymentMethod.CASH_ON_DELIVERY];
