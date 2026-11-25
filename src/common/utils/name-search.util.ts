import { Raw } from 'typeorm';
import { escapeLike } from './escape-like.util';

/**
 * Name search: exact and substring matches (ILIKE) come first. Near misses (pg_trgm word
 * similarity `<%`, so "Bravoo" finds "Bravo Notebook") are used only when no name in the
 * table contains the search text at all. A typo therefore never adds unrelated results to an
 * exact search. Both parts use the gin_trgm_ops indexes from migration 1792000000000-ScaleIndexes.
 * Values are always bound parameters; table and column names come from code, never from users.
 */

/** The table and name column checked to decide whether typo matching is needed. */
export interface NameSearchFallback {
  table: string;
  column: string;
}

/** SQL for a query builder: `column` is an expression such as 'product.name'. */
export const nameSearchSql = (
  column: string,
  likeParam: string,
  termParam: string,
  fallback: NameSearchFallback,
): string =>
  `(${column} ILIKE :${likeParam} OR (:${termParam} <% ${column} AND NOT EXISTS (` +
  `SELECT 1 FROM ${fallback.table} nx WHERE nx.${fallback.column} ILIKE :${likeParam})))`;

/** Parameters matching nameSearchSql. The term is trimmed by the caller. */
export const nameSearchParams = (
  term: string,
  likeParam: string,
  termParam: string,
): Record<string, string> => ({
  [likeParam]: `%${escapeLike(term)}%`,
  [termParam]: term,
});

/** For TypeORM find options: `where.businessName = nameSearchWhere(term, fallback)`. */
export const nameSearchWhere = (term: string, fallback: NameSearchFallback) =>
  Raw(
    (alias) =>
      `(${alias} ILIKE :nameLike OR (:nameTerm <% ${alias} AND NOT EXISTS (` +
      `SELECT 1 FROM ${fallback.table} nx WHERE nx.${fallback.column} ILIKE :nameLike)))`,
    {
      nameLike: `%${escapeLike(term)}%`,
      nameTerm: term,
    },
  );
