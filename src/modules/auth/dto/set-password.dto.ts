import { ApiProperty } from '@nestjs/swagger';
import { Matches, MaxLength, MinLength } from 'class-validator';

export class SetPasswordDto {
  // bcrypt only uses the first 72 bytes, so a longer password would be silently truncated.
  @ApiProperty({ minLength: 8, maxLength: 72, example: 'P@ssw0rd123' })
  @MinLength(8)
  @MaxLength(72)
  @Matches(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter and one number',
  })
  password: string;
}
