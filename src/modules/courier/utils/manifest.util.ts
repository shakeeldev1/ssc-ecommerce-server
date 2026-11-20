/** Totals for a dispatch manifest. Money is summed in paisa so the totals are exact. */
export const summariseManifest = (
  rows: readonly { pieceCount: number; weightKg: number | null; codAmount: number }[],
): { parcels: number; pieces: number; weightKg: number; codTotal: number } => {
  const paisa = (value: number) => Math.round(value * 100);
  const codPaisa = rows.reduce((sum, row) => sum + paisa(row.codAmount), 0);
  const weightPaisa = rows.reduce((sum, row) => sum + paisa(row.weightKg ?? 0), 0);
  return {
    parcels: rows.length,
    pieces: rows.reduce((sum, row) => sum + row.pieceCount, 0),
    weightKg: weightPaisa / 100,
    codTotal: codPaisa / 100,
  };
};
