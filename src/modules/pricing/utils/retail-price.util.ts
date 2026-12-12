import { roundMoney } from '@/common/utils/money.util';

export interface TierLike {
  minQuantity: number;
  pricePerUnit: number;
}

/** The tier the quantity reaches: the highest minimum that is at or below it, or null. */
export const tierFor = (tiers: TierLike[], quantity: number): TierLike | null => {
  let best: TierLike | null = null;
  for (const tier of tiers) {
    if (quantity >= tier.minQuantity && (!best || tier.minQuantity > best.minQuantity)) {
      best = tier;
    }
  }
  return best;
};

/**
 * Retail unit price for one option. The quantity is the total of the product across all its
 * options in the cart, so 8 blue and 7 red reach a 15-unit tier. The shopper pays the LOWEST
 * price that applies: the option's own price, the option's tier if reached, or the product tier if
 * reached. A cheaper option price is never replaced by a higher tier.
 */
export const retailUnitPrice = (input: {
  optionPrice: number;
  optionTiers: TierLike[];
  productTiers: TierLike[];
  productQuantity: number;
}): number => {
  const candidates = [input.optionPrice];
  const optionTier = tierFor(input.optionTiers, input.productQuantity);
  if (optionTier) candidates.push(optionTier.pricePerUnit);
  const productTier = tierFor(input.productTiers, input.productQuantity);
  if (productTier) candidates.push(productTier.pricePerUnit);
  return roundMoney(Math.min(...candidates));
};

/** Total quantity per product across the given lines. */
export const quantityByProduct = (
  lines: { productId: string; quantity: number }[],
): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const line of lines) {
    totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.quantity);
  }
  return totals;
};

/**
 * Checks the tiers a vendor enters. Minimums are whole numbers from 2 up and unique; as the
 * minimum rises the price must fall; every tier must be below the base price.
 * Returns the first problem, or null when the tiers are valid.
 */
export const tierProblem = (tiers: TierLike[], basePrice: number): string | null => {
  const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);
  const seen = new Set<number>();
  let previousPrice = basePrice;
  for (const tier of sorted) {
    if (!Number.isInteger(tier.minQuantity) || tier.minQuantity < 2) {
      return 'Each bulk tier needs a minimum quantity of 2 or more.';
    }
    if (seen.has(tier.minQuantity)) {
      return `Two bulk tiers start at ${tier.minQuantity}. Each minimum quantity can be used once.`;
    }
    seen.add(tier.minQuantity);
    if (!(tier.pricePerUnit > 0)) {
      return 'Each bulk price must be greater than zero.';
    }
    if (tier.pricePerUnit >= basePrice) {
      return `The bulk price for ${tier.minQuantity}+ must be lower than the price per item.`;
    }
    if (tier.pricePerUnit >= previousPrice && previousPrice !== basePrice) {
      return `The bulk price for ${tier.minQuantity}+ must be lower than the tier before it.`;
    }
    previousPrice = tier.pricePerUnit;
  }
  return null;
};

/**
 * Non-blocking notes for a vendor after saving tiers. A tier that is not below an option's own
 * price never blocks a save: the lowest-price rule means the option price simply wins there. The
 * note tells the vendor, one per tier, so the behaviour is not a surprise.
 */
export const tierWarnings = (tiers: TierLike[], overridePrices: number[]): string[] => {
  const warnings: string[] = [];
  if (overridePrices.length === 0) return warnings;
  for (const tier of tiers) {
    const lowestOption = Math.min(...overridePrices);
    if (lowestOption <= tier.pricePerUnit) {
      warnings.push(
        `The ${tier.minQuantity}+ bulk price (Rs ${tier.pricePerUnit}) is not below an option's own price (Rs ${lowestOption}). Shoppers on that option keep paying Rs ${lowestOption}.`,
      );
    }
  }
  return warnings;
};
