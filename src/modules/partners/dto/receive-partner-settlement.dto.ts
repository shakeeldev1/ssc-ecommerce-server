import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ReceivePartnerSettlementDto {
  @ApiPropertyOptional({
    description: 'Admin note, e.g. bank reference. Replaces the existing note.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
