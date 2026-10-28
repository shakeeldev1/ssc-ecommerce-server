import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { ReturnRequestStatus } from '@/modules/returns/enums/return-request-status.enum';

export class DecideReturnRequestDto {
  @ApiProperty({ enum: [ReturnRequestStatus.APPROVED, ReturnRequestStatus.REJECTED] })
  @IsIn([ReturnRequestStatus.APPROVED, ReturnRequestStatus.REJECTED])
  decision: ReturnRequestStatus.APPROVED | ReturnRequestStatus.REJECTED;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({
    description:
      'Required when approving: whether the returned item goes back into sellable stock. Decided by the admin after inspection.',
  })
  @IsOptional()
  @IsBoolean()
  restock?: boolean;
}
