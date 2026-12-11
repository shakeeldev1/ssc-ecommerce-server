import { Module } from '@nestjs/common';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { RefundsController } from '@/modules/refunds/refunds.controller';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RefundsService } from '@/modules/refunds/refunds.service';

@Module({
  imports: [ApprovalsModule, AuditLogModule, NotificationsModule],
  controllers: [RefundsController],
  providers: [RefundsService],
  exports: [RefundsService],
})
export class RefundsModule {}
