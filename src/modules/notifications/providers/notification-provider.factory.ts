import { EmailConfig } from '@/config/configuration';
import { NotificationProvider } from '@/modules/notifications/interfaces/notification-provider.interface';
import { ConsoleNotificationProvider } from '@/modules/notifications/providers/console-notification.provider';
import { ResendNotificationProvider } from '@/modules/notifications/providers/resend-notification.provider';
import { SmtpNotificationProvider } from '@/modules/notifications/providers/smtp-notification.provider';

/**
 * Chooses how notification emails are sent. Production must use a real provider: the console
 * provider would drop every order and refund email, so startup fails instead.
 */
export const createNotificationProvider = (
  email: EmailConfig,
  environment: string,
): NotificationProvider => {
  if (email.provider === 'resend') {
    if (!email.apiKey || !email.from) {
      throw new Error('EMAIL_PROVIDER=resend requires EMAIL_API_KEY and EMAIL_FROM to be set');
    }
    return new ResendNotificationProvider(email.apiKey, email.from);
  }

  if (email.provider === 'smtp') {
    if (!email.smtpHost || !email.smtpUser || !email.smtpPassword || !email.from) {
      throw new Error(
        'EMAIL_PROVIDER=smtp requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM to be set',
      );
    }
    return new SmtpNotificationProvider(
      email.smtpHost,
      email.smtpPort,
      email.smtpSecure,
      email.smtpUser,
      email.smtpPassword,
      email.from,
    );
  }

  if (environment === 'production') {
    throw new Error(
      'Production requires EMAIL_PROVIDER=resend or smtp. Refusing to start with a provider that drops notification emails.',
    );
  }
  return new ConsoleNotificationProvider();
};
