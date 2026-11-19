import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { SupportAdminController } from '@/modules/support/support-admin.controller';
import { SupportController } from '@/modules/support/support.controller';
import { SupportTicketComment } from '@/modules/support/entities/support-ticket-comment.entity';
import { SupportTicket } from '@/modules/support/entities/support-ticket.entity';
import { SupportService } from '@/modules/support/services/support.service';
import { User } from '@/modules/users/entities/user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([SupportTicket, SupportTicketComment, User]), AuditLogModule],
  controllers: [SupportController, SupportAdminController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
