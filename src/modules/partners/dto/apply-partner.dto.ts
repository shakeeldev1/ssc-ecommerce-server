import { LegalConsentDto } from '@/common/legal/legal-consent';
import { BLOOD_GROUPS, BloodGroup, IsBloodGroup } from '@/common/blood-group';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PartnerType } from '@/modules/partners/enums/partner-type.enum';
import { normalizeDigits } from '@/modules/partners/utils/normalize-digits.transform';
import { PartnerAddressDto } from '@/modules/partners/dto/partner-address.dto';
import {
  CNIC_PATTERN,
  PK_CONTACT_PHONE_PATTERN,
  PK_MOBILE_PATTERN,
} from '@/modules/partners/dto/pakistan-field-patterns';

export class ApplyPartnerDto extends LegalConsentDto {
  // Account
  @ApiProperty({ example: 'owner@example-shop.pk' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  // bcrypt only uses the first 72 bytes, so a longer password would be silently truncated.
  @ApiProperty({ minLength: 8, maxLength: 72, example: 'P@ssw0rd123' })
  @MinLength(8)
  @MaxLength(72)
  @Matches(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter and one number',
  })
  password: string;

  // Owner contact
  @ApiProperty({ enum: BLOOD_GROUPS, example: 'O+' })
  @IsBloodGroup()
  bloodGroup: BloodGroup;

  @ApiProperty({ example: 'Ali Raza' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  ownerFullName: string;

  @ApiProperty({ example: '3520212345678' })
  @Transform(normalizeDigits)
  @Matches(CNIC_PATTERN, { message: 'ownerCnic must be a 13-digit number' })
  ownerCnic: string;

  @ApiProperty({ example: '03001234567' })
  @Transform(normalizeDigits)
  @Matches(PK_MOBILE_PATTERN, { message: 'ownerMobile must be a valid Pakistan mobile number' })
  ownerMobile: string;

  // Business profile
  @ApiProperty({ example: 'Gulberg Grill House' })
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  businessName: string;

  @ApiProperty({ enum: PartnerType })
  @IsEnum(PartnerType)
  businessType: PartnerType;

  @ApiPropertyOptional({ example: 'NTN-1234567-8' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  registrationNumber?: string;

  @ApiPropertyOptional({ example: 'Family restaurant serving BBQ and desi dishes' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ type: PartnerAddressDto })
  @ValidateNested()
  @Type(() => PartnerAddressDto)
  address: PartnerAddressDto;

  // Public contact (shown in the directory)
  @ApiProperty({ example: '042111222333' })
  @Transform(normalizeDigits)
  @Matches(PK_CONTACT_PHONE_PATTERN, {
    message: 'publicPhone must be a valid Pakistan phone number',
  })
  publicPhone: string;

  @ApiProperty({ example: 'hello@example-shop.pk' })
  @IsEmail()
  @MaxLength(255)
  publicEmail: string;
}
