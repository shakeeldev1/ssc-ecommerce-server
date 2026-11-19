import { ApiPropertyOptional } from '@nestjs/swagger';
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

/** Profile fields a partner admin may change. Terms and status are admin-only and not here. */
export class UpdatePartnerProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  businessName?: string;

  @ApiPropertyOptional({ enum: PartnerType })
  @IsOptional()
  @IsEnum(PartnerType)
  businessType?: PartnerType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  registrationNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ type: PartnerAddressDto, description: 'Replaces the whole address' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PartnerAddressDto)
  address?: PartnerAddressDto;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeDigits)
  @Matches(PK_CONTACT_PHONE_PATTERN, {
    message: 'publicPhone must be a valid Pakistan phone number',
  })
  publicPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  publicEmail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  ownerFullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeDigits)
  @Matches(CNIC_PATTERN, { message: 'ownerCnic must be a 13-digit number' })
  ownerCnic?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeDigits)
  @Matches(PK_MOBILE_PATTERN, { message: 'ownerMobile must be a valid Pakistan mobile number' })
  ownerMobile?: string;
}
