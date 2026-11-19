/**
 * Pure discount logic for admin-run offers. No database access, so the rules can
 * be tested on their own.
 *
 * Rules (agreed 2026-11-18):
 *  1. Only card-discount-eligible lines take part.
 *  2. Percentage offers are chosen item by item: each item gets the best
 *     percentage offer that covers it.
 *  3. A fixed offer takes a flat amount off once per order, capped at the
 *     eligible subtotal it covers.
 *  4. The customer gets the larger of (a) all item percentage discounts and
 *     (b) the single best fixed offer. Never both.
 *  5. Each offer's own cap (per order) and remaining budget limit what it gives.
 *  6. Ties go to the higher priority (offers are considered in priority order,
 *     and a later offer must be strictly better to replace an earlier one).
 */

export interface EngineLine {
  /** unitPrice × quantity, for an eligible line. */
  lineTotal: number;
  categoryId: string | null;
}

export interface EngineOffer {
  campaignId: string;
  name: string;
  discountType: 'percent' | 'fixed';
  /** Percent (0–100) for a percentage offer; PKR for a fixed offer. */
  value: number;
  maxDiscountPerOrder: number | null;
  /** Money this offer may still give away; null = no budget. */
  budgetRemaining: number | null;
  priority: number;
  productScope: 'all_eligible' | 'category';
  categoryId: string | null;
}

export interface EngineAppliedOffer {
  campaignId: string;
  name: string;
  discountType: 'percent' | 'fixed';
  value: number;
  amount: number;
}

export interface EngineResult {
  discountAmount: number;
  applied: EngineAppliedOffer[];
}

export const roundMoney = (value: number): number => Math.round(value * 100) / 100;

function inScope(offer: EngineOffer, line: EngineLine): boolean {
  if (offer.productScope === 'all_eligible') return true;
  return offer.categoryId !== null && offer.categoryId === line.categoryId;
}

/** The lowest of the offer's per-order cap and remaining budget; null = no limit. */
function limitOf(offer: EngineOffer): number | null {
  const limits = [offer.maxDiscountPerOrder, offer.budgetRemaining].filter(
    (value): value is number => value !== null,
  );
  return limits.length ? Math.min(...limits) : null;
}

export function computeBestOffers(lines: EngineLine[], offers: EngineOffer[]): EngineResult {
  const byPriority = [...offers].sort((a, b) => b.priority - a.priority);
  const offersById = new Map(byPriority.map((offer) => [offer.campaignId, offer]));

  // ---- percentage offers: best per item, respecting each offer's limit ----
  const spentOnPercent = new Map<string, number>();
  const percentOffers = byPriority.filter((offer) => offer.discountType === 'percent');
  let percentTotal = 0;

  for (const line of lines) {
    let best: { offer: EngineOffer; amount: number } | null = null;
    for (const offer of percentOffers) {
      if (!inScope(offer, line)) continue;
      const limit = limitOf(offer);
      const spent = spentOnPercent.get(offer.campaignId) ?? 0;
      const room = limit === null ? Infinity : Math.max(0, limit - spent);
      const amount = Math.min(roundMoney((line.lineTotal * offer.value) / 100), room);
      if (amount <= 0) continue;
      if (best === null || amount > best.amount) {
        best = { offer, amount: roundMoney(amount) };
      }
    }
    if (best) {
      spentOnPercent.set(
        best.offer.campaignId,
        roundMoney((spentOnPercent.get(best.offer.campaignId) ?? 0) + best.amount),
      );
      percentTotal = roundMoney(percentTotal + best.amount);
    }
  }

  // ---- fixed offers: one per order, the single best one ----
  let bestFixed: { offer: EngineOffer; amount: number } | null = null;
  for (const offer of byPriority.filter((candidate) => candidate.discountType === 'fixed')) {
    const scopeSubtotal = roundMoney(
      lines.filter((line) => inScope(offer, line)).reduce((sum, line) => sum + line.lineTotal, 0),
    );
    if (scopeSubtotal <= 0) continue;
    let amount = Math.min(roundMoney(offer.value), scopeSubtotal);
    const limit = limitOf(offer);
    if (limit !== null) amount = Math.min(amount, limit);
    amount = roundMoney(Math.max(0, amount));
    if (amount > 0 && (bestFixed === null || amount > bestFixed.amount)) {
      bestFixed = { offer, amount };
    }
  }

  // ---- the customer gets whichever is larger, never both ----
  if (bestFixed !== null && bestFixed.amount > percentTotal) {
    return {
      discountAmount: bestFixed.amount,
      applied: [
        {
          campaignId: bestFixed.offer.campaignId,
          name: bestFixed.offer.name,
          discountType: 'fixed',
          value: bestFixed.offer.value,
          amount: bestFixed.amount,
        },
      ],
    };
  }

  const applied: EngineAppliedOffer[] = [];
  for (const [campaignId, amount] of spentOnPercent) {
    const offer = offersById.get(campaignId);
    if (!offer || amount <= 0) continue;
    applied.push({
      campaignId,
      name: offer.name,
      discountType: 'percent',
      value: offer.value,
      amount: roundMoney(amount),
    });
  }
  return { discountAmount: percentTotal, applied };
}
