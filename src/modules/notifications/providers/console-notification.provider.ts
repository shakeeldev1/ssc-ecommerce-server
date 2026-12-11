import { Injectable, Logger } from '@nestjs/common';
import { NotificationMessage } from '@/modules/notifications/interfaces/notification-message.interface';
import { NotificationProvider } from '@/modules/notifications/interfaces/notification-provider.interface';

/**
 * Development and test only. Logs the event name and nothing else: no recipient, subject or body,
 * since those carry customer contact details. Production refuses to start with this provider.
 */
@Injectable()
export class ConsoleNotificationProvider implements NotificationProvider {
  private readonly logger = new Logger(ConsoleNotificationProvider.name);

  send(message: NotificationMessage): Promise<void> {
    this.logger.log(`[dev] email ${message.event} (not sent)`);
    return Promise.resolve();
  }
}
