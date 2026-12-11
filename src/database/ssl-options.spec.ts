import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { buildSslOptions } from './ssl-options';

describe('buildSslOptions', () => {
  it('disables TLS for a plain local connection', () => {
    expect(buildSslOptions(false, undefined)).toBe(false);
  });

  it('always verifies the certificate when TLS is on', () => {
    expect(buildSslOptions(true, undefined)).toEqual({ rejectUnauthorized: true });
  });

  it('loads the CA file so a private or regional chain verifies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ssl-ca-'));
    const path = join(dir, 'ca.pem');
    writeFileSync(path, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
    expect(buildSslOptions(true, path)).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n',
    });
  });

  it('never turns verification off', () => {
    const options = buildSslOptions(true, undefined);
    expect(options).not.toBe(false);
    expect((options as { rejectUnauthorized: boolean }).rejectUnauthorized).toBe(true);
  });
});
