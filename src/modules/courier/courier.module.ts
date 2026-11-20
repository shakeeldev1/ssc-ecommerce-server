import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { CodRemittanceAllocation } from '@/modules/courier/entities/cod-remittance-allocation.entity';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { CourierAccountsController } from '@/modules/courier/courier-accounts.controller';
import { CourierPortalController } from '@/modules/courier/courier-portal.controller';
import { CouriersController } from '@/modules/courier/couriers.controller';
import { VendorShipmentsController } from '@/modules/courier/vendor-shipments.controller';
import { VendorShipmentsService } from '@/modules/courier/services/vendor-shipments.service';
import { LabelsManifestService } from '@/modules/courier/services/labels-manifest.service';
import { VendorsModule } from '@/modules/vendors/vendors.module';
import { ShipmentsController } from '@/modules/courier/shipments.controller';
import { CourierAccountsService } from '@/modules/courier/services/courier-accounts.service';
import { CourierPortalService } from '@/modules/courier/services/courier-portal.service';
import { CouriersService } from '@/modules/courier/services/couriers.service';
import { ShipmentsService } from '@/modules/courier/services/shipments.service';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { OrdersModule } from '@/modules/orders/orders.module';
import { OtpModule } from '@/modules/otp/otp.module';
import { StoreProfileModule } from '@/modules/store-profile/store-profile.module';
import { User } from '@/modules/users/entities/user.entity';
import { UsersModule } from '@/modules/users/users.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CourierCompany,
      Shipment,
      ShipmentEvent,
      CodRemittance,
      CodRemittanceAllocation,
      Order,
      OrderItem,
      User,
    ]),
    AuditLogModule,
    UsersModule,
    OtpModule,
    StoreProfileModule,
    OrdersModule,
    VendorsModule,
  ],
  controllers: [
    CouriersController,
    ShipmentsController,
    CourierAccountsController,
    CourierPortalController,
    VendorShipmentsController,
  ],
  providers: [
    CouriersService,
    ShipmentsService,
    CourierAccountsService,
    CourierPortalService,
    VendorShipmentsService,
    LabelsManifestService,
  ],
  exports: [ShipmentsService],
})
export class CourierModule {}
