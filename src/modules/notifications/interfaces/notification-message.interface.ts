import { NotificationChannel } from '@/modules/notifications/enums/notification-channel.enum';
import { NotificationEvent } from '@/modules/notifications/enums/notification-event.enum';

export interface NotificationMessage {
  channel: NotificationChannel;
  /** Email address the message goes to. */
  recipient: string;
  event: NotificationEvent;
  subject: string;
  /** Plain-text alternative. Never include card numbers, addresses or other personal details. */
  body: string;
  /** HTML version of the same content. Every value in it is escaped by the renderer. */
  html: string;
}
