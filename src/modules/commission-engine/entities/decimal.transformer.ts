/** Postgres numeric columns come back as strings; the app works with JS numbers. */
export const decimalTransformer = {
  to: (value?: number | null): number | null | undefined => value,
  from: (value?: string | null): number | null => (value === null || value === undefined ? null : parseFloat(value)),
};
