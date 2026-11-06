import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from '@/modules/orders/entities/order.entity';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { Address } from '@/modules/students/entities/address.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { User } from '@/modules/users/entities/user.entity';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { AdminUserDetailsController } from '@/modules/admin-details/admin-user-details.controller';
import { AdminUserDetailsService } from '@/modules/admin-details/admin-user-details.service';

/** Read-only admin detail views that combine data owned by several modules. */
@Module({
  imports: [TypeOrmModule.forFeature([User, StudentProfile, SmartCard, Address, Vendor, Order])],
  controllers: [AdminUserDetailsController],
  providers: [AdminUserDetailsService],
})
export class AdminDetailsModule {}
