import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CardActivationModule } from '@/modules/card-activation/card-activation.module';
import { CommissionEngineModule } from '@/modules/commission-engine/commission-engine.module';
import { SaleAttribution } from '@/modules/sale-attribution/entities/sale-attribution.entity';
import { SaleAttributionController } from '@/modules/sale-attribution/sale-attribution.controller';
import { SaleAttributionService } from '@/modules/sale-attribution/sale-attribution.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SaleAttribution]),
    CardActivationModule,
    CommissionEngineModule,
  ],
  controllers: [SaleAttributionController],
  providers: [SaleAttributionService],
  exports: [SaleAttributionService],
})
export class SaleAttributionModule {}
