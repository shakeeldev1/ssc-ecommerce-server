import { describe, expect, it } from 'vitest';
import { bearerTokenOf, isUserBudgetPath, userBudgetKey } from './user-rate-limit.util';

const verifyOk = (token: string) => (token === 'good' ? { sub: 'user-1' } : null);

describe('user-rate-limit keys', () => {
  it('reads only a bearer token', () => {
    expect(bearerTokenOf('Bearer abc')).toBe('abc');
    expect(bearerTokenOf('bearer abc')).toBe('abc');
    expect(bearerTokenOf('Basic abc')).toBeNull();
    expect(bearerTokenOf(undefined)).toBeNull();
  });

  it('applies only to the catalog, vendor and admin sections', () => {
    expect(isUserBudgetPath('/api/v1/vendor/orders', 'api')).toBe(true);
    expect(isUserBudgetPath('/api/v1/admin/vendors', 'api')).toBe(true);
    expect(isUserBudgetPath('/api/v1/catalog/products/mine', 'api')).toBe(true);
    expect(isUserBudgetPath('/api/v1/auth/login', 'api')).toBe(false);
    expect(isUserBudgetPath('/api/v1/orders/track', 'api')).toBe(false);
  });

  it('keys a verified signed-in caller by user id', () => {
    expect(userBudgetKey('/api/v1/admin/vendors', 'Bearer good', 'api', verifyOk)).toBe('user:user-1');
  });

  it('falls back to the IP budget when the token does not verify', () => {
    expect(userBudgetKey('/api/v1/admin/vendors', 'Bearer forged', 'api', verifyOk)).toBeNull();
  });

  it('falls back to the IP budget for anonymous or non-budgeted requests', () => {
    expect(userBudgetKey('/api/v1/admin/vendors', undefined, 'api', verifyOk)).toBeNull();
    expect(userBudgetKey('/api/v1/auth/login', 'Bearer good', 'api', verifyOk)).toBeNull();
  });
});
