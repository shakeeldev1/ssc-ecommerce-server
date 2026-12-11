import { ServiceUnavailableException } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import type { SendMailOptions, SentMessageInfo } from 'nodemailer';
import { NotificationMessage } from '@/modules/notifications/interfaces/notification-message.interface';
import { NotificationProvider } from '@/modules/notifications/interfaces/notification-provider.interface';

type SendMail = (options: SendMailOptions) => Promise<SentMessageInfo>;

/**
 * Sends notification emails through the same SMTP account the OTP service uses. Failures throw
 * only the error's name: SMTP error text can echo the recipient address.
 */
export class SmtpNotificationProvider implements NotificationProvider {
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

  async send(message: NotificationMessage): Promise<void> {
    if (!message.recipient.includes('@')) {
      throw new ServiceUnavailableException('Notifications can only be sent to an email address');
    }
    try {
      await this.sendMail({
        from: this.from,
        to: message.recipient,
        subject: message.subject,
        text: message.body,
        html: message.html,
      });
    } catch (error) {
      throw new Error(`SMTP send failed: ${(error as Error).name}`);
    }
  }
}
