import { ApiPropertyOptional, PartialType, ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class CreatePartnerBranchDto {
  @ApiProperty({ example: 'Gulberg outlet' })
  @IsString()
  @Length(2, 160)
  name: string;

  /** Must be a district from the area list. The server matches the official spelling. */
  @ApiProperty({ example: 'Lahore' })
  @IsString()
  @Length(2, 120)
  district: string;

  @ApiPropertyOptional({ example: 'Lahore City' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  tehsil?: string;

  @ApiProperty({ example: '12 Main Boulevard, Gulberg III' })
  @IsString()
  @Length(3, 300)
  addressLine: string;

  @ApiPropertyOptional({ example: '03001234567' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;
}

export class UpdatePartnerBranchDto extends PartialType(CreatePartnerBranchDto) {
  @ApiPropertyOptional({ description: 'Inactive branches cannot record sales' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
