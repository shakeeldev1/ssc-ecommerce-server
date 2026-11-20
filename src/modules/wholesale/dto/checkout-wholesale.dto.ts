import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, ValidateNested } from 'class-validator';
import { ShippingAddressDto } from '@/modules/orders/dto/shipping-address.dto';
import {
  ACCEPTED_PAYMENT_METHODS,
  PaymentMethod,
} from '@/modules/orders/enums/payment-method.enum';

export class CheckoutWholesaleDto {
  @ApiProperty({ type: ShippingAddressDto })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress: ShippingAddressDto;

  @ApiProperty({ enum: ACCEPTED_PAYMENT_METHODS })
  @IsIn(ACCEPTED_PAYMENT_METHODS, {
    message: 'Choose a payment method that is currently available (cash on delivery)',
  })
  paymentMethod: PaymentMethod;
}
