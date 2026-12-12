import { describe, expect, it } from 'vitest';
import {
  quantityByProduct,
  retailUnitPrice,
  tierFor,
  tierProblem,
  tierWarnings,
} from '@/modules/pricing/utils/retail-price.util';

const productTiers = [
  { minQuantity: 15, pricePerUnit: 180 },
  { minQuantity: 50, pricePerUnit: 160 },
];

describe('retailUnitPrice tier selection', () => {
  const price = (productQuantity: number, optionTiers: { minQuantity: number; pricePerUnit: number }[] = []) =>
    retailUnitPrice({ optionPrice: 200, optionTiers, productTiers, productQuantity });

  it('charges the base price below the first tier', () => {
    expect(price(14)).toBe(200);
  });

  it('charges the first tier at exactly 15', () => {
    expect(price(15)).toBe(180);
  });

  it('charges the lowest tier at 50 and above', () => {
    expect(price(50)).toBe(160);
    expect(price(120)).toBe(160);
  });

  it('uses the option tier before the product tier', () => {
    expect(price(15, [{ minQuantity: 15, pricePerUnit: 170 }])).toBe(170);
  });

  it('falls back to the product tier when the option tier does not apply yet', () => {
    expect(price(15, [{ minQuantity: 40, pricePerUnit: 150 }])).toBe(180);
  });

  it('never charges more than the option tier when the product tier is higher', () => {
    // Option tier 190 at 15 units against a product tier of 180: the shopper pays the lower 180.
    expect(price(15, [{ minQuantity: 15, pricePerUnit: 190 }])).toBe(180);
  });
});

describe('retailUnitPrice lowest applicable price', () => {
  it('keeps a cheaper option price over a higher product tier', () => {
    // Option override 150 at 15 units with a product tier of 180: the shopper pays 150, not 180.
    expect(
      retailUnitPrice({ optionPrice: 150, optionTiers: [], productTiers, productQuantity: 15 }),
    ).toBe(150);
  });

  it('keeps a cheaper option price over an option tier that is higher', () => {
    expect(
      retailUnitPrice({
        optionPrice: 150,
        optionTiers: [{ minQuantity: 15, pricePerUnit: 170 }],
        productTiers,
        productQuantity: 15,
      }),
    ).toBe(150);
  });

  it('applies a reached product tier that is cheaper than the option price', () => {
    expect(
      retailUnitPrice({ optionPrice: 200, optionTiers: [], productTiers, productQuantity: 50 }),
    ).toBe(160);
  });
});

describe('retailUnitPrice option price', () => {
  it('uses the option price when the option has its own price and no tier applies', () => {
    expect(
      retailUnitPrice({ optionPrice: 240, optionTiers: [], productTiers: [], productQuantity: 1 }),
    ).toBe(240);
  });

  it('uses the product price for an option without an override', () => {
    expect(
      retailUnitPrice({ optionPrice: 200, optionTiers: [], productTiers, productQuantity: 15 }),
    ).toBe(180);
  });
});

describe('quantityByProduct', () => {
  it('adds up quantities across the options of one product', () => {
    // 8 blue and 7 red of the same product reach the 15-unit tier together.
    const totals = quantityByProduct([
      { productId: 'shirt', quantity: 8 },
      { productId: 'shirt', quantity: 7 },
      { productId: 'cap', quantity: 3 },
    ]);
    expect(totals.get('shirt')).toBe(15);
    expect(totals.get('cap')).toBe(3);
  });
});

describe('tierFor', () => {
  it('returns null when the quantity is below every tier', () => {
    expect(tierFor(productTiers, 14)).toBeNull();
  });
});

describe('tierProblem', () => {
  it('accepts tiers that fall as the minimum rises and stay below the price', () => {
    expect(tierProblem(productTiers, 200)).toBeNull();
  });

  it('rejects a minimum below 2', () => {
    expect(tierProblem([{ minQuantity: 1, pricePerUnit: 190 }], 200)).toMatch(/minimum quantity of 2/);
  });

  it('rejects two tiers with the same minimum', () => {
    expect(
      tierProblem(
        [
          { minQuantity: 15, pricePerUnit: 180 },
          { minQuantity: 15, pricePerUnit: 170 },
        ],
        200,
      ),
    ).toMatch(/can be used once/);
  });

  it('rejects a tier price at or above the price per item', () => {
    expect(tierProblem([{ minQuantity: 15, pricePerUnit: 200 }], 200)).toMatch(/lower than the price per item/);
  });

  it('rejects a higher tier that is not cheaper than the one before it', () => {
    expect(
      tierProblem(
        [
          { minQuantity: 15, pricePerUnit: 180 },
          { minQuantity: 50, pricePerUnit: 185 },
        ],
        200,
      ),
    ).toMatch(/lower than the tier before it/);
  });

  it('rejects a zero price', () => {
    expect(tierProblem([{ minQuantity: 15, pricePerUnit: 0 }], 200)).toMatch(/greater than zero/);
  });
});

describe('tierWarnings', () => {
  it('returns nothing when no option has its own price', () => {
    expect(tierWarnings(productTiers, [])).toEqual([]);
  });

  it('returns nothing when every tier is below every option price', () => {
    expect(tierWarnings(productTiers, [200, 190])).toEqual([]);
  });

  it('warns once per tier that an option price is at or below it', () => {
    const warnings = tierWarnings(productTiers, [150, 210]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('15+ bulk price (Rs 180)');
    expect(warnings[0]).toContain('Rs 150');
    expect(warnings[1]).toContain('50+ bulk price (Rs 160)');
  });
});
