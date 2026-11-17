import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class TrackOrderDto {
  @ApiProperty({ example: 'ORD-M5F3K2-A1B2C3', minLength: 3, maxLength: 40 })
  @Transform(trimString)
  @IsString()
  @Length(3, 40)
  orderNumber: string;

  @ApiProperty({
    description: 'The email address or phone number used at checkout',
    minLength: 3,
    maxLength: 120,
  })
  @Transform(trimString)
  @IsString()
  @Length(3, 120)
  contact: string;
}
