import { describe, expect, it } from 'vitest';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { EmailBrand, RenderContext } from '@/modules/notifications/notification-email';
import { OtpEmailPurpose, renderOtpEmail } from '@/modules/notifications/otp-email-template';

const BRAND: EmailBrand = {
  storeName: 'SS Store',
  frontendUrl: 'https://store.example.com',
  supportEmail: 'help@example.com',
  supportAddress: 'Plot 12, Karachi',
};

const SENT_AT = new Date('2026-12-12T13:40:00Z');

const ctx = (firstName: string | null = 'Ayesha'): RenderContext => ({ brand: BRAND, firstName, sentAt: SENT_AT });

describe('renderOtpEmail', () => {
  it('renders the reset code, expiry and warning in both parts', () => {
    const email = renderOtpEmail(OtpPurpose.PASSWORD_RESET, '482913', 5, ctx());

    expect(email.subject).toBe('Your SS Store password reset code');
    expect(email.html).toContain('482913');
    expect(email.html).toContain('This code expires in 5 minutes');
    expect(email.html).toContain('Your password will not change.');
    expect(email.html).toContain('Reset your password');
    expect(email.body).toContain('Code: 482913');
    expect(email.body).toContain('This code expires in 5 minutes');
    expect(email.body).toContain('Your password will not change.');
  });

  it('renders the verification code without the password warning', () => {
    const email = renderOtpEmail(OtpPurpose.EMAIL_VERIFICATION, '104477', 5, ctx(null));

    expect(email.subject).toBe('Your SS Store verification code');
    expect(email.html).toContain('104477');
    expect(email.html).toContain('Verify your email address');
    expect(email.html).not.toContain('Your password will not change.');
    expect(email.body).toContain('Hello,');
    expect(email.body).not.toContain('Your password will not change.');
  });

  it('greets by first name when one is known', () => {
    const email = renderOtpEmail(OtpPurpose.PASSWORD_RESET, '111222', 5, ctx('Ayesha Khan'));
    expect(email.html).toContain('Hi Ayesha,');
    expect(email.body).toContain('Hi Ayesha,');
  });

  it('uses the monospaced code block in HTML', () => {
    const email = renderOtpEmail(OtpPurpose.PASSWORD_RESET, '999000', 5, ctx());
    expect(email.html).toMatch(/Courier New[^>]*>999000</);
  });

  it('leaves no raw placeholders or undefined values', () => {
    const purposes: OtpEmailPurpose[] = [OtpPurpose.PASSWORD_RESET, OtpPurpose.EMAIL_VERIFICATION];
    for (const purpose of purposes) {
      const email = renderOtpEmail(purpose, '123456', 5, ctx());
      for (const part of [email.html, email.body]) {
        expect(part).not.toMatch(/\{\{|\}\}|undefined|\bnull\b/);
      }
    }
  });

  it('escapes markup in the code and caption', () => {
    const email = renderOtpEmail(OtpPurpose.PASSWORD_RESET, '<script>1</script>', 5, ctx());
    expect(email.html).not.toContain('<script>1</script>');
    expect(email.html).toContain('&lt;script&gt;1&lt;/script&gt;');
  });

  it('shows the send time in Pakistan time', () => {
    const email = renderOtpEmail(OtpPurpose.PASSWORD_RESET, '123456', 5, ctx());
    expect(email.body).toContain('6:40 pm PKT');
  });
});
