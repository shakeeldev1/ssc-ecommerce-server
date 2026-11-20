import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import {
  CreateVendorBranchDto,
  UpdateVendorBranchDto,
  UpdateVendorBranchStatusDto,
} from '@/modules/vendors/dto/vendor-branch.dto';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** A vendor manages only their own branches. The branch id is always checked against the session's vendor. */
@ApiTags('vendors')
@ApiBearerAuth()
@Controller('vendors/me/branches')
export class VendorBranchesController {
  constructor(private readonly branchesService: VendorBranchesService) {}

  @Get()
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: list own branches, main branch first' })
  list(@CurrentUser() user: AuthenticatedUser): Promise<VendorBranch[]> {
    return this.branchesService.listMine(user.id);
  }

  @Post()
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: add a branch' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateVendorBranchDto,
  ): Promise<VendorBranch> {
    return this.branchesService.createForUser(user.id, dto);
  }

  @Patch(':id')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: edit a branch (name, address, contact, hours)' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVendorBranchDto,
  ): Promise<VendorBranch> {
    return this.branchesService.updateForUser(user.id, id, dto);
  }

  @Patch(':id/status')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: activate or deactivate a branch' })
  setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVendorBranchStatusDto,
  ): Promise<VendorBranch> {
    return this.branchesService.setStatusForUser(user.id, id, dto.status);
  }

  @Patch(':id/main')
  @Roles(UserRole.VENDOR, UserRole.WHOLESALE_VENDOR)
  @ApiOperation({ summary: 'Vendor: make a branch the main branch' })
  setMain(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<VendorBranch> {
    return this.branchesService.setMainForUser(user.id, id);
  }
}
