import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UpdateStoreProfileDto } from '@/modules/store-profile/dto/store-profile.dto';
import { StoreProfile } from '@/modules/store-profile/entities/store-profile.entity';
import { StoreProfileService } from '@/modules/store-profile/services/store-profile.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/** The store's business details, including where couriers collect its parcels. Super admin only. */
@ApiTags('store-profile')
@ApiBearerAuth()
@Controller('store-profile')
export class StoreProfileController {
  constructor(private readonly storeProfile: StoreProfileService) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'The store’s details and dispatch address' })
  get(): Promise<StoreProfile | null> {
    return this.storeProfile.get();
  }

  @Put()
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Set the store’s details and dispatch address' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateStoreProfileDto,
  ): Promise<StoreProfile> {
    return this.storeProfile.update(user, dto);
  }
}
