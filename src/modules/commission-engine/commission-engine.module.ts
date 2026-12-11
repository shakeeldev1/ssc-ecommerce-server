import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { AdminCommissionAgreementsController } from './controllers/admin-commission-agreements.controller';
import { AdminPayoutsController } from './controllers/admin-payouts.controller';
import { CardSystemNoticeController } from './controllers/card-system-notice.controller';
import { VendorCommissionController } from './controllers/vendor-commission.controller';
import { CommissionAgreement } from './entities/commission-agreement.entity';
import { CommissionAgreementSplit } from './entities/commission-agreement-split.entity';
import { CommissionLedgerLine } from './entities/commission-ledger-line.entity';
import { CommissionOutboxEvent } from './entities/commission-outbox-event.entity';
import { CommissionPayoutRequest } from './entities/commission-payout-request.entity';
import { ProcessedPayoutNotice } from './entities/processed-payout-notice.entity';
import { VendorPayableAdjustment } from './entities/vendor-payable-adjustment.entity';
import { CardSystemNoticeService } from './services/card-system-notice.service';
import { CommissionAgreementsService } from './services/commission-agreements.service';
import { CommissionLedgerService } from './services/commission-ledger.service';
import { CommissionOutboxService } from './services/commission-outbox.service';
import { PayoutRequestsService } from './services/payout-requests.service';
import { VendorCommissionService } from './services/vendor-commission.service';

@Module({
  imports: [
    ApprovalsModule,
    TypeOrmModule.forFeature([
      CommissionAgreement,
      CommissionAgreementSplit,
      CommissionLedgerLine,
      CommissionOutboxEvent,
      CommissionPayoutRequest,
      ProcessedPayoutNotice,
      VendorPayableAdjustment,
    ]),
    AuditLogModule,
  ],
  controllers: [
    AdminCommissionAgreementsController,
    AdminPayoutsController,
    VendorCommissionController,
    CardSystemNoticeController,
  ],
  providers: [
    CommissionAgreementsService,
    CommissionLedgerService,
    CommissionOutboxService,
    VendorCommissionService,
    PayoutRequestsService,
    CardSystemNoticeService,
  ],
  exports: [
    CommissionAgreementsService,
    CommissionLedgerService,
    CommissionOutboxService,
    VendorCommissionService,
  ],
})
export class CommissionEngineModule {}
