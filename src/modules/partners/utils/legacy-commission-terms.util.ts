/**
 * Whether the legacy partner commission field (commissionPercent) may replace the partner's agreement
 * with a new percent version. A fixed-amount agreement is never changed by the legacy field; only a
 * percent agreement, or no agreement yet, is.
 */
export const canVersionAsPercent = (current: { totalType: string } | null): boolean =>
  current === null || current.totalType === 'percent';
