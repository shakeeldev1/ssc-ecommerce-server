import { LegalConsentDto } from '@/common/legal/legal-consent';
import { BLOOD_GROUPS, BloodGroup, IsBloodGroup } from '@/common/blood-group';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '@/modules/users/enums/user-role.enum';

export class RegisterDto extends LegalConsentDto {
  @ApiProperty({ example: 'student@example.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: '+923001234567' })
  @IsOptional()
  @IsString()
  phone?: string;

  // bcrypt only uses the first 72 bytes, so a longer password would be silently truncated.
  @ApiProperty({ minLength: 8, maxLength: 72, example: 'P@ssw0rd123' })
  @MinLength(8)
  @MaxLength(72)
  @Matches(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter and one number',
  })
  password: string;

  @ApiProperty({ example: 'Ayesha Khan' })
  @IsString()
  fullName: string;

  @ApiProperty({ enum: BLOOD_GROUPS, example: 'O+' })
  @IsBloodGroup()
  bloodGroup: BloodGroup;

  @ApiProperty({ enum: UserRole, example: UserRole.STUDENT })
  @IsEnum(UserRole)
  role: UserRole;
}
