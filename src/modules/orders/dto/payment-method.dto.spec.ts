import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CheckoutDto } from '@/modules/orders/dto/checkout.dto';
import {
  ACCEPTED_PAYMENT_METHODS,
  PaymentMethod,
} from '@/modules/orders/enums/payment-method.enum';
import { CheckoutWholesaleDto } from '@/modules/wholesale/dto/checkout-wholesale.dto';

const address = {
  fullName: 'Ali Raza',
  phone: '03001234567',
  line1: 'House 1, Street 2',
  city: 'Lahore',
  state: 'Punjab',
  country: 'Pakistan',
};

const paymentErrors = async (
  dto: typeof CheckoutDto | typeof CheckoutWholesaleDto,
  paymentMethod: string,
) => {
  const instance = plainToInstance(dto, { shippingAddress: address, paymentMethod });
  const errors = await validate(instance as object);
  return errors.filter((error) => error.property === 'paymentMethod');
};

describe('checkout payment method', () => {
  it('launches with cash on delivery as the only accepted method', () => {
    expect(ACCEPTED_PAYMENT_METHODS).toEqual([PaymentMethod.CASH_ON_DELIVERY]);
  });

  it('accepts cash on delivery at retail checkout', async () => {
    expect(await paymentErrors(CheckoutDto, 'cod')).toHaveLength(0);
  });

  it('rejects the online stub at retail checkout, whatever the environment flag says', async () => {
    expect(await paymentErrors(CheckoutDto, 'online_stub')).toHaveLength(1);
  });

  it('accepts cash on delivery at wholesale checkout', async () => {
    expect(await paymentErrors(CheckoutWholesaleDto, 'cod')).toHaveLength(0);
  });

  it('rejects the online stub at wholesale checkout', async () => {
    expect(await paymentErrors(CheckoutWholesaleDto, 'online_stub')).toHaveLength(1);
  });
});
