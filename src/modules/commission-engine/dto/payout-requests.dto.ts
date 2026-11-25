import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { PayoutRequestStatus } from '../entities/commission-payout-request.entity';

const PAYOUT_STATUSES: PayoutRequestStatus[] = ['requested', 'approved', 'paid', 'rejected'];

/** GET /admin/commission/payout-requests?status= */
export class ListPayoutRequestsQueryDto {
  @IsOptional()
  @IsIn(PAYOUT_STATUSES)
  status?: PayoutRequestStatus;
}

/** POST /admin/commission/payout-requests/:id/reject */
export class RejectPayoutRequestDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

/** POST /admin/commission/payout-requests/:id/mark-paid */
export class MarkPayoutPaidDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  reference: string;

  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(500)
  proofUrl?: string;
}

/** GET /vendor/commission/lines?page&limit */
export class VendorCommissionLinesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
