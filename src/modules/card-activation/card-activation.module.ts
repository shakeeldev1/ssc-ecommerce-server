import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Configuration } from '@/config/configuration';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { CardStatusCorrection } from '@/modules/card-events/entities/card-status-correction.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { CardReconciliationService } from '@/modules/card-activation/card-reconciliation.service';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { AuthModule } from '@/modules/auth/auth.module';
import { CardActivationController } from '@/modules/card-activation/card-activation.controller';
import { CardActivationService } from '@/modules/card-activation/card-activation.service';
import {
  STUDENT_SYNC_PROVIDER,
  StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { HttpStudentSyncProvider } from '@/modules/card-activation/providers/http-student-sync.provider';
import { MockStudentSyncProvider } from '@/modules/card-activation/providers/mock-student-sync.provider';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { OtpModule } from '@/modules/otp/otp.module';
import { SmartCardsModule } from '@/modules/smart-cards/smart-cards.module';
import { StudentsModule } from '@/modules/students/students.module';
import { UsersModule } from '@/modules/users/users.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([SmartCard, CardStatusCorrection, StudentProfile]),
    UsersModule,
    StudentsModule,
    SmartCardsModule,
    AuthModule,
    AuditLogModule,
    NotificationsModule,
    OtpModule,
  ],
  controllers: [CardActivationController],
  providers: [
    CardActivationService,
    CardReconciliationService,
    HttpStudentSyncProvider,
    MockStudentSyncProvider,
    {
      provide: STUDENT_SYNC_PROVIDER,
      inject: [ConfigService, HttpStudentSyncProvider, MockStudentSyncProvider],
      useFactory: (
        configService: ConfigService<Configuration, true>,
        httpProvider: HttpStudentSyncProvider,
        mockProvider: MockStudentSyncProvider,
      ): StudentSyncProvider => {
        const { baseUrl, apiKey } = configService.get('externalStudentSystem', { infer: true });
        if (baseUrl && apiKey) {
          return httpProvider;
        }
        // The mock accepts any card number and logs its one-time codes, so it must never serve production.
        if (configService.get('app', { infer: true }).env === 'production') {
          throw new Error(
            'Production requires EXTERNAL_STUDENT_SYSTEM_BASE_URL and EXTERNAL_STUDENT_SYSTEM_API_KEY. Refusing to start with the mock card provider.',
          );
        }
        return mockProvider;
      },
    },
  ],
  exports: [STUDENT_SYNC_PROVIDER],
})
export class CardActivationModule {}
