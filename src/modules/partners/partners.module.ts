import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { MediaModule } from '@/modules/media/media.module';
import { OtpModule } from '@/modules/otp/otp.module';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { UsersModule } from '@/modules/users/users.module';
import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import {
  AdminPartnersController,
  AdminSettlementsController,
} from '@/modules/partners/partners-admin.controller';
import { PartnerCustomerController } from '@/modules/partners/partner-customer.controller';
import { PartnerController } from '@/modules/partners/partner.controller';
import { PartnersPublicController } from '@/modules/partners/partners-public.controller';
import { PartnerLedgerService } from '@/modules/partners/services/partner-ledger.service';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';
import { PartnerSettlementsService } from '@/modules/partners/services/partner-settlements.service';
import { PartnerTeamService } from '@/modules/partners/services/partner-team.service';
import { PartnersService } from '@/modules/partners/services/partners.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Partner,
      PartnerMember,
      PartnerTransaction,
      PartnerSettlement,
      SmartCard,
    ]),
    UsersModule,
    OtpModule,
    MediaModule,
    AuditLogModule,
  ],
  controllers: [
    PartnersPublicController,
    AdminPartnersController,
    AdminSettlementsController,
    PartnerController,
    PartnerCustomerController,
  ],
  providers: [
    PartnersService,
    PartnerLedgerService,
    PartnerSalesService,
    PartnerSettlementsService,
    PartnerTeamService,
  ],
  exports: [PartnersService],
})
export class PartnersModule {}
