import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';

export class DiscountCampaignAudienceDto {
  @IsOptional()
  @IsArray()
  @IsEnum(ExternalHolderType, { each: true })
  holderTypes?: ExternalHolderType[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  provinces?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  districts?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  cities?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  schools?: string[];

  /** Named holders, by card-system holder ID. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  holderIds?: string[];
}

export class CreateDiscountCampaignDto {
  @IsString()
  @Length(2, 120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  /** 'percent': value is 0–100. 'fixed': value is PKR off. */
  @IsIn(['percent', 'fixed'])
  discountType: 'percent' | 'fixed';

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  value: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  maxDiscountPerOrder?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  budgetTotal?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  perPersonLimit?: number | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsOptional()
  @IsInt()
  @Min(-100)
  @Max(100)
  priority?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountCampaignAudienceDto)
  audience?: DiscountCampaignAudienceDto;

  @IsOptional()
  @IsIn(['all_eligible', 'category'])
  productScope?: 'all_eligible' | 'category';

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;
}

export class UpdateDiscountCampaignDto extends PartialType(CreateDiscountCampaignDto) {}

export class SetDiscountCampaignStatusDto {
  @IsIn(['active', 'paused', 'ended'])
  status: 'active' | 'paused' | 'ended';
}
