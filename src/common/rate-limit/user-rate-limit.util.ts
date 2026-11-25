/**
 * Per-user rate-limit keys (D5). A signed-in caller on the catalog, vendor and admin routes gets
 * its own budget keyed by user id instead of sharing the per-IP budget, so bulk work does not get
 * blocked. The token must verify (signature and expiry) before its subject is trusted; anything
 * else falls back to the per-IP limit.
 */

export type VerifyAccessToken = (token: string) => { sub?: string } | null;

/** Sections of the API that get the per-user budget. Anonymous callers still use the IP limit. */
export const USER_BUDGET_SECTIONS = ['catalog', 'vendor', 'admin'] as const;

/** The bearer token from an Authorization header, or null. */
export const bearerTokenOf = (authorization: string | undefined): string | null => {
  if (!authorization) return null;
  const [scheme, token] = authorization.trim().split(/\s+/);
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
};

/** True when the path is inside one of the per-user sections of the API. */
export const isUserBudgetPath = (path: string, apiPrefix: string): boolean =>
  USER_BUDGET_SECTIONS.some((section) => path.startsWith(`/${apiPrefix}/v1/${section}`));

/**
 * The signed-in user's id for a per-user budget, or null when the request should use the
 * per-IP budget (not a budgeted path, no bearer token, or a token that does not verify).
 */
export const userBudgetKey = (
  path: string,
  authorization: string | undefined,
  apiPrefix: string,
  verify: VerifyAccessToken,
): string | null => {
  if (!isUserBudgetPath(path, apiPrefix)) return null;
  const token = bearerTokenOf(authorization);
  if (!token) return null;
  const payload = verify(token);
  return payload?.sub ? `user:${payload.sub}` : null;
};
