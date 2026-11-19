import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

/** Card numbers are printed with spaces (7727 0103 0000 0001); ignore them and dashes. */
const cleanCardNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : value;

export class RequestCardOtpDto {
  @ApiProperty({ example: '7727010300000001' })
  @Transform(cleanCardNumber)
  @IsString()
  @MinLength(4)
  cardNumber: string;
}
