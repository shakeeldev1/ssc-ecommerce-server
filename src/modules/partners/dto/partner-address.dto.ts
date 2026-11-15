import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Same cascade as the student registration form: province, region (division), district, tehsil. */
export class PartnerAddressDto {
  @ApiProperty({ example: 'Punjab' })
  @IsString()
  @MaxLength(80)
  province: string;

  @ApiProperty({ example: 'Lahore Division' })
  @IsString()
  @MaxLength(120)
  region: string;

  @ApiProperty({ example: 'Lahore' })
  @IsString()
  @MaxLength(120)
  district: string;

  @ApiProperty({ example: 'Model Town' })
  @IsString()
  @MaxLength(120)
  tehsil: string;

  @ApiProperty({ example: 'Liberty Market' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  place: string;

  @ApiProperty({ example: 'Shop 12, Main Boulevard, Gulberg' })
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  addressLine: string;
}
