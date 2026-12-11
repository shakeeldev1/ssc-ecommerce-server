import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryModule } from '@/modules/inventory/inventory.module';
import { StockReservation } from '@/modules/inventory/entities/stock-reservation.entity';
import { BackgroundJob } from '@/modules/background-jobs/entities/background-job.entity';
import { BackgroundJobsService } from '@/modules/background-jobs/services/background-jobs.service';
import { BackgroundJobsScheduler } from '@/modules/background-jobs/background-jobs.scheduler';
import { NotificationsModule } from '@/modules/notifications/notifications.module';

@Module({
  imports: [TypeOrmModule.forFeature([BackgroundJob, StockReservation]), InventoryModule, NotificationsModule],
  providers: [BackgroundJobsService, BackgroundJobsScheduler],
  exports: [BackgroundJobsService],
})
export class BackgroundJobsModule {}
