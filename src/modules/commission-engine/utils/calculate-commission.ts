import { roundMoney } from '@/common/money/round-money';
import type {
  CommissionValueType as ValueType,
  LineBeneficiaryType,
  SplitBeneficiaryType,
} from '../enums/commission.enums';

/**
 * Pure commission calculator (commission design, sections 5-6).
 *
 * The agreement total is split into beneficiary shares (school, franchise). The platform
 * keeps the remainder. Percent and fixed values can be mixed. A share whose beneficiary is
 * unknown for this sale is not allocated, so it falls to the platform. If the shares add up
 * to more than the total, they are scaled down so they equal the total and the platform gets 0.
 */

export interface CommissionTotal {
  type: ValueType;
  value: number;
}

export interface CommissionSplit {
  beneficiaryType: SplitBeneficiaryType;
  valueType: ValueType;
  value: number;
  /** A fixed beneficiary id, or null for "the buyer's resolved school / franchise". */
  beneficiaryId: string | null;
}

/** Beneficiaries resolved from the buyer's attribution snapshot. Either may be null. */
export interface ResolvedBeneficiaries {
  schoolId: string | null;
  franchiseId: string | null;
}

export interface CommissionLine {
  beneficiaryType: LineBeneficiaryType;
  beneficiaryId: string | null;
  amount: number;
}

export interface CommissionAllocation {
  /** The rounded agreement total (commission owed by the partner or vendor). */
  total: number;
  /** Non-zero lines only. The platform line is always included when its amount is non-zero. */
  lines: CommissionLine[];
  /** True when the shares were scaled down to fit the total (cap rule, Q15). */
  capped: boolean;
}

export interface CalculateCommissionInput {
  base: number;
  total: CommissionTotal;
  splits: CommissionSplit[];
  resolved: ResolvedBeneficiaries;
}

const amountOf = (base: number, type: ValueType, value: number): number =>
  type === 'percent' ? (base * value) / 100 : value;

const sumOf = (values: number[]): number => roundMoney(values.reduce((sum, v) => sum + v, 0));

/** The commission owed on a sale, before any split. Used to store the total at confirmation. */
export const commissionTotalOf = (base: number, total: CommissionTotal): number => {
  assertNonNegative(base, 'base');
  assertValidValue(total.type, total.value, 'total');
  return roundMoney(amountOf(base, total.type, total.value));
};

const assertNonNegative = (value: number, label: string): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative number, got ${value}`);
  }
};

const assertValidValue = (type: ValueType, value: number, label: string): void => {
  assertNonNegative(value, label);
  if (type === 'percent' && value > 100) {
    throw new RangeError(`${label} cannot exceed 100 percent, got ${value}`);
  }
};

export function calculateCommission(input: CalculateCommissionInput): CommissionAllocation {
  assertNonNegative(input.base, 'base');
  assertValidValue(input.total.type, input.total.value, 'total');
  for (const split of input.splits) {
    assertValidValue(split.valueType, split.value, `${split.beneficiaryType} split`);
  }

  const total = roundMoney(amountOf(input.base, input.total.type, input.total.value));
  if (total === 0) {
    return { total: 0, lines: [], capped: false };
  }

  // Shares for beneficiaries known for this sale. Unknown ones are not allocated (platform keeps them).
  let shares: { beneficiaryType: SplitBeneficiaryType; beneficiaryId: string; amount: number }[] =
    [];
  for (const split of input.splits) {
    const beneficiaryId =
      split.beneficiaryId ??
      (split.beneficiaryType === 'school' ? input.resolved.schoolId : input.resolved.franchiseId);
    if (!beneficiaryId) continue;
    const amount = roundMoney(amountOf(input.base, split.valueType, split.value));
    if (amount > 0) {
      shares.push({ beneficiaryType: split.beneficiaryType, beneficiaryId, amount });
    }
  }

  let capped = false;
  const allocatedSum = sumOf(shares.map((share) => share.amount));
  if (allocatedSum > total) {
    capped = true;
    const factor = total / allocatedSum;
    const scaled = shares.map((share) => roundMoney(share.amount * factor));
    // Give any rounding difference to the largest share so the shares sum exactly to the total.
    const difference = roundMoney(total - sumOf(scaled));
    if (difference !== 0) {
      const largest = scaled.indexOf(Math.max(...scaled));
      scaled[largest] = roundMoney(scaled[largest] + difference);
    }
    shares = shares.map((share, index) => ({ ...share, amount: scaled[index] }));
  }

  // Merge shares that point at the same beneficiary.
  const merged = new Map<string, CommissionLine>();
  for (const share of shares) {
    const key = `${share.beneficiaryType}:${share.beneficiaryId}`;
    const existing = merged.get(key);
    if (existing) {
      existing.amount = roundMoney(existing.amount + share.amount);
    } else {
      merged.set(key, {
        beneficiaryType: share.beneficiaryType,
        beneficiaryId: share.beneficiaryId,
        amount: share.amount,
      });
    }
  }

  const allocated = [...merged.values()].filter((line) => line.amount > 0);
  const platform = roundMoney(total - sumOf(allocated.map((line) => line.amount)));
  const lines: CommissionLine[] = [...allocated];
  if (platform > 0) {
    lines.push({ beneficiaryType: 'platform', beneficiaryId: null, amount: platform });
  }

  return { total, lines, capped };
}
