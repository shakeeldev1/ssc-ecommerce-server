import { LegalConsentDto } from '@/common/legal/legal-consent';
import { BLOOD_GROUPS, BloodGroup, IsBloodGroup } from '@/common/blood-group';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

/**
 * Verifies the store OTP and imports the holder's .com account. Blood group is
 * optional here: we already have it from the issuer, and the import UI doesn't
 * ask for it. The person still accepts Terms & Privacy (LegalConsentDto).
 */
export class VerifyAccountImportDto extends LegalConsentDto {
  @ApiProperty({ example: 'holder@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(4, 12)
  @Matches(/^[A-Za-z0-9]+$/, { message: 'code must contain only letters and digits' })
  code: string;

  @ApiProperty({ enum: BLOOD_GROUPS, example: 'O+', required: false })
  @IsOptional()
  @IsBloodGroup()
  bloodGroup?: BloodGroup;
}
