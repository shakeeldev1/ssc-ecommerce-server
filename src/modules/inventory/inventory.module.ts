import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogModule } from '@/modules/audit-log/audit-log.module';
import { ProductVariant } from '@/modules/catalog/entities/product-variant.entity';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { StockReservation } from '@/modules/inventory/entities/stock-reservation.entity';
import { InventoryController } from '@/modules/inventory/inventory.controller';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { VendorStockController } from '@/modules/inventory/vendor-stock.controller';
import { VendorStockService } from '@/modules/inventory/vendor-stock.service';
import { VendorsModule } from '@/modules/vendors/vendors.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Inventory, InventoryAdjustment, StockReservation, ProductVariant]),
    AuditLogModule,
    VendorsModule,
  ],
  controllers: [InventoryController, VendorStockController],
  providers: [InventoryService, VendorStockService],
  exports: [InventoryService],
})
export class InventoryModule {}
