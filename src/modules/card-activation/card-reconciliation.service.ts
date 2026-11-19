import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { Configuration } from '@/config/configuration';
import { msUntilPktTime } from '@/common/utils/pkt-time.util';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { SmartCardsService } from '@/modules/smart-cards/smart-cards.service';
import { CardStatusCorrection } from '@/modules/card-events/entities/card-status-correction.entity';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import {
  STUDENT_SYNC_PROVIDER,
  type StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';

const RECONCILE_HOUR_PKT = 0;
const RECONCILE_MINUTE_PKT = 30;
const PAUSE_BETWEEN_CARDS_MS = 200;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Daily check that SSC's copy of every live card matches the card system.
 * The card system owns status, so SSC is set to what the card system reports.
 * Every correction is recorded for admin review.
 *
 * Runs only when the card system is configured. Pushed events normally keep SSC
 * current; this job catches anything an event missed.
 */
@Injectable()
export class CardReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CardReconciliationService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(CardStatusCorrection)
    private readonly correctionsRepository: Repository<CardStatusCorrection>,
    @InjectRepository(StudentProfile)
    private readonly profilesRepository: Repository<StudentProfile>,
    private readonly smartCards: SmartCardsService,
    @Inject(STUDENT_SYNC_PROVIDER)
    private readonly provider: StudentSyncProvider,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' || !this.isConfigured()) return;
    this.scheduleDaily();
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  private isConfigured(): boolean {
    const external = this.config.get('externalStudentSystem', { infer: true });
    return Boolean(external.baseUrl && external.apiKey);
  }

  private scheduleDaily(): void {
    const delay = msUntilPktTime(RECONCILE_HOUR_PKT, RECONCILE_MINUTE_PKT);
    this.timer = setTimeout(() => {
      void this.runDaily();
      this.scheduleDaily();
    }, delay);
    this.timer.unref();
  }

  private async runDaily(): Promise<void> {
    try {
      const result = await this.reconcile();
      this.logger.log(
        `Daily card reconciliation: checked ${result.checked}, corrected ${result.corrected}`,
      );
    } catch (error) {
      this.logger.error('Daily card reconciliation failed', (error as Error).stack);
    }
  }

  /** Compares every live SSC card with the card system and corrects SSC where they differ. */
  async reconcile(): Promise<{ checked: number; corrected: number }> {
    if (this.running) return { checked: 0, corrected: 0 };
    this.running = true;
    let checked = 0;
    let corrected = 0;

    try {
      const cards = await this.cardsRepository.find({
        where: {
          status: In([SmartCardStatus.ACTIVE, SmartCardStatus.EXPIRED, SmartCardStatus.SUSPENDED]),
        },
      });

      for (const card of cards) {
        try {
          const profile = await this.provider.fetchProfile(card.cardNumber);
          // Backfill the holder identity for accounts linked before it was stored.
          if (profile?.holderId) {
            await this.profilesRepository.update(card.studentProfileId, {
              externalHolderId: profile.holderId,
              externalProvince: profile.province ?? null,
              externalDistrict: profile.district ?? null,
            });
          }
          const previousStatus = card.status;
          const updated = await this.smartCards.applyIssuerState(
            card,
            profile !== null,
            profile
              ? {
                  issuedAt: profile.issuedAt,
                  expiresAt: profile.expiresAt,
                  expired: profile.issuerExpired,
                }
              : { issuedAt: null, expiresAt: null },
          );
          checked += 1;

          if (updated.status !== previousStatus) {
            corrected += 1;
            await this.correctionsRepository.insert({
              cardNumber: card.cardNumber,
              oldStatus: previousStatus,
              newStatus: updated.status,
              source: 'reconciliation',
            });
          }
        } catch (error) {
          // One card that cannot be checked must not stop the run; it is retried tomorrow.
          this.logger.warn(
            `Reconciliation skipped card ${card.cardNumber}: ${(error as Error).message}`,
          );
        }
        await sleep(PAUSE_BETWEEN_CARDS_MS);
      }
    } finally {
      this.running = false;
    }

    return { checked, corrected };
  }
}
