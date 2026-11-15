import { ApiPropertyOptional } from '@nestjs/swagger';
import { ValidateIf, IsEnum, IsNumber, IsPositive, Max, Min } from 'class-validator';
import { PaymentFrequency } from '@/modules/partners/enums/payment-frequency.enum';

/**
 * Admin-set commercial terms. Every field is optional, but a value that is sent must be valid:
 * null is accepted only for maxDiscountAmount, where it removes the cap.
 */
export class UpdatePartnerTermsDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 100, example: 10 })
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @ApiPropertyOptional({ nullable: true, description: 'Cap per sale. null removes the cap' })
  @ValidateIf((_dto, value: unknown) => value !== undefined && value !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  maxDiscountAmount?: number | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100, example: 5 })
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  commissionPercent?: number;

  @ApiPropertyOptional({ enum: PaymentFrequency })
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsEnum(PaymentFrequency)
  paymentFrequency?: PaymentFrequency;
}
