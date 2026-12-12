import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CartController } from '@/modules/cart/cart.controller';
import { CartService } from '@/modules/cart/cart.service';
import { CartItem } from '@/modules/cart/entities/cart-item.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { PriceTier } from '@/modules/pricing/entities/price-tier.entity';
import { ProductPriceTier } from '@/modules/pricing/entities/product-price-tier.entity';

@Module({
  imports: [TypeOrmModule.forFeature([CartItem, ProductVariant, PriceTier, ProductPriceTier])],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
