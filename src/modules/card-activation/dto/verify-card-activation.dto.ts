import { LegalConsentDto } from '@/common/legal/legal-consent';
import { BLOOD_GROUPS, BloodGroup, IsBloodGroup } from '@/common/blood-group';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches, MinLength } from 'class-validator';

/** Card numbers are printed with spaces (7727 0103 0000 0001); ignore them and dashes. */
const cleanCardNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : value;

export class VerifyCardActivationDto extends LegalConsentDto {
  @ApiProperty({ example: '7727010300000001' })
  @Transform(cleanCardNumber)
  @IsString()
  @MinLength(4)
  cardNumber: string;

  // The issuing system sends an 8-character alphanumeric code (e.g.
  // "A1B2C3D4"); the mock provider uses 6 digits. Accept both.
  @ApiProperty({ example: 'A1B2C3D4' })
  @IsString()
  @Length(4, 12)
  @Matches(/^[A-Za-z0-9]+$/, { message: 'code must contain only letters and digits' })
  code: string;

  @ApiProperty({ enum: BLOOD_GROUPS, example: 'O+' })
  @IsBloodGroup()
  bloodGroup: BloodGroup;
}
