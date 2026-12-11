import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCourierDto {
  @ApiProperty({ example: 'TCS' })
  @Transform(trimmed)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiProperty({ example: 'TCS', description: 'Upper-case code used on labels and reports' })
  @Transform(trimmed)
  @IsString()
  @Matches(/^[A-Z0-9_-]{2,32}$/, { message: 'Use 2 to 32 capital letters, digits, - or _' })
  code: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(32)
  contactPhone?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  contactEmail?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateCourierDto extends PartialType(CreateCourierDto) {
  @ApiPropertyOptional({ enum: ['active', 'inactive'] })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

/** Cash a courier has paid over. It is applied to the oldest delivered COD shipments first. */
export class RecordRemittanceDto {
  @ApiProperty({ example: 12500 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000000)
  amount: number;

  @ApiPropertyOptional({ example: 'TCS-REM-2026-0412' })
  @Transform(trimmed)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  @ApiPropertyOptional({ description: 'When the courier paid, as an ISO date. Defaults to now.' })
  @IsOptional()
  @IsDateString()
  remittedAt?: string;
}

/** A correction to an existing remittance (H13). Negative reverses allocations; positive settles more COD. */
export class AdjustRemittanceDto {
  @ApiProperty({ example: -500, description: 'Non-zero. Negative reverses part of the remittance.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-100000000)
  @Max(100000000)
  amount: number;

  @ApiProperty({ example: 'Courier double-counted COD for CN-88213' })
  @Transform(trimmed)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
