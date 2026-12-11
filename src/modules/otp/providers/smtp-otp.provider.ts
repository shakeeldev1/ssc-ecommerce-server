import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import type { SendMailOptions, SentMessageInfo } from 'nodemailer';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpProvider } from '@/modules/otp/providers/otp-provider.interface';

const CODE_LIFETIME_MINUTES = 5;

type SendMail = (options: SendMailOptions) => Promise<SentMessageInfo>;

const messageFor = (code: string, purpose: OtpPurpose): { subject: string; text: string } => {
  const expiry = `It expires in ${CODE_LIFETIME_MINUTES} minutes.`;
  const ignore = 'If you did not ask for this, you can ignore this email.';
  switch (purpose) {
    case OtpPurpose.EMAIL_VERIFICATION:
      return {
        subject: 'Your SS verification code',
        text: `Your verification code is ${code}. ${expiry}\n\n${ignore}`,
      };
    case OtpPurpose.PASSWORD_RESET:
      return {
        subject: 'Reset your SS password',
        text: `Your password reset code is ${code}. ${expiry}\n\n${ignore}`,
      };
    default:
      throw new ServiceUnavailableException('This code type cannot be sent by email');
  }
};

export class SmtpOtpProvider implements OtpProvider {
  private readonly logger = new Logger(SmtpOtpProvider.name);
  private readonly sendMail: SendMail;

  constructor(
    host: string,
    port: number,
    secure: boolean,
    user: string,
    password: string,
    private readonly from: string,
    sendMail?: SendMail,
  ) {
    if (sendMail) {
      this.sendMail = sendMail;
    } else {
      const transport = createTransport({
        host,
        port,
        secure,
        auth: { user, pass: password },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 10_000,
      });
      this.sendMail = transport.sendMail.bind(transport);
    }
  }

  async send(identifier: string, code: string, purpose: OtpPurpose): Promise<void> {
    if (!identifier.includes('@')) {
      throw new ServiceUnavailableException(
        'Verification codes can only be sent to an email address',
      );
    }

    const { subject, text } = messageFor(code, purpose);
    try {
      await this.sendMail({ from: this.from, to: identifier, subject, text });
    } catch (error) {
      this.logger.error(`SMTP email delivery failed: ${(error as Error).name}`);
      throw new ServiceUnavailableException(
        'We could not send the verification email. Please try again shortly.',
      );
    }
  }
}
