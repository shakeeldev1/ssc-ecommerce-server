import { ValueTransformer } from 'typeorm';

/** Postgres numeric columns come back as strings; the API works in plain numbers. */
export const decimalTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null | undefined) =>
    value === undefined || value === null ? value : parseFloat(value),
};
