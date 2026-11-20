import {
  ALLOWED_SHIPMENT_TRANSITIONS,
  ShipmentStatus,
} from '@/modules/courier/enums/shipment-status.enum';

/** Money is handled in whole paisa so that splits and allocations add up exactly. */
const toPaisa = (amount: number): number => Math.round(amount * 100);
const fromPaisa = (paisa: number): number => paisa / 100;

export const canMoveShipment = (from: ShipmentStatus, to: ShipmentStatus): boolean =>
  ALLOWED_SHIPMENT_TRANSITIONS[from].includes(to);

/**
 * Splits an order's COD total across its shipment groups in proportion to each group's line value.
 * Rounding is settled with the largest-remainder method, so the parts always add up to the total.
 */
export const splitCodAmount = (total: number, groupValues: readonly number[]): number[] => {
  if (groupValues.length === 0) return [];
  const totalPaisa = toPaisa(total);
  const valuePaisa = groupValues.map((value) => toPaisa(value));
  const valueSum = valuePaisa.reduce((sum, value) => sum + value, 0);
  if (valueSum <= 0) {
    // No value to weigh by: give everything to the first group.
    return groupValues.map((_, index) => (index === 0 ? fromPaisa(totalPaisa) : 0));
  }

  const exact = valuePaisa.map((value) => (totalPaisa * value) / valueSum);
  const floors = exact.map((value) => Math.floor(value));
  let remainder = totalPaisa - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const entry of order) {
    if (remainder <= 0) break;
    floors[entry.index] += 1;
    remainder -= 1;
  }
  return floors.map(fromPaisa);
};

/**
 * Allocates a remittance to delivered shipments, oldest first, never beyond what each still owes.
 * Returns the allocations and any part of the amount that could not be placed.
 */
export const allocateCodFifo = (
  shipments: readonly { id: string; outstanding: number }[],
  amount: number,
): { allocations: { shipmentId: string; amount: number }[]; unallocated: number } => {
  let remaining = toPaisa(amount);
  const allocations: { shipmentId: string; amount: number }[] = [];
  for (const shipment of shipments) {
    if (remaining <= 0) break;
    const owed = toPaisa(shipment.outstanding);
    if (owed <= 0) continue;
    const take = Math.min(owed, remaining);
    allocations.push({ shipmentId: shipment.id, amount: fromPaisa(take) });
    remaining -= take;
  }
  return { allocations, unallocated: fromPaisa(remaining) };
};

/** The shipment group a line belongs to: its vendor branch, or null for the store's own lines. */
export const groupOf = (branchId: string | null | undefined): string => branchId ?? 'store';

/**
 * True when every group of an order's lines has a delivered shipment. A group with lines and no delivered
 * shipment means part of the order is still on its way.
 */
export const allGroupsDelivered = (
  lineBranchIds: readonly (string | null)[],
  deliveredBranchIds: readonly (string | null)[],
): boolean => {
  if (lineBranchIds.length === 0) return false;
  const delivered = new Set(deliveredBranchIds.map(groupOf));
  return lineBranchIds.every((branchId) => delivered.has(groupOf(branchId)));
};
