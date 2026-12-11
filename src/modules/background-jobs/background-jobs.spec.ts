import { describe, expect, it, vi } from 'vitest';
import { BackgroundJobsService } from '@/modules/background-jobs/services/background-jobs.service';
import { BackgroundJobsScheduler } from '@/modules/background-jobs/background-jobs.scheduler';
import { BackgroundJobStatus } from '@/modules/background-jobs/enums/background-job.enum';
import { ReservationStatus } from '@/modules/inventory/enums/reservation-status.enum';

const buildJobs = (queuedRows: Array<{ id: string }>[] = [[]]) => {
  const queue = [...queuedRows];
  const em = {
    query: vi.fn(async () => queue.shift() ?? []),
    update: vi.fn(async () => undefined),
    findOneByOrFail: vi.fn(async (_entity: unknown, where: { id: string }) => ({
      id: where.id,
      type: 'catalog_import_validate',
      payload: {},
    })),
  };
  const jobsRepository = {
    create: vi.fn((x: object) => x),
    save: vi.fn(async (x: object) => ({ id: 'new', ...x })),
    update: vi.fn(async () => undefined),
    findOne: vi.fn(async () => null),
  };
  const dataSource = { transaction: vi.fn(async (cb: (m: typeof em) => unknown) => cb(em)) };
  const service = new BackgroundJobsService(jobsRepository as never, dataSource as never);
  return { service, em, jobsRepository };
};

describe('BackgroundJobsService.claimNext', () => {
  it('claims with FOR UPDATE SKIP LOCKED so two workers never take the same job', async () => {
    const { service, em } = buildJobs([[{ id: 'j1' }]]);
    await service.claimNext();
    const sql = String((em.query.mock.calls[0] as unknown[])[0]);
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(sql).toContain('ORDER BY created_at ASC');
    expect(em.update).toHaveBeenCalledWith(expect.anything(), 'j1', { status: BackgroundJobStatus.RUNNING });
  });

  it('returns null when nothing is queued', async () => {
    const { service, em } = buildJobs([[]]);
    expect(await service.claimNext()).toBeNull();
    expect(em.update).not.toHaveBeenCalled();
  });
});

describe('BackgroundJobsService.processQueued', () => {
  it('stores the status a handler returns', async () => {
    const { service, jobsRepository } = buildJobs([[{ id: 'j1' }], []]);
    service.registerHandler('catalog_import_validate', async () => BackgroundJobStatus.READY);
    const processed = await service.processQueued(3);
    expect(processed).toBe(1);
    expect(jobsRepository.update).toHaveBeenCalledWith('j1', { status: BackgroundJobStatus.READY });
  });

  it('marks a throwing job failed with its error text and carries on with the next job', async () => {
    const { service, jobsRepository } = buildJobs([[{ id: 'bad' }], [{ id: 'good' }], []]);
    service.registerHandler('catalog_import_validate', async (job) => {
      if (job.id === 'bad') throw new Error('file is corrupt');
      return BackgroundJobStatus.READY;
    });
    await service.processQueued(3);
    expect(jobsRepository.update).toHaveBeenCalledWith('bad', {
      status: BackgroundJobStatus.FAILED,
      error: 'file is corrupt',
    });
    expect(jobsRepository.update).toHaveBeenCalledWith('good', { status: BackgroundJobStatus.READY });
  });

  it('fails a job whose type has no handler', async () => {
    const { service, jobsRepository } = buildJobs([[{ id: 'x' }], []]);
    await service.processQueued(1);
    expect(jobsRepository.update).toHaveBeenCalledWith('x', {
      status: BackgroundJobStatus.FAILED,
      error: expect.stringContaining('No handler'),
    });
  });
});

describe('BackgroundJobsScheduler', () => {
  const buildScheduler = (expired: Array<{ id: string }>, failingId?: string) => {
    const jobs = { processQueued: vi.fn(async () => 0) };
    const inventory = {
      releaseReservation: vi.fn(async (id: string) => {
        if (id === failingId) throw new Error('db busy');
      }),
    };
    const reservations = { find: vi.fn(async () => expired) };
    const scheduler = new BackgroundJobsScheduler(
      jobs as never,
      inventory as never,
      { dispatchPending: vi.fn().mockResolvedValue({ sent: 0, failed: 0 }) } as never,
      reservations as never,
    );
    return { scheduler, jobs, inventory, reservations };
  };

  it('the every-minute tick runs queued jobs and then sweeps expired holds', async () => {
    const { scheduler, jobs, reservations } = buildScheduler([]);
    const sweep = vi.spyOn(scheduler, 'sweepExpiredHolds');
    await scheduler.tick();
    expect(jobs.processQueued).toHaveBeenCalledWith(3);
    expect(sweep).toHaveBeenCalledTimes(1);
    const where = (reservations.find.mock.calls[0] as unknown as Array<{ where: { status: unknown } }>)[0].where;
    expect(where.status).toBe(ReservationStatus.ACTIVE);
  });

  it('releases every expired hold through the inventory service', async () => {
    const { scheduler, inventory } = buildScheduler([{ id: 'h1' }, { id: 'h2' }]);
    const released = await scheduler.sweepExpiredHolds();
    expect(released).toBe(2);
    expect(inventory.releaseReservation).toHaveBeenCalledWith('h1');
    expect(inventory.releaseReservation).toHaveBeenCalledWith('h2');
  });

  it('keeps sweeping when one hold cannot be released', async () => {
    const { scheduler } = buildScheduler([{ id: 'h1' }, { id: 'h2' }], 'h1');
    expect(await scheduler.sweepExpiredHolds()).toBe(1);
  });
});
