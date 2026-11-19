import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@/modules/auth/decorators/require-permission.decorator';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  CreateProductChangeRequestDto,
  RejectProductChangeRequestDto,
} from '@/modules/catalog/dto/product-change-request.dto';
import { ProductChangeRequest } from '@/modules/catalog/entities/product-change-request.entity';
import { ProductChangeRequestStatus } from '@/modules/catalog/enums/product-change-request-status.enum';
import { ProductChangeRequestsService } from '@/modules/catalog/product-change-requests.service';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const CATALOG_MANAGERS = [UserRole.SUPER_ADMIN, UserRole.VENDOR, UserRole.WHOLESALE_VENDOR];
const VENDOR_ROLES = [UserRole.VENDOR, UserRole.WHOLESALE_VENDOR];

@ApiTags('catalog-product-change-requests')
@Controller('catalog')
export class ProductChangeRequestsController {
  constructor(private readonly changeRequests: ProductChangeRequestsService) {}

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post('products/:id/change-requests')
  @ApiOperation({ summary: 'Admin: ask the vendor to change one of their products' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateProductChangeRequestDto,
  ): Promise<ProductChangeRequest> {
    return this.changeRequests.create(id, dto, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @Get('products/:id/change-requests')
  @ApiOperation({ summary: 'Change request history for one product' })
  listForProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductChangeRequest[]> {
    return this.changeRequests.listForProduct(id, user);
  }

  @ApiBearerAuth()
  @Roles(...VENDOR_ROLES)
  @Get('change-requests/incoming')
  @ApiQuery({ name: 'status', required: false, enum: ProductChangeRequestStatus })
  @ApiOperation({ summary: 'Vendor: change requests on your products' })
  listIncoming(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
  ): Promise<ProductChangeRequest[]> {
    return this.changeRequests.listIncoming(user, parseStatus(status));
  }

  @ApiBearerAuth()
  @Roles(...VENDOR_ROLES)
  @Post('change-requests/:id/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Vendor: accept a change request and apply it to your product' })
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductChangeRequest> {
    return this.changeRequests.accept(id, user);
  }

  @ApiBearerAuth()
  @Roles(...VENDOR_ROLES)
  @Post('change-requests/:id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Vendor: reject a change request with a reason' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectProductChangeRequestDto,
  ): Promise<ProductChangeRequest> {
    return this.changeRequests.reject(id, dto.reason, user);
  }

  @ApiBearerAuth()
  @Roles(...CATALOG_MANAGERS)
  @RequirePermission(Permission.PRODUCTS)
  @Post('change-requests/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: withdraw a change request the vendor has not answered' })
  withdraw(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductChangeRequest> {
    return this.changeRequests.withdraw(id, user);
  }
}

const parseStatus = (status: string | undefined): ProductChangeRequestStatus | undefined => {
  if (status === undefined || status === '') return undefined;
  const allowed = Object.values(ProductChangeRequestStatus) as string[];
  if (!allowed.includes(status)) {
    throw new BadRequestException(`status must be one of: ${allowed.join(', ')}`);
  }
  return status as ProductChangeRequestStatus;
};
