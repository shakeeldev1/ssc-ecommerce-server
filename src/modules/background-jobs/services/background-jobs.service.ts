import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { BackgroundJob } from '@/modules/background-jobs/entities/background-job.entity';
import { BackgroundJobStatus } from '@/modules/background-jobs/enums/background-job.enum';

/**
 * A handler runs one job and returns the status the job should end in
 * (READY for validation, DONE for commit). Throwing marks the job FAILED.
 */
export type BackgroundJobHandler = (job: BackgroundJob) => Promise<BackgroundJobStatus>;

export interface EnqueueJobInput {
  type: string;
  payload: Record<string, unknown>;
  createdByUserId: string;
  vendorId?: string | null;
  total?: number;
}

@Injectable()
export class BackgroundJobsService {
  private readonly logger = new Logger(BackgroundJobsService.name);
  private readonly handlers = new Map<string, BackgroundJobHandler>();

  constructor(
    @InjectRepository(BackgroundJob)
    private readonly jobsRepository: Repository<BackgroundJob>,
    private readonly dataSource: DataSource,
  ) {}

  registerHandler(type: string, handler: BackgroundJobHandler): void {
    this.handlers.set(type, handler);
  }

  async enqueue(input: EnqueueJobInput): Promise<BackgroundJob> {
    const job = this.jobsRepository.create({
      type: input.type,
      payload: input.payload,
      status: BackgroundJobStatus.QUEUED,
      progress: 0,
      total: input.total ?? 0,
      createdByUserId: input.createdByUserId,
      vendorId: input.vendorId ?? null,
      error: null,
    });
    return this.jobsRepository.save(job);
  }

  /**
   * Claims the oldest queued job. FOR UPDATE SKIP LOCKED means two workers never claim
   * the same job, and a locked row is skipped rather than waited on.
   */
  async claimNext(): Promise<BackgroundJob | null> {
    return this.dataSource.transaction(async (em) => {
      const rows = (await em.query(
        `SELECT id FROM background_jobs
          WHERE status = $1
          ORDER BY created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
        [BackgroundJobStatus.QUEUED],
      )) as Array<{ id: string }>;
      if (rows.length === 0) return null;

      await em.update(BackgroundJob, rows[0].id, { status: BackgroundJobStatus.RUNNING });
      return em.findOneByOrFail(BackgroundJob, { id: rows[0].id });
    });
  }

  /** Runs up to `maxJobs` queued jobs. A failing job is recorded and the loop continues. */
  async processQueued(maxJobs = 3): Promise<number> {
    let processed = 0;
    for (let i = 0; i < maxJobs; i += 1) {
      const job = await this.claimNext();
      if (!job) break;
      processed += 1;
      await this.runJob(job);
    }
    return processed;
  }

  private async runJob(job: BackgroundJob): Promise<void> {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      await this.setStatus(job.id, BackgroundJobStatus.FAILED, `No handler for job type ${job.type}`);
      return;
    }
    try {
      const finalStatus = await handler(job);
      await this.setStatus(job.id, finalStatus);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Job ${job.id} (${job.type}) failed: ${message}`);
      await this.setStatus(job.id, BackgroundJobStatus.FAILED, message);
    }
  }

  /** Fire-and-forget processing right after enqueue, so small imports do not wait for the cron. */
  kick(): void {
    setImmediate(() => {
      this.processQueued(3).catch((error: unknown) =>
        this.logger.error(`Background job kick failed: ${String(error)}`),
      );
    });
  }

  async updateProgress(id: string, progress: number, total?: number): Promise<void> {
    if (total !== undefined) {
      await this.jobsRepository.update(id, { progress, total });
    } else {
      await this.jobsRepository.update(id, { progress });
    }
  }

  async setStatus(id: string, status: BackgroundJobStatus, error?: string | null): Promise<void> {
    await this.jobsRepository.update(id, {
      status,
      ...(error !== undefined ? { error } : {}),
    });
  }

  async findById(id: string): Promise<BackgroundJob> {
    const job = await this.jobsRepository.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }
}
