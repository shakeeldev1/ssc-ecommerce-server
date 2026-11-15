import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { normalizeDigits } from '@/modules/partners/utils/normalize-digits.transform';
import { PK_MOBILE_PATTERN } from '@/modules/partners/dto/pakistan-field-patterns';

/**
 * Adds a manager by email. An existing partner-role account is linked as-is. For an unknown email,
 * fullName is required and an account is created that must be verified by OTP and then given its
 * own password, the same way card-activated accounts set theirs.
 */
export class AddPartnerMemberDto {
  @ApiProperty({ example: 'manager@example-shop.pk' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ description: 'Required when the email is not yet registered' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeDigits)
  @Matches(PK_MOBILE_PATTERN, { message: 'phone must be a valid Pakistan mobile number' })
  phone?: string;
}
