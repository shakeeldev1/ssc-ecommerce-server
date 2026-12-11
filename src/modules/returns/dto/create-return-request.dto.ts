import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReturnRequestType } from '@/modules/returns/enums/return-request-type.enum';

export class ReturnItemDto {
  @ApiProperty()
  @IsUUID()
  orderItemId: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(100000)
  quantity: number;

  @ApiProperty({ example: 'Wrong size delivered' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class CreateReturnRequestDto {
  @ApiProperty({ enum: ReturnRequestType })
  @IsEnum(ReturnRequestType)
  type: ReturnRequestType;

  @ApiProperty({ type: [ReturnItemDto] })
  @ValidateNested({ each: true })
  @Type(() => ReturnItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items: ReturnItemDto[];

  @ApiPropertyOptional({ description: 'Required for an EXCHANGE: the variant wanted instead of the single exchanged line' })
  @IsOptional()
  @IsUUID()
  replacementVariantId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
