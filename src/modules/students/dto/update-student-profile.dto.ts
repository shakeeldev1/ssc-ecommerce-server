import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional } from 'class-validator';
import { Gender } from '@/modules/students/enums/gender.enum';
import { BLOOD_GROUPS, BloodGroup, IsBloodGroup } from '@/common/blood-group';

/**
 * Personal details a student may edit. School, district and region are not here: they decide
 * which commissions apply, so only an admin assigns them (see AssignStudentHierarchyDto).
 */
export class UpdateStudentProfileDto {
  @ApiPropertyOptional({ example: '2005-06-15' })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiPropertyOptional({ enum: Gender })
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @ApiPropertyOptional({ enum: BLOOD_GROUPS, example: 'O+' })
  @IsOptional()
  @IsBloodGroup()
  bloodGroup?: BloodGroup;
}
