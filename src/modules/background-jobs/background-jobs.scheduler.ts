import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { BackgroundJobsService } from '@/modules/background-jobs/services/background-jobs.service';
import { InventoryService } from '@/modules/inventory/inventory.service';
import { StockReservation } from '@/modules/inventory/entities/stock-reservation.entity';
import { ReservationStatus } from '@/modules/inventory/enums/reservation-status.enum';
import { NotificationsService } from '@/modules/notifications/notifications.service';

/** Stock holds released per sweep. Remaining expired holds are picked up on the next minute. */
const HOLD_SWEEP_BATCH = 500;

@Injectable()
export class BackgroundJobsScheduler {
  private readonly logger = new Logger(BackgroundJobsScheduler.name);

  constructor(
    private readonly jobs: BackgroundJobsService,
    private readonly inventory: InventoryService,
    private readonly notifications: NotificationsService,
    @InjectRepository(StockReservation)
    private readonly reservations: Repository<StockReservation>,
  ) {}

  /** Every minute: run a few queued jobs and return expired stock holds to available stock. */
  @Cron(CronExpression.EVERY_MINUTE, { name: 'background-jobs-tick' })
  async tick(): Promise<void> {
    await this.jobs.processQueued(3);
    await this.sweepExpiredHolds();
    // Retries emails that failed when first sent. Never throws, so a mail outage cannot stop the other jobs.
    await this.notifications.dispatchPending(50).catch(() => undefined);
  }

  /**
   * Releases active holds whose expiry has passed. Uses the inventory service's own
   * release logic, so stock and reservation status stay consistent.
   */
  async sweepExpiredHolds(): Promise<number> {
    const expired = await this.reservations.find({
      where: { status: ReservationStatus.ACTIVE, expiresAt: LessThan(new Date()) },
      select: { id: true },
      order: { expiresAt: 'ASC' },
      take: HOLD_SWEEP_BATCH,
    });

    let released = 0;
    for (const reservation of expired) {
      try {
        await this.inventory.releaseReservation(reservation.id);
        released += 1;
      } catch (error) {
        this.logger.warn(
          `Could not release expired hold ${reservation.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (released > 0) this.logger.log(`Released ${released} expired stock hold(s)`);
    return released;
  }
}
