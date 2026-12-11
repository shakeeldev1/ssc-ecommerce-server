import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import type { SendMailOptions, SentMessageInfo } from 'nodemailer';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpProvider } from '@/modules/otp/providers/otp-provider.interface';
import type { BrandConfig } from '@/config/configuration';
import {
  fallbackOtpBrand,
  isOtpEmailPurpose,
  renderOtpEmail,
} from '@/modules/notifications/otp-email-template';

const CODE_LIFETIME_MINUTES = 5;

type SendMail = (options: SendMailOptions) => Promise<SentMessageInfo>;

export class SmtpOtpProvider implements OtpProvider {
  private readonly logger = new Logger(SmtpOtpProvider.name);
  private readonly sendMail: SendMail;
  private readonly brand: BrandConfig;

  constructor(
    host: string,
    port: number,
    secure: boolean,
    user: string,
    password: string,
    private readonly from: string,
    sendMail?: SendMail,
    brand: BrandConfig = fallbackOtpBrand,
  ) {
    this.brand = brand;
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

    if (!isOtpEmailPurpose(purpose)) {
      throw new ServiceUnavailableException('This code type cannot be sent by email');
    }

    const { subject, body, html } = renderOtpEmail(purpose, code, CODE_LIFETIME_MINUTES, {
      brand: this.brand,
      firstName: null,
      sentAt: new Date(),
    });
    try {
      await this.sendMail({ from: this.from, to: identifier, subject, text: body, html });
    } catch (error) {
      this.logger.error(`SMTP email delivery failed: ${(error as Error).name}`);
      throw new ServiceUnavailableException(
        'We could not send the verification email. Please try again shortly.',
      );
    }
  }
}
