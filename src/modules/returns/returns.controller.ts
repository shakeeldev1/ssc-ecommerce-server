import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import {
  ApproveReturnRequestDto,
  RejectReturnRequestDto,
} from '@/modules/returns/dto/decide-return-request.dto';
import { CreateReturnRequestDto } from '@/modules/returns/dto/create-return-request.dto';
import { ReturnRequest } from '@/modules/returns/entities/return-request.entity';
import { ReturnRequestStatus } from '@/modules/returns/enums/return-request-status.enum';
import { ReturnsService } from '@/modules/returns/returns.service';

@ApiTags('returns')
@ApiBearerAuth()
@Controller()
export class ReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Post('orders/:orderId/returns')
  @ApiOperation({ summary: 'Request a return or exchange for lines of a delivered order' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateReturnRequestDto,
  ): Promise<ReturnRequest> {
    return this.returnsService.create(user.id, orderId, dto);
  }

  @Get('orders/:orderId/returns')
  @ApiOperation({ summary: "List the current user's return/exchange requests for one order" })
  listForOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<ReturnRequest[]> {
    return this.returnsService.listForOrder(user.id, orderId);
  }

  @Get('returns/mine')
  @ApiOperation({ summary: "List the current user's own return/exchange requests" })
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<ReturnRequest[]> {
    return this.returnsService.listMine(user.id);
  }

  @Get('returns/:id')
  @ApiOperation({ summary: 'Get one return/exchange request with its lines' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReturnRequest> {
    return this.returnsService.getForRequester(id, user);
  }

  @Get('admin/returns')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiQuery({ name: 'status', enum: ReturnRequestStatus, required: false })
  @ApiOperation({ summary: 'List return/exchange requests, optionally filtered by status' })
  listAll(
    @Query('status', new ParseEnumPipe(ReturnRequestStatus, { optional: true }))
    status?: ReturnRequestStatus,
  ): Promise<ReturnRequest[]> {
    return this.returnsService.listAll(status);
  }

  @Post('admin/returns/:id/approve')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Approve a request, deciding restock for each returned line' })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveReturnRequestDto,
  ): Promise<ReturnRequest> {
    return this.returnsService.approve(id, user.id, dto);
  }

  @Post('admin/returns/:id/reject')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Reject a return/exchange request' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectReturnRequestDto,
  ): Promise<ReturnRequest> {
    return this.returnsService.reject(id, user.id, dto);
  }
}
