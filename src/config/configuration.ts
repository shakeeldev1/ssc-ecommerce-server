import type { StringValue } from 'ms';

export interface AppConfig {
  env: string;
  port: number;
  apiPrefix: string;
  corsOrigins: string[];
  /** Behind a reverse proxy (e.g. Vercel), trust X-Forwarded-For so rate limits see the client IP. */
  trustProxy: boolean;
  /** Requests per IP per 15 minutes on login, registration, OTP and card-verification routes. */
  sensitiveRateLimit: number;
}

export interface DatabaseConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  name: string;
  synchronize: boolean;
  logging: boolean;
  ssl: boolean;
}

export interface JwtConfig {
  accessSecret: string;
  accessExpiresIn: StringValue;
  refreshSecret: string;
  refreshExpiresIn: StringValue;
}

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface SeedConfig {
  superAdminEmail: string;
  superAdminPassword: string;
}

export interface ExternalStudentSystemConfig {
  baseUrl: string;
  apiKey: string;
}

export interface CommissionConfig {
  holdWindowDays: number;
}

export interface MoneyConfig {
  /** Refunds, settlements and payouts above this amount need a second, different approver (M4). */
  secondApprovalThresholdPkr: number;
}

/**
 * Tax rates (percent) applied at checkout. All default to 0, so tax is off
 * until the client configures real rates  the engine never invents a charge.
 * Typical Pakistan values: GST 17, PST varies by province, WHT where applicable.
 */
export interface TaxConfig {
  gstRate: number;
  pstRate: number;
  whtRate: number;
}

export interface CatalogConfig {
  /** A vendor price change larger than this percentage sends the product back for reapproval. */
  priceChangeReapprovalPercent: number;
}

export interface PaymentsConfig {
  /**
   * Allows the placeholder `online_stub` payment method, which marks orders PAID without
   * verifying any money. Must stay false in production until a real gateway is integrated.
   */
  allowStub: boolean;
}

export interface EmailConfig {
  /** `console` only logs codes (development); `resend` and `smtp` deliver email. */
  provider: 'console' | 'resend' | 'smtp';
  apiKey: string;
  /** Sender address, e.g. `SS <no-reply@yourdomain.com>`. */
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
}

export interface Configuration {
  app: AppConfig;
  email: EmailConfig;
  payments: PaymentsConfig;
  catalog: CatalogConfig;
  database: DatabaseConfig;
  jwt: JwtConfig;
  cloudinary: CloudinaryConfig;
  seed: SeedConfig;
  externalStudentSystem: ExternalStudentSystemConfig;
  /** Shared secret that signs card status events pushed by the card system. */
  externalEvents: { secret: string };
  /** Shared secret that signs commission events sent to the card system and paid notices received from it. */
  commissionEvents: { secret: string };
  commission: CommissionConfig;
  money: MoneyConfig;
  tax: TaxConfig;
  /** Store identity used in customer emails: name, storefront link, and footer contact details. */
  brand: BrandConfig;
}

export interface BrandConfig {
  storeName: string;
  /** Storefront base URL for links in emails. Defaults to the first CORS origin when FRONTEND_URL is not set. */
  frontendUrl: string;
  /** Shown in email footers when set. */
  supportEmail: string;
  /** Postal address shown in email footers when set. */
  supportAddress: string;
}

// Managed Postgres providers (Neon, RDS, etc.) require SSL; only plain local
// hosts don't have it. Override with DB_SSL if a host needs the opposite.
const isLocalDbHost = (host: string): boolean => host === 'localhost' || host === '127.0.0.1';

/**
 * Turns CORS_ORIGIN into the exact origins browsers send: lowercase scheme and host, no trailing
 * slash, no spaces, no duplicates. Browsers compare origins as exact strings, so a stray capital
 * letter or slash in the setting makes every request from the site fail with a CORS error.
 */
export const parseCorsOrigins = (raw: string): string[] => {
  const origins = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
  return [...new Set(origins)];
};

export default (): Configuration => ({
  app: {
    env: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.PORT ?? '3000', 10),
    apiPrefix: process.env.API_PREFIX ?? 'api',
    corsOrigins: parseCorsOrigins(
      process.env.CORS_ORIGIN ?? 'http://localhost:5173,https://ssc-e-commerce.vercel.app',
    ),
    trustProxy: process.env.TRUST_PROXY === 'true',
    sensitiveRateLimit: parseInt(process.env.SENSITIVE_RATE_LIMIT ?? '30', 10),
  },
  database: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USERNAME ?? 'postgres',
    password: process.env.DB_PASSWORD ?? '',
    name: process.env.DB_NAME ?? 'SS_db',
    synchronize: process.env.DB_SYNCHRONIZE === 'true',
    logging: process.env.DB_LOGGING === 'true',
    ssl: process.env.DB_SSL
      ? process.env.DB_SSL === 'true'
      : !isLocalDbHost(process.env.DB_HOST ?? 'localhost'),
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
    accessExpiresIn: (process.env.JWT_ACCESS_EXPIRES_IN ?? '15m') as StringValue,
    refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
    refreshExpiresIn: (process.env.JWT_REFRESH_EXPIRES_IN ?? '7d') as StringValue,
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? '',
    apiKey: process.env.CLOUDINARY_API_KEY ?? '',
    apiSecret: process.env.CLOUDINARY_API_SECRET ?? '',
  },
  seed: {
    superAdminEmail: process.env.SEED_SUPER_ADMIN_EMAIL ?? '',
    superAdminPassword: process.env.SEED_SUPER_ADMIN_PASSWORD ?? '',
  },
  externalStudentSystem: {
    baseUrl: process.env.EXTERNAL_STUDENT_SYSTEM_BASE_URL ?? '',
    apiKey: process.env.EXTERNAL_STUDENT_SYSTEM_API_KEY ?? '',
  },
  externalEvents: {
    secret: process.env.EXTERNAL_EVENTS_SECRET ?? '',
  },
  commissionEvents: {
    secret: process.env.COMMISSION_EVENTS_SECRET ?? '',
  },
  email: {
    provider:
      process.env.EMAIL_PROVIDER === 'resend'
        ? 'resend'
        : process.env.EMAIL_PROVIDER === 'smtp'
          ? 'smtp'
          : 'console',
    apiKey: process.env.EMAIL_API_KEY ?? '',
    from: process.env.EMAIL_FROM ?? '',
    smtpHost: process.env.SMTP_HOST ?? '',
    smtpPort: parseInt(process.env.SMTP_PORT ?? '587', 10),
    smtpSecure: process.env.SMTP_SECURE === 'true',
    smtpUser: process.env.SMTP_USER ?? '',
    smtpPassword: process.env.SMTP_PASSWORD ?? '',
  },
  payments: {
    // Second layer behind validation.schema.ts: the placeholder payment method is never on in production.
    allowStub: process.env.ALLOW_PAYMENT_STUB === 'true' && process.env.NODE_ENV !== 'production',
  },
  catalog: {
    priceChangeReapprovalPercent: parseFloat(process.env.PRODUCT_PRICE_REAPPROVAL_PERCENT ?? '20'),
  },
  commission: {
    holdWindowDays: parseInt(process.env.COMMISSION_HOLD_WINDOW_DAYS ?? '7', 10),
  },
  brand: {
    storeName: 'SS Store',
    frontendUrl: (
      process.env.FRONTEND_URL?.trim() || (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',')[0].trim()
    ).replace(/\/+$/, ''),
    supportEmail: process.env.SUPPORT_EMAIL?.trim() ?? '',
    supportAddress: process.env.STORE_ADDRESS?.trim() ?? '',
  },
  money: {
    secondApprovalThresholdPkr: parseFloat(process.env.MONEY_SECOND_APPROVAL_THRESHOLD_PKR ?? '50000'),
  },
  tax: {
    gstRate: parseFloat(process.env.TAX_GST_RATE ?? '0'),
    pstRate: parseFloat(process.env.TAX_PST_RATE ?? '0'),
    whtRate: parseFloat(process.env.TAX_WHT_RATE ?? '0'),
  },
});
