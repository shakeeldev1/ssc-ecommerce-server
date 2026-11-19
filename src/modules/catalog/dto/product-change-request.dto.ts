import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Proposed product values. Leave a field out to keep it as it is; send null to clear description or brand. */
export class ProductChangesDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  brandId?: string | null;

  @IsOptional()
  @IsBoolean()
  isStudentDiscountEligible?: boolean;
}

export class CreateProductChangeRequestDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ProductChangesDto)
  changes: ProductChangesDto;

  /** Optional note for the vendor explaining the change. */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}

export class RejectProductChangeRequestDto {
  /** Required: the vendor must say why they are not making the change. */
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason: string;
}
