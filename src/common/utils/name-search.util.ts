import { Raw } from 'typeorm';
import { escapeLike } from './escape-like.util';

/**
 * Name search that accepts substrings (ILIKE) and near misses (pg_trgm `%` similarity), so
 * "Bravoo" still finds "Bravo Notebook". `<%` is word similarity: it compares the term with a
 * part of the name, so a one-letter typo in a multi-word name still matches. The whole-name
 * `%` operator does not (checked on the local database). Both use the gin_trgm_ops indexes from
 * migration 1792000000000-ScaleIndexes. Values are always bound parameters.
 */

/** SQL for a query builder: `column` is an expression such as 'product.name'. */
export const nameSearchSql = (column: string, likeParam: string, termParam: string): string =>
  `(${column} ILIKE :${likeParam} OR :${termParam} <% ${column})`;

/** Parameters matching nameSearchSql. The term is trimmed by the caller. */
export const nameSearchParams = (
  term: string,
  likeParam: string,
  termParam: string,
): Record<string, string> => ({
  [likeParam]: `%${escapeLike(term)}%`,
  [termParam]: term,
});

/** For TypeORM find options: `where.name = nameSearchWhere(term)`. */
export const nameSearchWhere = (term: string) =>
  Raw((alias) => `(${alias} ILIKE :nameLike OR :nameTerm <% ${alias})`, {
    nameLike: `%${escapeLike(term)}%`,
    nameTerm: term,
  });
