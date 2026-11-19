/**
 * What a staff member may do on the admin side. Super admins hold every permission implicitly.
 * Only permissions that are actually enforced by the server are listed here.
 */
export enum Permission {
  /** Create and manage the store's own products, stock, and approve vendor products. */
  PRODUCTS = 'products',
  /** View every order and move it through fulfilment, including returns. */
  ORDERS = 'orders',
  /** Review vendor applications and change vendor status. */
  VENDORS = 'vendors',
  /** Answer and resolve support tickets, and assign them to the support team. */
  SUPPORT = 'support',
}

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);
