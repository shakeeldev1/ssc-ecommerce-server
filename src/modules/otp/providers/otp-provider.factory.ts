import { EmailConfig } from '@/config/configuration';
import { ConsoleOtpProvider } from '@/modules/otp/providers/console-otp.provider';
import { OtpProvider } from '@/modules/otp/providers/otp-provider.interface';
import { ResendOtpProvider } from '@/modules/otp/providers/resend-otp.provider';

/**
 * Chooses how verification codes are delivered. Production must use a real provider: a console
 * provider there would write live codes to logs and never reach the user, so startup fails instead.
 */
export const createOtpProvider = (email: EmailConfig, environment: string): OtpProvider => {
  if (email.provider === 'resend') {
    if (!email.apiKey || !email.from) {
      throw new Error('EMAIL_PROVIDER=resend requires EMAIL_API_KEY and EMAIL_FROM to be set');
    }
    return new ResendOtpProvider(email.apiKey, email.from);
  }

  if (environment === 'production') {
    throw new Error(
      'Production requires EMAIL_PROVIDER=resend. Refusing to start with a provider that only logs verification codes.',
    );
  }
  return new ConsoleOtpProvider();
};
