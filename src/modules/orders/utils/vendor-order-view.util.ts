import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import {
  BranchRef,
  VendorOrderLine,
} from '@/modules/orders/interfaces/vendor-order-view.interface';

/** Rounds to money precision, so sums of line totals do not carry float noise. */
const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/**
 * The lines of one order that belong to this vendor. When a branch is given, only that branch's lines
 * are returned, so a branch view never shows another branch's stock or money.
 */
export const vendorLinesOf = (
  items: readonly OrderItem[],
  vendorId: string,
  branchId: string | null,
): OrderItem[] =>
  items.filter(
    (item) => item.vendorId === vendorId && (branchId === null || item.branchId === branchId),
  );

/** Converts a stored line to the vendor view, keeping only the branch's id and name. */
export const toVendorLine = (item: OrderItem): VendorOrderLine => {
  const fields: Record<string, unknown> = { ...item };
  delete fields.order;
  delete fields.branch;
  const branch = item.branch;
  return {
    ...(fields as Omit<VendorOrderLine, 'branch'>),
    branch: branch ? { id: branch.id, name: branch.name } : null,
  };
};

/** The distinct branches behind a set of lines, ordered by name, so each order lists its sources once. */
export const branchesOf = (lines: readonly VendorOrderLine[]): BranchRef[] => {
  const byId = new Map<string, BranchRef>();
  for (const line of lines) {
    if (line.branch) byId.set(line.branch.id, line.branch);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/** Item count and money for the vendor's own lines. Quantities are summed; money is rounded once. */
export const summariseLines = (
  lines: readonly Pick<OrderItem, 'quantity' | 'lineTotal'>[],
): { vendorItemCount: number; vendorSubtotal: number } => ({
  vendorItemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
  vendorSubtotal: roundMoney(lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)),
});
