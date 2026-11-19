import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class CancelPartnerSaleDto {
  @ApiProperty({ example: 'Wrong bill amount entered' })
  @IsString()
  @Length(3, 500)
  reason: string;
}
