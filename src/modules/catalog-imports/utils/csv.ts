export interface CsvRecord {
  /** 1-based record number in the file; the header is record 1. Used as the row number in errors. */
  row: number;
  cells: string[];
}

/**
 * RFC 4180 CSV parser: quoted fields, doubled quotes, CRLF or LF line endings, and an
 * optional UTF-8 byte order mark. Blank lines are skipped but still count as records.
 */
export function parseCsv(text: string): CsvRecord[] {
  const input = text.replace(/^﻿/, '');
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let row = 1;
  let i = 0;

  const endRecord = () => {
    cells.push(field);
    const isBlank = cells.length === 1 && cells[0].trim() === '';
    if (!isBlank) records.push({ row, cells });
    cells = [];
    field = '';
    row += 1;
  };

  while (i < input.length) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(field);
      field = '';
    } else if (ch === '\n') {
      endRecord();
    } else if (ch !== '\r') {
      field += ch;
    }
    i += 1;
  }

  if (inQuotes) throw new Error('The CSV has an unclosed quote');
  if (field.length > 0 || cells.length > 0) endRecord();
  return records;
}

/** Serialises rows to CSV, quoting any field that contains a comma, quote or line break. */
export function writeCsv(rows: string[][]): string {
  return rows
    .map((cells) =>
      cells
        .map((value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value))
        .join(','),
    )
    .join('\r\n')
    .concat('\r\n');
}
