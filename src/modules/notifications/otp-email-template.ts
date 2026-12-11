import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import {
  EmailBrand,
  EmailDocument,
  firstNameOf,
  RenderContext,
  RenderedEmail,
  renderEmail,
} from '@/modules/notifications/notification-email';

export type OtpEmailPurpose = OtpPurpose.EMAIL_VERIFICATION | OtpPurpose.PASSWORD_RESET;

/** Used only when no brand is configured (tests and local tooling). Production passes the real brand. */
export const fallbackOtpBrand: EmailBrand = {
  storeName: 'SS Store',
  frontendUrl: '',
  supportEmail: '',
  supportAddress: '',
};

export const isOtpEmailPurpose = (purpose: OtpPurpose): purpose is OtpEmailPurpose =>
  purpose === OtpPurpose.EMAIL_VERIFICATION || purpose === OtpPurpose.PASSWORD_RESET;

const IGNORE_RESET = 'If you did not request this, you can ignore this email. Your password will not change.';
const IGNORE_VERIFY = 'If you did not request this, you can ignore this email.';

const documentFor = (purpose: OtpEmailPurpose, code: string, expiresInMinutes: number): EmailDocument => {
  const caption = `This code expires in ${expiresInMinutes} minutes. Do not share it with anyone.`;

  if (purpose === OtpPurpose.PASSWORD_RESET) {
    return {
      subject: 'Your SS Store password reset code',
      preheader: `Your password reset code is ${code}`,
      title: 'Reset your password',
      paragraphs: ['Use the code below to reset your password.', IGNORE_RESET],
      code: { value: code, caption },
    };
  }

  return {
    subject: 'Your SS Store verification code',
    preheader: `Your verification code is ${code}`,
    title: 'Verify your email address',
    paragraphs: ['Use the code below to verify your email address.', IGNORE_VERIFY],
    code: { value: code, caption },
  };
};

/**
 * Renders the one-time code email for email verification and password reset. Shares the layout used
 * by the notification emails. The code is never logged here; callers pass it straight to the mailer.
 */
export const renderOtpEmail = (
  purpose: OtpEmailPurpose,
  code: string,
  expiresInMinutes: number,
  ctx: RenderContext,
): RenderedEmail =>
  renderEmail(documentFor(purpose, code, expiresInMinutes), {
    ...ctx,
    firstName: firstNameOf(ctx.firstName),
  });
