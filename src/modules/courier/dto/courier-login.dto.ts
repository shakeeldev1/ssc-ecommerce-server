import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** An admin creates a login for a courier user. The user verifies their email, then sets their own password. */
export class CreateCourierLoginDto {
  @ApiProperty({ example: 'Bilal Ahmed' })
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  fullName: string;

  @ApiProperty({ example: 'dispatch@tcs.example' })
  @Transform(trimmed)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ required: false, example: '+92 300 1234567' })
  @Transform(trimmed)
  @IsOptional()
  @Matches(/^[+0-9 ()-]{7,32}$/, { message: 'Enter a valid phone number' })
  phone?: string;
}

export class SetCourierLoginStatusDto {
  @ApiProperty({ enum: ['active', 'suspended'] })
  @IsIn(['active', 'suspended'])
  status: 'active' | 'suspended';
}

export class SetCourierAdminDto {
  @ApiProperty({ description: 'Whether this login may manage its courier company’s logins' })
  @IsBoolean()
  isCourierAdmin: boolean;
}
