import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CreateStaffDto, UpdateStaffDto } from '@/modules/team/dto/create-staff.dto';
import { TeamService } from '@/modules/team/team.service';
import { StaffMember } from '@/modules/team/interfaces/staff-member.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';

@ApiTags('team')
@ApiBearerAuth()
@Controller('team')
@Roles(UserRole.SUPER_ADMIN)
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get()
  @ApiOperation({ summary: 'List staff accounts and their permissions' })
  list(): Promise<StaffMember[]> {
    return this.teamService.list();
  }

  @Post()
  @ApiOperation({ summary: 'Create a staff account with specific permissions' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateStaffDto,
  ): Promise<StaffMember> {
    return this.teamService.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: "Change a staff member's permissions or suspend / reactivate them" })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
  ): Promise<StaffMember> {
    return this.teamService.update(id, dto, user.id);
  }
}
