import { Module } from '@nestjs/common';
import { AdminDashboardController } from '@/modules/admin-dashboard/admin-dashboard.controller';
import { AdminDashboardService } from '@/modules/admin-dashboard/admin-dashboard.service';
import { AdminExportsService } from '@/modules/admin-dashboard/admin-exports.service';

/** Admin home summary and streamed CSV exports. Reads only; every query is an aggregate or a batch. */
@Module({
  controllers: [AdminDashboardController],
  providers: [AdminDashboardService, AdminExportsService],
})
export class AdminDashboardModule {}
