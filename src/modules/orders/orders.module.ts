import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CardDiscountsModule } from '@/modules/card-discounts/card-discounts.module';
import { CartModule } from '@/modules/cart/cart.module';
import { CommissionModule } from '@/modules/commission/commission.module';
import { CommissionEngineModule } from '@/modules/commission-engine/commission-engine.module';
import { SaleAttributionModule } from '@/modules/sale-attribution/sale-attribution.module';
import { CouponsModule } from '@/modules/coupons/coupons.module';
import { InventoryModule } from '@/modules/inventory/inventory.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { User } from '@/modules/users/entities/user.entity';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { OrderStatusHistory } from '@/modules/orders/entities/order-status-history.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { RefundsModule } from '@/modules/refunds/refunds.module';
import { OrdersController } from '@/modules/orders/orders.controller';
import { OrdersService } from '@/modules/orders/orders.service';
import { OrderDeletionService } from '@/modules/orders/order-deletion.service';
import { TaxModule } from '@/modules/tax/tax.module';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { VendorsModule } from '@/modules/vendors/vendors.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      OrderStatusHistory,
      Product,
      ProductVariant,
      SmartCard,
      StudentProfile,
      User,
    ]),
    CartModule,
    CardDiscountsModule,
    CouponsModule,
    InventoryModule,
    CommissionModule,
    CommissionEngineModule,
    SaleAttributionModule,
    TaxModule,
    NotificationsModule,
    VendorsModule,
    AuditLogModule,
    RefundsModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService, OrderDeletionService],
  exports: [OrdersService],
})
export class OrdersModule {}
