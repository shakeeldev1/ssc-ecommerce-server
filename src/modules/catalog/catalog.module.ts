import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { CommissionEngineModule } from '@/modules/commission-engine/commission-engine.module';
import { InventoryModule } from '@/modules/inventory/inventory.module';
import { MediaModule } from '@/modules/media/media.module';
import { ReviewsModule } from '@/modules/reviews/reviews.module';
import { VendorsModule } from '@/modules/vendors/vendors.module';
import { BrandsController } from '@/modules/catalog/brands.controller';
import { BrandsService } from '@/modules/catalog/brands.service';
import { CategoriesController } from '@/modules/catalog/categories.controller';
import { CategoriesService } from '@/modules/catalog/categories.service';
import { Brand } from '@/modules/catalog/entities/brand.entity';
import { Category } from '@/modules/catalog/entities/category.entity';
import { ProductApprovalHistory } from '@/modules/catalog/entities/product-approval-history.entity';
import { ProductChangeRequest } from '@/modules/catalog/entities/product-change-request.entity';
import { ProductChangeRequestsController } from '@/modules/catalog/product-change-requests.controller';
import { ProductChangeRequestsService } from '@/modules/catalog/product-change-requests.service';
import { ProductImage } from '@/modules/catalog/entities/product-image.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductsController } from '@/modules/catalog/products.controller';
import { ProductsService } from '@/modules/catalog/products.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Brand,
      Category,
      Product,
      ProductVariant,
      ProductImage,
      ProductApprovalHistory,
      ProductChangeRequest,
    ]),
    InventoryModule,
    MediaModule,
    ReviewsModule,
    VendorsModule,
    AuditLogModule,
    CommissionEngineModule,
  ],
  controllers: [
    BrandsController,
    CategoriesController,
    ProductsController,
    ProductChangeRequestsController,
  ],
  providers: [BrandsService, CategoriesService, ProductsService, ProductChangeRequestsService],
  exports: [ProductsService],
})
export class CatalogModule {}
