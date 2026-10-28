import { Body, Controller, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { AssignStudentHierarchyDto } from '@/modules/students/dto/assign-student-hierarchy.dto';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { StudentsService } from '@/modules/students/students.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

@ApiTags('students-admin')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('students/admin')
export class StudentHierarchyAdminController {
  constructor(private readonly studentsService: StudentsService) {}

  @Patch(':userId/hierarchy')
  @ApiOperation({
    summary: "Admin: set a student's school, district and region (these decide commission tiers)",
  })
  assignHierarchy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AssignStudentHierarchyDto,
  ): Promise<StudentProfile> {
    return this.studentsService.assignHierarchy(userId, dto, user.id);
  }
}
