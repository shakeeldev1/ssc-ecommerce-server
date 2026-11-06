import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Permission } from '@/modules/team/enums/permission.enum';

export class CreateStaffDto {
  @ApiProperty({ example: 'ayesha@example.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'Ayesha Khan' })
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  fullName: string;

  @ApiProperty({
    description: 'Initial password, shared with the staff member. 12 to 72 characters.',
  })
  @IsString()
  @MinLength(12)
  @MaxLength(72)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'Password must contain an upper-case letter, a lower-case letter and a number',
  })
  password: string;

  @ApiProperty({ enum: Permission, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsEnum(Permission, { each: true })
  permissions: Permission[];
}

export class UpdateStaffDto {
  @ApiPropertyOptional({ enum: Permission, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsEnum(Permission, { each: true })
  permissions?: Permission[];

  @ApiPropertyOptional({ enum: ['active', 'suspended'] })
  @IsEnum(['active', 'suspended'] as const)
  status?: 'active' | 'suspended';
}
