import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  PartnerReportSummary,
  PartnerReportsService,
} from '@/modules/partners/services/partner-reports.service';
import { PartnerSalesCsvService } from '@/modules/partners/services/partner-sales-csv.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { RawResponse } from '@/common/decorators/raw-response.decorator';

/** Partner sales reports: branch and offer totals, and a CSV export. */
@ApiTags('partner-reports')
@ApiBearerAuth()
@Roles(UserRole.PARTNER)
@Controller('partner/reports')
export class PartnerReportsController {
  constructor(
    private readonly reports: PartnerReportsService,
    private readonly csv: PartnerSalesCsvService,
  ) {}

  @Get('summary')
  @ApiQuery({ name: 'from', required: false, example: '2026-11-01' })
  @ApiQuery({ name: 'to', required: false, example: '2026-11-30' })
  @ApiOperation({ summary: 'Totals by branch and by offer for a period (Pakistan dates)' })
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<PartnerReportSummary> {
    return this.reports.summary(user.id, from, to);
  }

  @Get('transactions.csv')
  @RawResponse()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="partner-sales.csv"')
  @ApiQuery({ name: 'from', required: false, example: '2026-11-01' })
  @ApiQuery({ name: 'to', required: false, example: '2026-11-30' })
  @ApiOperation({ summary: 'Export completed sales for a period as CSV' })
  exportCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<string> {
    return this.csv.build(user.id, from, to);
  }
}
