import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { ProductApprovalStatus } from '@/modules/catalog/enums/product-approval-status.enum';

/** Admins decide a pending product: approve, reject, or request changes. */
const SETTABLE: readonly ProductApprovalStatus[] = [
  ProductApprovalStatus.APPROVED,
  ProductApprovalStatus.REJECTED,
  ProductApprovalStatus.CHANGES_REQUESTED,
];

const NEEDS_REASON: readonly ProductApprovalStatus[] = [
  ProductApprovalStatus.REJECTED,
  ProductApprovalStatus.CHANGES_REQUESTED,
];

export class UpdateProductApprovalDto {
  @ApiProperty({ enum: SETTABLE })
  @IsIn(SETTABLE as ProductApprovalStatus[])
  status: ProductApprovalStatus;

  @ApiPropertyOptional({
    description: 'Required when rejecting or requesting changes; shown to the vendor.',
  })
  @ValidateIf((dto: UpdateProductApprovalDto) => NEEDS_REASON.includes(dto.status))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason?: string;
}
