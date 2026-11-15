import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { ListPartnerTransactionsQueryDto } from '@/modules/partners/dto/list-partner-transactions-query.dto';
import { CustomerPartnerTransactionView } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';

@ApiTags('partner-transactions')
@ApiBearerAuth()
@Roles(UserRole.STUDENT)
@Controller('partner-transactions')
export class PartnerCustomerController {
  constructor(private readonly salesService: PartnerSalesService) {}

  @Get('mine')
  @ApiOperation({ summary: 'Your purchases at partners: partner, bill, discount, net paid, date' })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPartnerTransactionsQueryDto,
  ): Promise<PaginatedResult<CustomerPartnerTransactionView>> {
    return this.salesService.listForCustomer(user.id, query);
  }
}
