import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { SPLIT_BENEFICIARY_TYPES, VALUE_TYPES, SUBJECT_TYPES } from '../enums/commission.enums';
import type {
  CommissionSubjectType,
  CommissionValueType,
  SplitBeneficiaryType,
} from '../enums/commission.enums';

export class AgreementSplitDto {
  @IsIn(SPLIT_BENEFICIARY_TYPES as unknown as string[])
  beneficiaryType: SplitBeneficiaryType;

  @IsIn(VALUE_TYPES as unknown as string[])
  valueType: CommissionValueType;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  value: number;
}

/** POST /admin/commission/agreements: a new version for a subject (partner in v1). */
export class CreateCommissionAgreementDto {
  @IsIn(SUBJECT_TYPES as unknown as string[])
  subjectType: CommissionSubjectType;

  @IsUUID()
  subjectId: string;

  @IsIn(VALUE_TYPES as unknown as string[])
  totalType: CommissionValueType;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100000)
  totalValue: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;

  @IsArray()
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => AgreementSplitDto)
  splits: AgreementSplitDto[];
}

/** GET /admin/commission/agreements?subjectType=partner&subjectId=... */
export class ListCommissionAgreementsQueryDto {
  @IsIn(SUBJECT_TYPES as unknown as string[])
  subjectType: CommissionSubjectType;

  @IsUUID()
  subjectId: string;
}
