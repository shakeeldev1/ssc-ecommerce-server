import { EmailConfig } from '@/config/configuration';
import { createNotificationProvider } from '@/modules/notifications/providers/notification-provider.factory';
import { ConsoleNotificationProvider } from '@/modules/notifications/providers/console-notification.provider';
import { ResendNotificationProvider } from '@/modules/notifications/providers/resend-notification.provider';
import { SmtpNotificationProvider } from '@/modules/notifications/providers/smtp-notification.provider';

const email = (overrides: Partial<EmailConfig> = {}): EmailConfig => ({
  provider: 'console',
  apiKey: '',
  from: '',
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUser: '',
  smtpPassword: '',
  ...overrides,
});

const smtpReady = email({
  provider: 'smtp',
  from: 'SS <noreply@example.com>',
  smtpHost: 'smtp.example.com',
  smtpUser: 'mailer',
  smtpPassword: 'placeholder',
});

describe('createNotificationProvider (boot guard)', () => {
  it('refuses to start in production with the console provider', () => {
    expect(() => createNotificationProvider(email({ provider: 'console' }), 'production')).toThrow(
      /Refusing to start/,
    );
  });

  it('allows the console provider in development and tests', () => {
    expect(createNotificationProvider(email(), 'development')).toBeInstanceOf(ConsoleNotificationProvider);
    expect(createNotificationProvider(email(), 'test')).toBeInstanceOf(ConsoleNotificationProvider);
  });

  it('uses SMTP when configured, in any environment', () => {
    expect(createNotificationProvider(smtpReady, 'production')).toBeInstanceOf(SmtpNotificationProvider);
  });

  it('fails fast when SMTP is selected but incomplete', () => {
    expect(() => createNotificationProvider(email({ provider: 'smtp' }), 'production')).toThrow(
      /requires SMTP_HOST/,
    );
  });

  it('uses Resend when configured, and fails fast when its key is missing', () => {
    const resend = email({ provider: 'resend', apiKey: 'k', from: 'SS <noreply@example.com>' });
    expect(createNotificationProvider(resend, 'production')).toBeInstanceOf(ResendNotificationProvider);
    expect(() => createNotificationProvider(email({ provider: 'resend' }), 'production')).toThrow(
      /requires EMAIL_API_KEY/,
    );
  });
});

describe('SmtpNotificationProvider', () => {
  it('sends the subject and body to the recipient through the transport', async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const provider = new SmtpNotificationProvider('h', 587, false, 'u', 'p', 'SS <noreply@example.com>', sendMail);

    await provider.send({
      channel: 'email' as never,
      recipient: 'buyer@example.com',
      event: 'order_dispatched' as never,
      subject: 'Dispatched',
      body: 'On its way',
      html: '<p>On its way</p>',
    });

    expect(sendMail).toHaveBeenCalledWith({
      from: 'SS <noreply@example.com>',
      to: 'buyer@example.com',
      subject: 'Dispatched',
      text: 'On its way',
      html: '<p>On its way</p>',
    });
  });

  it('rethrows only the error name, not the transport message', async () => {
    const sendMail = vi.fn().mockRejectedValue(Object.assign(new Error('550 buyer@example.com'), { name: 'SMTPError' }));
    const provider = new SmtpNotificationProvider('h', 587, false, 'u', 'p', 'f', sendMail);

    await expect(
      provider.send({ channel: 'email' as never, recipient: 'buyer@example.com', event: 'x' as never, subject: 's', body: 'b', html: '<p>b</p>' }),
    ).rejects.toThrow('SMTP send failed: SMTPError');
  });
});
