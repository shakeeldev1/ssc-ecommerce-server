import * as Joi from 'joi';

const jwtSecret = Joi.string()
  .min(16)
  .required()
  .when('NODE_ENV', {
    is: 'production',
    then: Joi.string()
      .min(32)
      .pattern(/^(?!change-me)/, { name: 'not a placeholder' })
      .required(),
  });

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),
  API_PREFIX: Joi.string().default('api'),
  // Production must name its real front-end origins explicitly; it never falls back to localhost.
  CORS_ORIGIN: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.string()
      .pattern(/^(?!.*localhost)/, { name: 'no localhost' })
      .required(),
    otherwise: Joi.string().default('http://localhost:5173'),
  }),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').required(),
  DB_NAME: Joi.string().required(),
  DB_SYNCHRONIZE: Joi.boolean().default(false),
  DB_LOGGING: Joi.boolean().default(false),
  // Unset = auto-detect from DB_HOST (on for managed hosts, off for
  // localhost/127.0.0.1). Set explicitly to force either way.
  DB_SSL: Joi.boolean().optional(),
  DB_SSL_CA_PATH: Joi.string().optional(),

  // In production the secrets must be long and must not be the .env.example placeholder.
  JWT_ACCESS_SECRET: jwtSecret,
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  // Must differ from the access secret, or a long-lived refresh token would also be accepted as an access token.
  JWT_REFRESH_SECRET: jwtSecret.invalid(Joi.ref('JWT_ACCESS_SECRET')),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  // The placeholder payment method marks orders PAID without taking money; never allow it in production.
  ALLOW_PAYMENT_STUB: Joi.boolean()
    .default(false)
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.boolean().valid(false).default(false),
    }),

  // Left optional until the client supplies real credentials  MediaService
  // fails with a clear error only when an upload is actually attempted.
  CLOUDINARY_CLOUD_NAME: Joi.string().allow('').default(''),
  CLOUDINARY_API_KEY: Joi.string().allow('').default(''),
  CLOUDINARY_API_SECRET: Joi.string().allow('').default(''),

  // Optional: bootstraps one Super Admin account on startup if set and not
  // already present. Leave unset in shared/production environments.
  SEED_SUPER_ADMIN_EMAIL: Joi.string().allow('').default(''),
  SEED_SUPER_ADMIN_PASSWORD: Joi.string().allow('').default(''),

  // External Student Smart Card system (see EXTERNAL_INTEGRATION_SPEC.md).
  // Left optional until it's deployed  card-activation.module.ts falls
  // back to MockStudentSyncProvider whenever either is blank.
  EXTERNAL_STUDENT_SYSTEM_BASE_URL: Joi.string().allow('').default(''),
  EXTERNAL_STUDENT_SYSTEM_API_KEY: Joi.string().allow('').default(''),
  // Shared secret for signed card status events from the card system (at least 16 characters when set).
  EXTERNAL_EVENTS_SECRET: Joi.string().min(16).allow('').default(''),
  // Shared secret for commission events (SSC to card system) and paid notices (card system to SSC).
  COMMISSION_EVENTS_SECRET: Joi.string().min(16).allow('').default(''),

  // How long a normally-earned commission is held before release (Phase 7's
  // return-window requirement). e2e tests set this to 0 for determinism.
  COMMISSION_HOLD_WINDOW_DAYS: Joi.number().min(0).default(7),
  // Refunds, settlements and payouts above this amount need a second, different approver.
  MONEY_SECOND_APPROVAL_THRESHOLD_PKR: Joi.number().min(0).default(50000),

  // Tax rates (percent), applied at checkout. Default 0 = tax off until the
  // client supplies real rates. Typical PK: GST 17, PST provincial, WHT where due.
  TAX_GST_RATE: Joi.number().min(0).max(100).default(0),
  TAX_PST_RATE: Joi.number().min(0).max(100).default(0),
  TAX_WHT_RATE: Joi.number().min(0).max(100).default(0),

  EMAIL_PROVIDER: Joi.string().valid('console', 'resend', 'smtp').default('console'),
  EMAIL_API_KEY: Joi.string().allow('').default(''),
  EMAIL_FROM: Joi.string().allow('').default(''),
  FRONTEND_URL: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').default(''),
  SUPPORT_EMAIL: Joi.string().email().allow('').default(''),
  STORE_ADDRESS: Joi.string().max(200).allow('').default(''),
  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASSWORD: Joi.string().allow('').default(''),
});
