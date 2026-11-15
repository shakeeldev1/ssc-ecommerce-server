import { ApiProperty } from '@nestjs/swagger';

export class PartnerApplicationResponseDto {
  @ApiProperty({ example: 'owner@example-shop.pk' })
  email: string;

  @ApiProperty({
    example: 'Application submitted. An OTP has been sent to your email to verify it.',
  })
  message: string;
}
