import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import {
  CreateCommissionAgreementDto,
  ListCommissionAgreementsQueryDto,
} from '../dto/commission-agreement.dto';
import {
  AgreementHistoryView,
  AgreementView,
  CommissionAgreementsService,
} from '../services/commission-agreements.service';

/** Admin-only, like the other admin partner routes. */
@ApiTags('Admin commission')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin/commission/agreements')
export class AdminCommissionAgreementsController {
  constructor(private readonly agreements: CommissionAgreementsService) {}

  @Get()
  @ApiOperation({ summary: 'Current commission agreement and its version history for one subject' })
  list(@Query() query: ListCommissionAgreementsQueryDto): Promise<AgreementHistoryView> {
    return this.agreements.listForSubject(query.subjectType, query.subjectId);
  }

  @Post()
  @ApiOperation({ summary: 'Save a new commission version (closes the current one)' })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCommissionAgreementDto,
  ): Promise<AgreementView> {
    return this.agreements.createVersion(dto, actor.id);
  }
}
