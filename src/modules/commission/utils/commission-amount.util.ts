import { roundMoney } from '@/common/utils/money.util';
import { CommissionRule } from '@/modules/commission/entities/commission-rule.entity';
import { CommissionRuleStatus } from '@/modules/commission/enums/commission-rule-status.enum';
import { CommissionType } from '@/modules/commission/enums/commission-type.enum';

/** The commission a rule earns on one order's base amount, rounded to currency scale. */
export const computeCommissionAmount = (
  rule: Pick<CommissionRule, 'status' | 'type' | 'value' | 'minAmount' | 'maxAmount'>,
  baseAmount: number,
): number => {
  if (rule.status === CommissionRuleStatus.ZEROED) {
    return 0;
  }

  let amount =
    rule.type === CommissionType.PERCENTAGE ? (baseAmount * rule.value) / 100 : rule.value;
  if (rule.maxAmount !== null) {
    amount = Math.min(amount, rule.maxAmount);
  }
  if (rule.minAmount !== null) {
    amount = Math.max(amount, rule.minAmount);
  }
  return roundMoney(amount);
};
