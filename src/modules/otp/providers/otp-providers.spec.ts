import { ServiceUnavailableException } from '@nestjs/common';
import type { SentMessageInfo } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { ConsoleOtpProvider } from '@/modules/otp/providers/console-otp.provider';
import { createOtpProvider } from '@/modules/otp/providers/otp-provider.factory';
import { ResendOtpProvider } from '@/modules/otp/providers/resend-otp.provider';
import { SmtpOtpProvider } from '@/modules/otp/providers/smtp-otp.provider';

const okResponse = () => new Response('{"id":"msg_1"}', { status: 200 });

describe('ResendOtpProvider', () => {
  it('posts the code to the recipient through the Resend API', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SS <no-reply@example.com>', fetchImpl);

    await provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_key');
    const body = JSON.parse(init.body as string);
    expect(body.to).toEqual(['student@example.com']);
    expect(body.from).toBe('SS <no-reply@example.com>');
    expect(body.text).toContain('123456');
  });

  it('uses purpose-specific wording for password reset', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SS <no-reply@example.com>', fetchImpl);

    await provider.send('student@example.com', '654321', OtpPurpose.PASSWORD_RESET);

    const body = JSON.parse(
      (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.subject).toMatch(/password/i);
  });

  it('turns a rejected request into a generic 503 without echoing the provider body', async () => {
    const fetchImpl = vi.fn(async () => new Response('secret account detail', { status: 422 }));
    const provider = new ResendOtpProvider('re_key', 'SS <no-reply@example.com>', fetchImpl);

    const error = await provider
      .send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((error as ServiceUnavailableException).getResponse())).not.toContain(
      'secret account detail',
    );
  });

  it('turns a network failure into a 503', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const provider = new ResendOtpProvider('re_key', 'SS <no-reply@example.com>', fetchImpl);

    await expect(
      provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuses to send a code to a non-email identifier', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SS <no-reply@example.com>', fetchImpl);

    await expect(
      provider.send('+923001234567', '123456', OtpPurpose.EMAIL_VERIFICATION),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('createOtpProvider', () => {
  const console_ = {
    provider: 'console' as const,
    apiKey: '',
    from: '',
    smtpHost: '',
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: '',
    smtpPassword: '',
  };
  const resend = {
    provider: 'resend' as const,
    apiKey: 're_key',
    from: 'SS <no-reply@example.com>',
  };
  const smtp = {
    ...console_,
    provider: 'smtp' as const,
    from: 'SS Store <mail@example.com>',
    smtpHost: 'smtp.hostinger.com',
    smtpUser: 'mail@example.com',
    smtpPassword: 'secret',
  };

  it('uses the console provider in development', () => {
    expect(createOtpProvider(console_, 'development')).toBeInstanceOf(ConsoleOtpProvider);
  });

  it('uses Resend when configured', () => {
    expect(createOtpProvider({ ...console_, ...resend }, 'production')).toBeInstanceOf(
      ResendOtpProvider,
    );
  });

  it('uses SMTP when configured', () => {
    expect(createOtpProvider(smtp, 'production')).toBeInstanceOf(SmtpOtpProvider);
  });

  it('refuses to start in production without a real email provider', () => {
    expect(() => createOtpProvider(console_, 'production')).toThrow(/Production requires/);
  });

  it('refuses Resend without both an API key and a sender', () => {
    expect(() => createOtpProvider({ ...console_, ...resend, apiKey: '' }, 'production')).toThrow(
      /requires/,
    );
    expect(() => createOtpProvider({ ...console_, ...resend, from: '' }, 'production')).toThrow(
      /requires/,
    );
  });

  it('refuses SMTP without credentials and a sender', () => {
    expect(() => createOtpProvider({ ...smtp, smtpPassword: '' }, 'production')).toThrow(
      /requires/,
    );
    expect(() => createOtpProvider({ ...smtp, from: '' }, 'production')).toThrow(/requires/);
  });
});

describe('SmtpOtpProvider', () => {
  it('sends verification email using the configured sender', async () => {
    const sendMail = vi.fn((): Promise<SentMessageInfo> =>
      Promise.resolve({ messageId: 'message-1' } as SentMessageInfo),
    );
    const provider = new SmtpOtpProvider(
      'smtp.hostinger.com',
      465,
      true,
      'mail@example.com',
      'secret',
      'SS Store <mail@example.com>',
      sendMail,
    );

    await provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION);

    expect(sendMail).toHaveBeenCalledWith({
      from: 'SS Store <mail@example.com>',
      to: 'student@example.com',
      subject: 'Your SS Store verification code',
      text: expect.stringContaining('123456'),
      html: expect.stringContaining('123456'),
    });
  });

  it('returns a generic error when SMTP rejects a message', async () => {
    const sendMail = vi.fn((): Promise<SentMessageInfo> =>
      Promise.reject(new Error('private SMTP response')),
    );
    const provider = new SmtpOtpProvider(
      'smtp.hostinger.com',
      465,
      true,
      'mail@example.com',
      'secret',
      'SS Store <mail@example.com>',
      sendMail,
    );

    let caught: unknown;
    try {
      await provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ServiceUnavailableException);
    if (caught instanceof ServiceUnavailableException) {
      expect(JSON.stringify(caught.getResponse())).not.toContain('private SMTP response');
    }
  });
});
