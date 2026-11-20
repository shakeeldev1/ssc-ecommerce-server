import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import { ShippingAddressDto } from '@/modules/orders/dto/shipping-address.dto';
import {
  ACCEPTED_PAYMENT_METHODS,
  PaymentMethod,
} from '@/modules/orders/enums/payment-method.enum';

export class CheckoutDto {
  @ApiProperty({ type: ShippingAddressDto })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;

  @ApiProperty({ enum: ACCEPTED_PAYMENT_METHODS })
  @IsIn(ACCEPTED_PAYMENT_METHODS, {
    message: 'Choose a payment method that is currently available (cash on delivery)',
  })
  paymentMethod: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional({ description: 'An affiliate/referral code, if the buyer came via one' })
  @IsOptional()
  @IsString()
  campaignCode?: string;
}
