import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import configuration from '@/config/configuration';

describe('payment stub (H14)', () => {
  const saved = { stub: process.env.ALLOW_PAYMENT_STUB, env: process.env.NODE_ENV };

  beforeEach(() => {
    delete process.env.ALLOW_PAYMENT_STUB;
  });

  afterEach(() => {
    if (saved.stub === undefined) delete process.env.ALLOW_PAYMENT_STUB;
    else process.env.ALLOW_PAYMENT_STUB = saved.stub;
    process.env.NODE_ENV = saved.env;
  });

  it('is off by default', () => {
    process.env.NODE_ENV = 'development';
    expect(configuration().payments.allowStub).toBe(false);
  });

  it('can be on outside production', () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_PAYMENT_STUB = 'true';
    expect(configuration().payments.allowStub).toBe(true);
  });

  it('is forced off in production even if the flag is set (second layer behind validation)', () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_PAYMENT_STUB = 'true';
    expect(configuration().payments.allowStub).toBe(false);
  });
});
