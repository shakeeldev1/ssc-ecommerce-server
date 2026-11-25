import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { SaleAttributionService } from '@/modules/sale-attribution/sale-attribution.service';

/**
 * Admin tools for sale attribution. There is no cron scheduler in this codebase yet
 * (@nestjs/schedule is not installed), so pending attributions are retried by an admin
 * calling this route, or by the scheduler once it is added.
 */
@Controller('admin/sale-attributions')
@Roles(UserRole.SUPER_ADMIN)
export class SaleAttributionController {
  constructor(private readonly saleAttributionService: SaleAttributionService) {}

  @Post('retry-pending')
  @HttpCode(HttpStatus.OK)
  retryPending() {
    return this.saleAttributionService.retryPendingAttributions();
  }
}
