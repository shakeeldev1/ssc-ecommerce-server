import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { ConsoleOtpProvider } from '@/modules/otp/providers/console-otp.provider';
import { createOtpProvider } from '@/modules/otp/providers/otp-provider.factory';
import { ResendOtpProvider } from '@/modules/otp/providers/resend-otp.provider';

const okResponse = () => new Response('{"id":"msg_1"}', { status: 200 });

describe('ResendOtpProvider', () => {
  it('posts the code to the recipient through the Resend API', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SSC <no-reply@example.com>', fetchImpl);

    await provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_key');
    const body = JSON.parse(init.body as string);
    expect(body.to).toEqual(['student@example.com']);
    expect(body.from).toBe('SSC <no-reply@example.com>');
    expect(body.text).toContain('123456');
  });

  it('uses purpose-specific wording for password reset', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SSC <no-reply@example.com>', fetchImpl);

    await provider.send('student@example.com', '654321', OtpPurpose.PASSWORD_RESET);

    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.subject).toMatch(/password/i);
  });

  it('turns a rejected request into a generic 503 without echoing the provider body', async () => {
    const fetchImpl = vi.fn(async () => new Response('secret account detail', { status: 422 }));
    const provider = new ResendOtpProvider('re_key', 'SSC <no-reply@example.com>', fetchImpl);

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
    const provider = new ResendOtpProvider('re_key', 'SSC <no-reply@example.com>', fetchImpl);

    await expect(
      provider.send('student@example.com', '123456', OtpPurpose.EMAIL_VERIFICATION),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuses to send a code to a non-email identifier', async () => {
    const fetchImpl = vi.fn(async () => okResponse());
    const provider = new ResendOtpProvider('re_key', 'SSC <no-reply@example.com>', fetchImpl);

    await expect(
      provider.send('+923001234567', '123456', OtpPurpose.EMAIL_VERIFICATION),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('createOtpProvider', () => {
  const console_ = { provider: 'console' as const, apiKey: '', from: '' };
  const resend = { provider: 'resend' as const, apiKey: 're_key', from: 'SSC <no-reply@example.com>' };

  it('uses the console provider in development', () => {
    expect(createOtpProvider(console_, 'development')).toBeInstanceOf(ConsoleOtpProvider);
  });

  it('uses Resend when configured', () => {
    expect(createOtpProvider(resend, 'production')).toBeInstanceOf(ResendOtpProvider);
  });

  it('refuses to start in production without a real email provider', () => {
    expect(() => createOtpProvider(console_, 'production')).toThrow(/Production requires/);
  });

  it('refuses Resend without both an API key and a sender', () => {
    expect(() => createOtpProvider({ ...resend, apiKey: '' }, 'production')).toThrow(/requires/);
    expect(() => createOtpProvider({ ...resend, from: '' }, 'production')).toThrow(/requires/);
  });
});
