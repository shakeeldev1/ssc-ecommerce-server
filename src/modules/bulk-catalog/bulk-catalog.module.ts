import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogModule } from '@/modules/catalog/catalog.module';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { VendorsModule } from '@/modules/vendors/vendors.module';
import { BulkCatalogService } from '@/modules/bulk-catalog/services/bulk-catalog.service';
import {
  AdminBulkCatalogController,
  VendorBulkCatalogController,
} from '@/modules/bulk-catalog/controllers/bulk-catalog.controllers';

@Module({
  imports: [TypeOrmModule.forFeature([ProductVariant]), CatalogModule, VendorsModule],
  controllers: [AdminBulkCatalogController, VendorBulkCatalogController],
  providers: [BulkCatalogService],
})
export class BulkCatalogModule {}
