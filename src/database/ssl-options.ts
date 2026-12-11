import { readFileSync } from 'fs';

/**
 * TLS options for the Postgres connection. Certificates are always verified (rejectUnauthorized).
 * A host whose certificate is issued by a private or regional CA (for example the AWS RDS
 * global bundle, or a self-signed chain) needs that CA file: set DB_SSL_CA_PATH to its path.
 * Turning verification off is deliberately not offered.
 */
export const buildSslOptions = (
  enabled: boolean,
  caPath: string | undefined = process.env.DB_SSL_CA_PATH,
): false | { rejectUnauthorized: true; ca?: string } => {
  if (!enabled) return false;
  if (!caPath) return { rejectUnauthorized: true };
  return { rejectUnauthorized: true, ca: readFileSync(caPath, 'utf8') };
};
