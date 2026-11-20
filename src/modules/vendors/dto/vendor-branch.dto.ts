import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';

const PHONE_PATTERN = /^[+0-9 ()-]{7,32}$/;

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateVendorBranchDto {
  @ApiProperty({ example: 'Gulberg showroom' })
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiProperty()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  addressLine1: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine2?: string;

  @ApiProperty()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @ApiProperty()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  state: string;

  @ApiPropertyOptional({ example: '54000' })
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'Pakistan' })
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiProperty({ example: '+92 300 1234567' })
  @Transform(trimmed)
  @IsString()
  @Matches(PHONE_PATTERN, { message: 'Enter a valid phone number' })
  phone: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ example: 'Mon–Sat 10:00–20:00' })
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(255)
  operatingHours?: string;
}

export class UpdateVendorBranchDto extends PartialType(CreateVendorBranchDto) {}

export class UpdateVendorBranchStatusDto {
  @ApiProperty({ enum: VendorBranchStatus })
  @IsEnum(VendorBranchStatus)
  status: VendorBranchStatus;
}
