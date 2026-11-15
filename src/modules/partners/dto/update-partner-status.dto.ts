import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PartnerStatus } from '@/modules/partners/enums/partner-status.enum';

export class UpdatePartnerStatusDto {
  @ApiProperty({
    enum: [PartnerStatus.APPROVED, PartnerStatus.REJECTED, PartnerStatus.SUSPENDED],
    description: 'approved (also reactivates), rejected, or suspended',
  })
  @IsEnum(PartnerStatus)
  status: PartnerStatus;

  @ApiPropertyOptional({ description: 'Required when rejecting' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
