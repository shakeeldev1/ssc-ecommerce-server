import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { nameSearchParams, nameSearchSql } from './name-search.util';

// The database-backed cases need a real PostgreSQL with pg_trgm. Set SEARCH_DB_URL to run them,
// for example postgresql://postgres@127.0.0.1:5433/ssc_local. They are skipped otherwise.
const DB_URL = process.env.SEARCH_DB_URL;

describe('name search SQL', () => {
  it('binds the ILIKE pattern with escaped wildcards and the raw term for word similarity', () => {
    const params = nameSearchParams('100%_off', 'l', 't');
    expect(params).toEqual({ l: '%100\\%\\_off%', t: '100%_off' });
    expect(nameSearchSql('product.name', 'l', 't')).toBe(
      '(product.name ILIKE :l OR :t <% product.name)',
    );
  });
});

describe.skipIf(!DB_URL)('name search matching (pg_trgm)', () => {
  const matches = async (term: string, name: string): Promise<boolean> => {
    const client = new Client({ connectionString: DB_URL });
    await client.connect();
    try {
      // pg uses numbered placeholders: $1 is the row value, $2 the ILIKE pattern, $3 the term.
      const named = nameSearchSql('p.name', 'like', 'term');
      const sql = `select 1 from (values ($1::text)) as p(name) where ${named
        .replace(':like', '$2')
        .replace(':term', '$3')}`;
      const { rowCount } = await client.query(sql, [
        name,
        ...Object.values(nameSearchParams(term, 'like', 'term')),
      ]);
      return (rowCount ?? 0) > 0;
    } finally {
      await client.end();
    }
  };

  const NAME = 'Bravo Notebook A5';

  it('matches an exact substring', async () => {
    expect(await matches('Notebook', NAME)).toBe(true);
  });

  it('matches a one-letter typo', async () => {
    expect(await matches('Bravoo', NAME)).toBe(true);
  });

  it('does not match unrelated text', async () => {
    expect(await matches('Kettle', NAME)).toBe(false);
  });
});
