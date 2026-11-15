export interface SettlementStatusTotal {
  count: number;
  amount: number;
}

/** Totals per payment status for one partner, across all of its payment requests. */
export interface PartnerSettlementSummary {
  requested: SettlementStatusTotal;
  proofSubmitted: SettlementStatusTotal;
  received: SettlementStatusTotal;
  cancelled: SettlementStatusTotal;
}
