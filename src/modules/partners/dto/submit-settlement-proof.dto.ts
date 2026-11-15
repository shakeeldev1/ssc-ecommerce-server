import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Sent with the proof image as multipart form fields. The image itself is the `proof` file. */
export class SubmitSettlementProofDto {
  @ApiPropertyOptional({ description: 'e.g. transaction reference or bank name' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
