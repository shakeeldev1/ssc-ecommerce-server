import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { MediaModule } from '@/modules/media/media.module';
import { OtpModule } from '@/modules/otp/otp.module';
import { UsersModule } from '@/modules/users/users.module';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { VendorDocument } from '@/modules/vendors/entities/vendor-document.entity';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { VendorBranchesController } from '@/modules/vendors/vendor-branches.controller';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { VendorsController } from '@/modules/vendors/vendors.controller';
import { AdminVendorsController } from '@/modules/vendors/admin-vendors.controller';
import { VendorsService } from '@/modules/vendors/vendors.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Vendor, VendorDocument, VendorBranch]),
    UsersModule,
    OtpModule,
    MediaModule,
    AuditLogModule,
  ],
  controllers: [VendorsController, VendorBranchesController, AdminVendorsController],
  providers: [VendorsService, VendorBranchesService],
  exports: [VendorsService, VendorBranchesService],
})
export class VendorsModule {}
