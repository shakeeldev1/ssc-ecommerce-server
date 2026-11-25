import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { nameSearchParams, nameSearchSql } from './name-search.util';

// The database-backed cases need a real PostgreSQL with pg_trgm. Set SEARCH_DB_URL to run them,
// for example postgresql://postgres@127.0.0.1:5433/ssc_local. They are skipped otherwise.
const DB_URL = process.env.SEARCH_DB_URL;

const FALLBACK = { table: 'names_under_test', column: 'name' };

describe('name search SQL', () => {
  it('binds the ILIKE pattern with escaped wildcards and the raw term for word similarity', () => {
    const params = nameSearchParams('100%_off', 'l', 't');
    expect(params).toEqual({ l: '%100\\%\\_off%', t: '100%_off' });
    expect(nameSearchSql('product.name', 'l', 't', FALLBACK)).toBe(
      '(product.name ILIKE :l OR (:t <% product.name AND NOT EXISTS ' +
        '(SELECT 1 FROM names_under_test nx WHERE nx.name ILIKE :l)))',
    );
  });
});

describe.skipIf(!DB_URL)('name search matching (pg_trgm)', () => {
  const NAMES = ['Bravo Notebook A5', 'Bravo Notebook A4', 'Gel Pen Set'];

  // One connection for the whole block: a temporary table holds the catalogue being searched.
  let client: InstanceType<typeof Client>;
  const search = async (term: string): Promise<string[]> => {
    const named = nameSearchSql('p.name', 'like', 'term', FALLBACK);
    const sql = `select p.name from names_under_test p where ${named
      .replace(/:like/g, '$1')
      .replace(':term', '$2')} order by p.name`;
    const { rows } = await client.query(sql, [
      ...Object.values(nameSearchParams(term, 'like', 'term')),
    ]);
    return rows.map((row: { name: string }) => row.name);
  };

  it('creates the catalogue used by the cases below', async () => {
    client = new Client({ connectionString: DB_URL });
    await client.connect();
    await client.query('create temp table names_under_test (name text)');
    for (const name of NAMES) {
      await client.query('insert into names_under_test (name) values ($1)', [name]);
    }
  });

  it('returns exact substring matches only, without typo noise', async () => {
    expect(await search('Notebook')).toEqual(['Bravo Notebook A4', 'Bravo Notebook A5']);
  });

  it('falls back to typo matches only when no name contains the text', async () => {
    expect(await search('Bravoo')).toEqual(['Bravo Notebook A4', 'Bravo Notebook A5']);
  });

  it('does not match unrelated text', async () => {
    expect(await search('Kettle')).toEqual([]);
  });

  it('closes the connection', async () => {
    await client.end();
  });
});
