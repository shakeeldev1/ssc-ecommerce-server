import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from 'typeorm';
import { Configuration } from '@/config/configuration';
import { MoneyApproval, MoneyApprovalEntityType } from '@/modules/approvals/entities/money-approval.entity';
import {
  ApprovalState,
  isFullyApproved,
  nextApprovalStep,
  requiresSecondApproval,
} from '@/modules/approvals/approval-rules';

/**
 * Shared two-person approval for refunds now, and settlements and payouts in Phase B.
 * Callers run these inside their own transaction (pass the EntityManager) so the approval and the
 * money record change together.
 */
@Injectable()
export class ApprovalsService {
  constructor(private readonly configService: ConfigService<Configuration, true>) {}

  get secondApprovalThreshold(): number {
    return this.configService.get('money', { infer: true }).secondApprovalThresholdPkr;
  }

  /** Records that an amount needs approval. The requester is the only one who can't approve it. */
  async open(
    em: EntityManager,
    input: {
      entityType: MoneyApprovalEntityType;
      entityId: string;
      amount: number;
      requestedBy: string | null;
    },
  ): Promise<MoneyApproval> {
    const repository = em.getRepository(MoneyApproval);
    return repository.save(
      repository.create({
        entityType: input.entityType,
        entityId: input.entityId,
        amount: input.amount,
        requestedBy: input.requestedBy,
        requiresSecond: requiresSecondApproval(input.amount, this.secondApprovalThreshold),
      }),
    );
  }

  /**
   * Records one approval step for the actor. Returns the row and whether every required approval
   * is now in place. Locks the row so two admins can't both fill the same step.
   */
  async approve(
    em: EntityManager,
    input: { entityType: MoneyApprovalEntityType; entityId: string; actorId: string },
  ): Promise<{ approval: MoneyApproval; fullyApproved: boolean }> {
    const approval = await em.getRepository(MoneyApproval).findOne({
      where: { entityType: input.entityType, entityId: input.entityId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!approval) {
      throw new NotFoundException('No approval is recorded for this item');
    }

    const state = this.toState(approval);
    const step = nextApprovalStep(state, input.actorId);
    if ('error' in step) {
      throw new BadRequestException(step.error);
    }

    const now = new Date();
    if (step.step === 'first') {
      approval.firstApprovedBy = input.actorId;
      approval.firstApprovedAt = now;
    } else {
      approval.secondApprovedBy = input.actorId;
      approval.secondApprovedAt = now;
    }
    const saved = await em.getRepository(MoneyApproval).save(approval);
    return { approval: saved, fullyApproved: isFullyApproved(this.toState(saved)) };
  }

  /** Read-only check used before mark-paid. Missing approval rows count as not approved. */
  async isFullyApproved(
    em: EntityManager,
    entityType: MoneyApprovalEntityType,
    entityId: string,
  ): Promise<boolean> {
    const approval = await em.getRepository(MoneyApproval).findOne({
      where: { entityType, entityId },
    });
    return approval ? isFullyApproved(this.toState(approval)) : false;
  }

  private toState(approval: MoneyApproval): ApprovalState {
    return {
      requestedBy: approval.requestedBy,
      requiresSecond: approval.requiresSecond,
      firstApprovedBy: approval.firstApprovedBy,
      secondApprovedBy: approval.secondApprovedBy,
    };
  }
}
