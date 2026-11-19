import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SmartCardsModule } from '@/modules/smart-cards/smart-cards.module';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { CardEventsController } from '@/modules/card-events/card-events.controller';
import { CardEventsService } from '@/modules/card-events/card-events.service';
import { CardCorrectionsController } from '@/modules/card-events/card-corrections.controller';
import { ProcessedCardEvent } from '@/modules/card-events/entities/processed-card-event.entity';
import { CardStatusCorrection } from '@/modules/card-events/entities/card-status-correction.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([SmartCard, ProcessedCardEvent, CardStatusCorrection]),
    SmartCardsModule,
  ],
  controllers: [CardEventsController, CardCorrectionsController],
  providers: [CardEventsService],
})
export class CardEventsModule {}
