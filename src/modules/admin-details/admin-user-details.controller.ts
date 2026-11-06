import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AdminUserDetailsService } from '@/modules/admin-details/admin-user-details.service';
import { AdminUserDetail } from '@/modules/admin-details/interfaces/admin-user-detail.interface';

@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/users')
@Roles(UserRole.SUPER_ADMIN)
export class AdminUserDetailsController {
  constructor(private readonly service: AdminUserDetailsService) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Full detail for one account: profile, cards, addresses, vendor record and orders',
  })
  getDetail(@Param('id', ParseUUIDPipe) id: string): Promise<AdminUserDetail> {
    return this.service.getDetail(id);
  }
}
