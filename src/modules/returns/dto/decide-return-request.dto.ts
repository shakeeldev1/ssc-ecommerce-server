import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsBoolean, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ApproveReturnItemDto {
  @ApiProperty()
  @IsUUID()
  returnItemId: string;

  @ApiProperty({ description: 'Whether the returned item goes back into sellable stock, decided after inspection' })
  @IsBoolean()
  restock: boolean;
}

export class ApproveReturnRequestDto {
  @ApiProperty({ type: [ApproveReturnItemDto] })
  @ValidateNested({ each: true })
  @Type(() => ApproveReturnItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items: ApproveReturnItemDto[];
}

export class RejectReturnRequestDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
