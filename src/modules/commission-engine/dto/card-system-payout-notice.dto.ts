import { ArrayMaxSize, IsArray, IsIn, IsISO8601, IsNumber, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** Body of POST /integrations/card-system/commission-payouts (design 16.3). */
export class CardSystemPayoutNoticeDto {
  @IsUUID()
  eventId: string;

  @IsIn(['school', 'franchise'])
  beneficiaryType: 'school' | 'franchise';

  @IsString()
  @MaxLength(64)
  beneficiaryId: string;

  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID('all', { each: true })
  lineIds: string[];

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  amount: number;

  @IsISO8601()
  paidAt: string;
}
