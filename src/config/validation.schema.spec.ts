import { describe, expect, it } from 'vitest';
import { validationSchema } from '@/config/validation.schema';

const STRONG_SECRET = 'a'.repeat(40);

const baseEnv = (overrides: Record<string, string> = {}): Record<string, string> => ({
  DB_HOST: 'db.example.com',
  DB_USERNAME: 'user',
  DB_PASSWORD: 'pass',
  DB_NAME: 'ssc',
  JWT_ACCESS_SECRET: STRONG_SECRET,
  JWT_REFRESH_SECRET: `${STRONG_SECRET}-refresh`,
  ...overrides,
});

const errorsFor = (env: Record<string, string>): string[] => {
  const { error } = validationSchema.validate(env, { allowUnknown: true, abortEarly: false });
  return error ? error.details.map((detail) => detail.path.join('.')) : [];
};

describe('config validation (production hardening)', () => {
  it('accepts a long, non-placeholder JWT secret in production', () => {
    expect(
      errorsFor(baseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'https://shop.example.com' })),
    ).toEqual([]);
  });

  it('requires an explicit CORS origin in production', () => {
    expect(errorsFor(baseEnv({ NODE_ENV: 'production' }))).toContain('CORS_ORIGIN');
  });

  it('rejects localhost as a production CORS origin', () => {
    expect(
      errorsFor(baseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'http://localhost:5173' })),
    ).toContain('CORS_ORIGIN');
  });
  it('rejects a refresh secret equal to the access secret', () => {
    const errors = errorsFor(baseEnv({ JWT_REFRESH_SECRET: STRONG_SECRET }));
    expect(errors).toContain('JWT_REFRESH_SECRET');
  });

  it('rejects a short JWT secret in production', () => {
    const errors = errorsFor(
      baseEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'x'.repeat(20) }),
    );
    expect(errors).toContain('JWT_ACCESS_SECRET');
  });

  it('rejects the .env.example placeholder secret in production', () => {
    const errors = errorsFor(
      baseEnv({
        NODE_ENV: 'production',
        JWT_REFRESH_SECRET: 'change-me-refresh-secret-and-make-it-long',
      }),
    );
    expect(errors).toContain('JWT_REFRESH_SECRET');
  });

  it('still allows a short secret outside production', () => {
    expect(
      errorsFor(baseEnv({ NODE_ENV: 'development', JWT_ACCESS_SECRET: 'x'.repeat(16) })),
    ).toEqual([]);
  });

  it('refuses the payment stub in production', () => {
    expect(errorsFor(baseEnv({ NODE_ENV: 'production', ALLOW_PAYMENT_STUB: 'true' }))).toContain(
      'ALLOW_PAYMENT_STUB',
    );
  });

  it('allows the payment stub outside production', () => {
    expect(errorsFor(baseEnv({ NODE_ENV: 'development', ALLOW_PAYMENT_STUB: 'true' }))).toEqual([]);
  });
});
