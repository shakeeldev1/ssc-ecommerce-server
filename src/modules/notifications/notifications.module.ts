import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Configuration } from '@/config/configuration';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { NOTIFICATION_PROVIDER } from '@/modules/notifications/interfaces/notification-provider.interface';
import { createNotificationProvider } from '@/modules/notifications/providers/notification-provider.factory';

@Module({
  providers: [
    NotificationsService,
    {
      provide: NOTIFICATION_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Configuration, true>) =>
        createNotificationProvider(
          config.get('email', { infer: true }),
          config.get('app', { infer: true }).env,
        ),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
