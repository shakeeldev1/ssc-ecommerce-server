import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { CommissionChannel } from '@/modules/commission/enums/commission-channel.enum';
import {
  Refund,
  RefundSource,
  RefundStatus,
} from '@/modules/returns/entities/refund.entity';

export interface RefundLineInput {
  orderItemId: string;
  amount: number;
}

export interface RefundListResult {
  items: Refund[];
  total: number;
  page: number;
  limit: number;
}

const ORDER_TABLE: Record<CommissionChannel, string> = {
  [CommissionChannel.RETAIL]: 'orders',
  [CommissionChannel.WHOLESALE]: 'wholesale_orders',
} as Record<CommissionChannel, string>;

@Injectable()
export class RefundsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly approvals: ApprovalsService,
    private readonly auditLogService: AuditLogService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Creates one refund per paid line, each with its own approval record. Runs inside the caller's
   * transaction so the refund rows commit together with the return or cancellation that caused them.
   */
  async createForLines(
    em: EntityManager,
    input: {
      orderChannel: CommissionChannel;
      orderId: string;
      source: RefundSource;
      returnRequestId: string | null;
      reason: string;
      requestedBy: string;
      lines: RefundLineInput[];
    },
  ): Promise<Refund[]> {
    const repository = em.getRepository(Refund);
    const created: Refund[] = [];
    for (const line of input.lines) {
      if (line.amount <= 0) continue;
      const refund = await repository.save(
        repository.create({
          orderChannel: input.orderChannel,
          orderId: input.orderId,
          orderItemId: line.orderItemId,
          source: input.source,
          returnRequestId: input.returnRequestId,
          amount: line.amount,
          reason: input.reason,
          status: RefundStatus.REQUESTED,
        }),
      );
      await this.approvals.open(em, {
        entityType: 'refund',
        entityId: refund.id,
        amount: line.amount,
        requestedBy: input.requestedBy,
      });
      created.push(refund);
    }
    return created;
  }

  async list(status: RefundStatus | undefined, page: number, limit: number): Promise<RefundListResult> {
    const [items, total] = await this.dataSource.getRepository(Refund).findAndCount({
      where: status ? { status } : {},
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  async approve(id: string, actorUserId: string): Promise<Refund> {
    let becameApproved = false;
    await this.dataSource.transaction(async (em) => {
      const refund = await this.lockRefund(em, id);
      if (refund.status !== RefundStatus.REQUESTED) {
        throw new BadRequestException('Only a requested refund can be approved');
      }
      const { fullyApproved } = await this.approvals.approve(em, {
        entityType: 'refund',
        entityId: id,
        actorId: actorUserId,
      });
      if (fullyApproved) {
        await em.getRepository(Refund).update(id, {
          status: RefundStatus.APPROVED,
          decidedBy: actorUserId,
          decidedAt: new Date(),
        });
      }
      becameApproved = fullyApproved;
      await this.auditLogService.record(
        {
          actorUserId,
          action: fullyApproved ? 'refund.approved' : 'refund.first_approval',
          entityName: 'Refund',
          entityId: id,
          newValue: { amount: refund.amount, fullyApproved },
        },
        em,
      );
    });
    // The customer hears about the refund only once it is fully approved, not on a first approval.
    if (becameApproved) {
      await this.notifications.refundApproved(id);
    }
    return this.findOrFail(id);
  }

  async markPaid(
    id: string,
    actorUserId: string,
    input: { reference: string; proofUrl?: string },
  ): Promise<Refund> {
    await this.dataSource.transaction(async (em) => {
      const refund = await this.lockRefund(em, id);
      if (refund.status !== RefundStatus.APPROVED) {
        throw new BadRequestException('A refund can be marked paid only after all approvals are in');
      }
      const approved = await this.approvals.isFullyApproved(em, 'refund', id);
      if (!approved) {
        throw new BadRequestException('A refund can be marked paid only after all approvals are in');
      }

      await em.getRepository(Refund).update(id, {
        status: RefundStatus.PAID,
        reference: input.reference,
        proofUrl: input.proofUrl ?? null,
        paidBy: actorUserId,
        paidAt: new Date(),
      });
      await this.settleOrderPaymentIfClosed(em, refund.orderChannel, refund.orderId);
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'refund.paid',
          entityName: 'Refund',
          entityId: id,
          newValue: { amount: refund.amount, reference: input.reference },
        },
        em,
      );
    });
    await this.notifications.refundPaid(id);
    return this.findOrFail(id);
  }

  async reject(id: string, actorUserId: string, reason: string): Promise<Refund> {
    await this.dataSource.transaction(async (em) => {
      const refund = await this.lockRefund(em, id);
      if (refund.status !== RefundStatus.REQUESTED) {
        throw new BadRequestException('Only a requested refund can be rejected');
      }
      await em.getRepository(Refund).update(id, {
        status: RefundStatus.REJECTED,
        rejectionReason: reason,
        decidedBy: actorUserId,
        decidedAt: new Date(),
      });
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'refund.rejected',
          entityName: 'Refund',
          entityId: id,
          newValue: { amount: refund.amount, reason },
        },
        em,
      );
    });
    return this.findOrFail(id);
  }

  async findOrFail(id: string): Promise<Refund> {
    const refund = await this.dataSource.getRepository(Refund).findOne({ where: { id } });
    if (!refund) {
      throw new NotFoundException('Refund not found');
    }
    return refund;
  }

  private async lockRefund(em: EntityManager, id: string): Promise<Refund> {
    const refund = await em.getRepository(Refund).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!refund) {
      throw new NotFoundException('Refund not found');
    }
    return refund;
  }

  /**
   * The order's payment becomes 'refunded' once it is closed (cancelled or returned) and no refund
   * for it is still open. Partial returns leave the kept lines paid.
   */
  private async settleOrderPaymentIfClosed(
    em: EntityManager,
    channel: CommissionChannel,
    orderId: string,
  ): Promise<void> {
    const open: { count: string }[] = await em.query(
      `SELECT COUNT(*)::text AS count FROM refunds WHERE order_id = $1 AND status IN ('requested', 'approved')`,
      [orderId],
    );
    if (Number(open[0]?.count ?? 0) > 0) return;

    const table = ORDER_TABLE[channel];
    await em.query(
      `UPDATE ${table} SET payment_status = 'refunded'
        WHERE id = $1 AND status IN ('cancelled', 'returned') AND payment_status = 'paid'`,
      [orderId],
    );
  }
}
