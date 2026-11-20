import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { StoreProfileController } from '@/modules/store-profile/store-profile.controller';
import { StoreProfile } from '@/modules/store-profile/entities/store-profile.entity';
import { StoreProfileService } from '@/modules/store-profile/services/store-profile.service';

@Module({
  imports: [TypeOrmModule.forFeature([StoreProfile]), AuditLogModule],
  controllers: [StoreProfileController],
  providers: [StoreProfileService],
  exports: [StoreProfileService],
})
export class StoreProfileModule {}
