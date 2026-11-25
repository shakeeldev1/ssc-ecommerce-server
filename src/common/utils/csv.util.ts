export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | null | undefined;
}

type CsvValue = string | number | boolean | null | undefined;

/** Text that spreadsheets would evaluate as a formula (customer-entered names, reviews, addresses). */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
/** Phone-style values such as +923001234567 are data, not formulas, so they are left as they are. */
const PLAIN_NUMBER = /^\+?[\d\s()-]+$/;

/** Prefixes a quote onto text that Excel or Sheets would otherwise run as a formula. */
const neutralizeFormula = (value: CsvValue): CsvValue =>
  typeof value === 'string' && FORMULA_TRIGGER.test(value) && !PLAIN_NUMBER.test(value)
    ? `'${value}`
    : value;

/** Escapes a single CSV field per RFC 4180 (quote when it contains ", comma or newline). */
const escapeField = (value: CsvValue): string => {
  if (value === null || value === undefined) return '';
  const asString = String(neutralizeFormula(value));
  return /[",\n\r]/.test(asString) ? `"${asString.replace(/"/g, '""')}"` : asString;
};

/**
 * Serializes rows to a CSV string (CRLF line endings, so Excel opens it cleanly).
 * A leading BOM would help Excel with UTF-8 but is omitted to keep the output
 * clean for programmatic consumers; the controller sets the charset instead.
 */
/** One CSV line for one row, for streamed exports (no header, no line break). */
export const csvRow = <T>(row: T, columns: CsvColumn<T>[]): string =>
  columns.map((column) => escapeField(column.value(row))).join(',');

/** The header line for streamed exports. */
export const csvHeader = <T>(columns: CsvColumn<T>[]): string =>
  columns.map((column) => escapeField(column.header)).join(',');

export const toCsv = <T>(rows: T[], columns: CsvColumn<T>[]): string => {
  const header = columns.map((column) => escapeField(column.header)).join(',');
  const lines = rows.map((row) =>
    columns.map((column) => escapeField(column.value(row))).join(','),
  );
  return [header, ...lines].join('\r\n');
};
