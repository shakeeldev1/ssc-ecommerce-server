import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { CardActivationModule } from '@/modules/card-activation/card-activation.module';
import { SaleAttributionModule } from '@/modules/sale-attribution/sale-attribution.module';
import { MediaModule } from '@/modules/media/media.module';
import { OtpModule } from '@/modules/otp/otp.module';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { UsersModule } from '@/modules/users/users.module';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerOffer } from '@/modules/partners/entities/partner-offer.entity';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import {
  AdminPartnersController,
  AdminSettlementsController,
} from '@/modules/partners/partners-admin.controller';
import { PartnerCustomerController } from '@/modules/partners/partner-customer.controller';
import {
  AdminPartnerOffersController,
  PartnerOffersController,
} from '@/modules/partners/partner-offers.controller';
import { PartnerOffersService } from '@/modules/partners/services/partner-offers.service';
import { PartnerRedemptionsController } from '@/modules/partners/partner-redemptions.controller';
import { PartnerRedemptionsService } from '@/modules/partners/services/partner-redemptions.service';
import { PartnerReportsController } from '@/modules/partners/partner-reports.controller';
import { PartnerReportsService } from '@/modules/partners/services/partner-reports.service';
import { PartnerSalesCsvService } from '@/modules/partners/services/partner-sales-csv.service';
import { PartnerController } from '@/modules/partners/partner.controller';
import { PartnersPublicController } from '@/modules/partners/partners-public.controller';
import { PartnerLedgerService } from '@/modules/partners/services/partner-ledger.service';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';
import { PartnerSettlementsService } from '@/modules/partners/services/partner-settlements.service';
import { PartnerTeamService } from '@/modules/partners/services/partner-team.service';
import { PartnerCommissionController } from '@/modules/partners/partner-commission.controller';
import { CommissionEngineModule } from '@/modules/commission-engine/commission-engine.module';
import { PartnersService } from '@/modules/partners/services/partners.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Partner,
      PartnerMember,
      PartnerTransaction,
      PartnerSettlement,
      PartnerBranch,
      PartnerOffer,
      SmartCard,
    ]),
    UsersModule,
    OtpModule,
    MediaModule,
    AuditLogModule,
    CardActivationModule,
    SaleAttributionModule,
    CommissionEngineModule,
  ],
  controllers: [
    PartnersPublicController,
    AdminPartnersController,
    AdminSettlementsController,
    PartnerController,
    PartnerCommissionController,
    PartnerCustomerController,
    PartnerOffersController,
    AdminPartnerOffersController,
    PartnerRedemptionsController,
    PartnerReportsController,
  ],
  providers: [
    PartnersService,
    PartnerLedgerService,
    PartnerSalesService,
    PartnerSettlementsService,
    PartnerTeamService,
    PartnerOffersService,
    PartnerRedemptionsService,
    PartnerReportsService,
    PartnerSalesCsvService,
  ],
  exports: [PartnersService],
})
export class PartnersModule {}
