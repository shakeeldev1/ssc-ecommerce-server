import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpProvider } from '@/modules/otp/providers/otp-provider.interface';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const REQUEST_TIMEOUT_MS = 10_000;
const CODE_LIFETIME_MINUTES = 5;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Subject and body for each purpose. The code is included, but never logged anywhere. */
const messageFor = (code: string, purpose: OtpPurpose): { subject: string; text: string } => {
  const expiry = `It expires in ${CODE_LIFETIME_MINUTES} minutes.`;
  const ignore = 'If you did not ask for this, you can ignore this email.';
  switch (purpose) {
    case OtpPurpose.EMAIL_VERIFICATION:
      return {
        subject: 'Your SSC verification code',
        text: `Your verification code is ${code}. ${expiry}\n\n${ignore}`,
      };
    case OtpPurpose.PASSWORD_RESET:
      return {
        subject: 'Reset your SSC password',
        text: `Your password reset code is ${code}. ${expiry}\n\n${ignore}`,
      };
    default:
      throw new ServiceUnavailableException('This code type cannot be sent by email');
  }
};

/**
 * Sends OTP codes by email through the Resend HTTP API. Failures surface as 503 with a generic
 * message; the provider's response body is not echoed back, since it can contain account details.
 */
export class ResendOtpProvider implements OtpProvider {
  private readonly logger = new Logger(ResendOtpProvider.name);

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: Fetch = (input, init) => fetch(input, init),
  ) {}

  async send(identifier: string, code: string, purpose: OtpPurpose): Promise<void> {
    if (!identifier.includes('@')) {
      throw new ServiceUnavailableException('Verification codes can only be sent to an email address');
    }

    const { subject, text } = messageFor(code, purpose);
    let response: Response;
    try {
      response = await this.fetchImpl(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: this.from, to: [identifier], subject, text }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`Email provider unreachable: ${(error as Error).name}`);
      throw new ServiceUnavailableException('We could not send the verification email. Please try again shortly.');
    }

    if (!response.ok) {
      this.logger.error(`Email provider rejected a verification email: HTTP ${response.status}`);
      throw new ServiceUnavailableException('We could not send the verification email. Please try again shortly.');
    }
  }
}
