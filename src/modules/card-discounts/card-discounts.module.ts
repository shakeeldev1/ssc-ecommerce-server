import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { CardDiscountsController } from '@/modules/card-discounts/card-discounts.controller';
import { CardDiscountsService } from '@/modules/card-discounts/card-discounts.service';
import { DiscountCampaign } from '@/modules/card-discounts/entities/discount-campaign.entity';
import { DiscountCampaignUsage } from '@/modules/card-discounts/entities/discount-campaign-usage.entity';
import { CartModule } from '@/modules/cart/cart.module';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { User } from '@/modules/users/entities/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DiscountCampaign,
      DiscountCampaignUsage,
      StudentProfile,
      SmartCard,
      User,
      ProductVariant,
    ]),
    AuditLogModule,
    CartModule,
  ],
  controllers: [CardDiscountsController],
  providers: [CardDiscountsService],
  exports: [CardDiscountsService],
})
export class CardDiscountsModule {}
