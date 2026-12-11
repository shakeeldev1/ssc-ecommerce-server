import { BrandConfig, EmailConfig } from '@/config/configuration';
import { fallbackOtpBrand } from '@/modules/notifications/otp-email-template';
import { ConsoleOtpProvider } from '@/modules/otp/providers/console-otp.provider';
import { OtpProvider } from '@/modules/otp/providers/otp-provider.interface';
import { ResendOtpProvider } from '@/modules/otp/providers/resend-otp.provider';
import { SmtpOtpProvider } from '@/modules/otp/providers/smtp-otp.provider';

/**
 * Chooses how verification codes are delivered. Production must use a real provider: a console
 * provider there would write live codes to logs and never reach the user, so startup fails instead.
 */
export const createOtpProvider = (
  email: EmailConfig,
  environment: string,
  brand: BrandConfig = fallbackOtpBrand,
): OtpProvider => {
  if (email.provider === 'resend') {
    if (!email.apiKey || !email.from) {
      throw new Error('EMAIL_PROVIDER=resend requires EMAIL_API_KEY and EMAIL_FROM to be set');
    }
    return new ResendOtpProvider(email.apiKey, email.from, undefined, brand);
  }

  if (email.provider === 'smtp') {
    if (!email.smtpHost || !email.smtpUser || !email.smtpPassword || !email.from) {
      throw new Error(
        'EMAIL_PROVIDER=smtp requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM to be set',
      );
    }
    return new SmtpOtpProvider(
      email.smtpHost,
      email.smtpPort,
      email.smtpSecure,
      email.smtpUser,
      email.smtpPassword,
      email.from,
      undefined,
      brand,
    );
  }

  if (environment === 'production') {
    throw new Error(
      'Production requires EMAIL_PROVIDER=resend or smtp. Refusing to start with a provider that only logs verification codes.',
    );
  }
  return new ConsoleOtpProvider();
};
