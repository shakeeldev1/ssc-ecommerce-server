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
import { ShipmentsController } from '@/modules/courier/shipments.controller';
import { CourierAccountsService } from '@/modules/courier/services/courier-accounts.service';
import { CourierPortalService } from '@/modules/courier/services/courier-portal.service';
import { CouriersService } from '@/modules/courier/services/couriers.service';
import { ShipmentsService } from '@/modules/courier/services/shipments.service';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { OtpModule } from '@/modules/otp/otp.module';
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
  ],
  controllers: [
    CouriersController,
    ShipmentsController,
    CourierAccountsController,
    CourierPortalController,
  ],
  providers: [CouriersService, ShipmentsService, CourierAccountsService, CourierPortalService],
  exports: [ShipmentsService],
})
export class CourierModule {}
