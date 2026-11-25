import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackgroundJobsModule } from '@/modules/background-jobs/background-jobs.module';
import { CatalogModule } from '@/modules/catalog/catalog.module';
import { Category } from '@/modules/catalog/entities/category.entity';
import { Brand } from '@/modules/catalog/entities/brand.entity';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { VendorsModule } from '@/modules/vendors/vendors.module';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { User } from '@/modules/users/entities/user.entity';
import { CatalogImportRow } from '@/modules/catalog-imports/entities/catalog-import-row.entity';
import { CatalogImportsService } from '@/modules/catalog-imports/services/catalog-imports.service';
import { CatalogImageBatchService } from '@/modules/catalog-imports/services/catalog-image-batch.service';
import { VendorCatalogImportsController } from '@/modules/catalog-imports/controllers/vendor-catalog-imports.controller';
import { AdminCatalogImportsController } from '@/modules/catalog-imports/controllers/admin-catalog-imports.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([CatalogImportRow, Category, Brand, ProductVariant, Vendor, User]),
    CatalogModule,
    VendorsModule,
    BackgroundJobsModule,
  ],
  controllers: [VendorCatalogImportsController, AdminCatalogImportsController],
  providers: [CatalogImportsService, CatalogImageBatchService],
})
export class CatalogImportsModule {}
