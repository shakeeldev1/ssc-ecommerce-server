import { NotificationMessage } from '@/modules/notifications/interfaces/notification-message.interface';
import { NotificationProvider } from '@/modules/notifications/interfaces/notification-provider.interface';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const REQUEST_TIMEOUT_MS = 10_000;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Same Resend account the OTP service uses. Failures carry the HTTP status only, never the body. */
export class ResendNotificationProvider implements NotificationProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: Fetch = (input, init) => fetch(input, init),
  ) {}

  async send(message: NotificationMessage): Promise<void> {
    const response = await this.fetchImpl(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.recipient],
        subject: message.subject,
        text: message.body,
        html: message.html,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Resend send failed: HTTP ${response.status}`);
    }
  }
}
