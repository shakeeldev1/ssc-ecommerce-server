import { Module } from '@nestjs/common';
import { ApprovalsService } from '@/modules/approvals/approvals.service';

@Module({
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}
