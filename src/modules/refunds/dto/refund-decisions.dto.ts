import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';

export class MarkRefundPaidDto {
  @ApiProperty({ example: 'NIB-20261211-0042', description: 'Bank transfer reference' })
  @IsString()
  @MinLength(3)
  @MaxLength(128)
  reference: string;

  @ApiPropertyOptional({ description: 'Link to the transfer receipt' })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(500)
  proofUrl?: string;
}

export class RejectRefundDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
