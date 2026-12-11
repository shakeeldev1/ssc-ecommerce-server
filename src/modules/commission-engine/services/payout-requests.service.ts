import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { roundMoney } from '@/common/money/round-money';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { MoneyApproval } from '@/modules/approvals/entities/money-approval.entity';
import { CommissionPayoutRequest, type PayoutRequestStatus } from '../entities/commission-payout-request.entity';
import { VENDOR_LINE_CHANNELS, VENDOR_LINE_TABLE } from '../enums/line-channel';
import { toPayoutRequestView, type PayoutRequestView } from './vendor-commission.service';

/**
 * Allowed moves (design 5.3 and 16.6): requested -> approved -> paid, and rejected from requested or
 * approved. Rejecting releases the lines and adjustments back to unpaid.
 */
const ALLOWED: Readonly<Record<PayoutRequestStatus, readonly PayoutRequestStatus[]>> = {
  requested: ['approved', 'rejected'],
  approved: ['paid', 'rejected'],
  paid: [],
  rejected: [],
};

/** Admin side of payout requests. Only vendor payouts live in SSC; school and franchise payouts are in the card system. */
@Injectable()
export class PayoutRequestsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly approvals: ApprovalsService,
  ) {}

  async list(status?: PayoutRequestStatus): Promise<PayoutRequestView[]> {
    const requests = await this.dataSource.getRepository(CommissionPayoutRequest).find({
      where: status ? { status } : {},
      order: { requestedAt: 'DESC' },
      take: 200,
    });
    const ids = [...new Set(requests.map((request) => request.beneficiaryId))];
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const rows: { id: string; business_name: string }[] = await this.dataSource.query(
        'SELECT id, business_name FROM vendors WHERE id = ANY($1)',
        [ids],
      );
      for (const row of rows) names.set(row.id, row.business_name);
    }
    return requests.map((request) =>
      toPayoutRequestView(request, names.get(request.beneficiaryId) ?? null),
    );
  }

  /** First approval step (M4). A payout above the threshold stays 'requested' until the second step. */
  async approve(id: string, adminUserId: string): Promise<PayoutRequestView> {
    return this.approveStep(id, adminUserId, 'first');
  }

  /** Second approval step. Only valid once a first approval is recorded, and it must be a different admin. */
  async secondApprove(id: string, adminUserId: string): Promise<PayoutRequestView> {
    return this.approveStep(id, adminUserId, 'second');
  }

  private async approveStep(
    id: string,
    adminUserId: string,
    step: 'first' | 'second',
  ): Promise<PayoutRequestView> {
    return this.dataSource.transaction(async (em) => {
      const repository = em.getRepository(CommissionPayoutRequest);
      const request = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!request) {
        throw new NotFoundException('Payout request not found');
      }
      if (request.status !== 'requested') {
        throw new BadRequestException(`Cannot approve a payout request that is ${request.status}`);
      }
      // Requests made before approvals existed have no approval row yet: open it from the request.
      const existing = await em.getRepository(MoneyApproval).findOne({
        where: { entityType: 'payout', entityId: request.id },
      });
      if (!existing) {
        await this.approvals.open(em, {
          entityType: 'payout',
          entityId: request.id,
          amount: request.amount,
          requestedBy: request.requestedBy,
        });
      }
      if (step === 'second' && !existing?.firstApprovedBy) {
        throw new BadRequestException('The first approval must be recorded before a second approval');
      }

      const { fullyApproved } = await this.approvals.approve(em, {
        entityType: 'payout',
        entityId: request.id,
        actorId: adminUserId,
      });
      if (fullyApproved) {
        request.status = 'approved';
        request.decidedBy = adminUserId;
        request.decidedAt = new Date();
        await repository.save(request);
      }
      return toPayoutRequestView(request, null);
    });
  }

  async reject(id: string, adminUserId: string, reason: string): Promise<PayoutRequestView> {
    return this.transition(id, 'rejected', async (request, em) => {
      request.decidedBy = adminUserId;
      request.decidedAt = new Date();
      request.rejectionReason = reason;
      // Lines whose order was returned or cancelled stay reversed; the rest go back to unpaid.
      for (const channel of VENDOR_LINE_CHANNELS) {
        await em.query(
          `UPDATE ${VENDOR_LINE_TABLE[channel]}
              SET payout_status = CASE WHEN payout_status = 'reversed' THEN 'reversed' ELSE 'unpaid' END,
                  payout_request_id = NULL
            WHERE payout_request_id = $1`,
          [request.id],
        );
      }
      await em.query(
        `UPDATE vendor_payable_adjustments SET status = 'pending', payout_request_id = NULL
          WHERE payout_request_id = $1`,
        [request.id],
      );
    });
  }

  /**
   * Pays the request. Only lines still marked 'requested' are paid: a line whose order was returned
   * after the request was made is reversed and is not paid. The request amount is recalculated from
   * what is actually paid, so the vendor's record matches the transfer.
   */
  async markPaid(
    id: string,
    adminUserId: string,
    reference: string,
    proofUrl: string | null,
  ): Promise<PayoutRequestView> {
    return this.transition(id, 'paid', async (request, em) => {
      // M4: nothing is paid until every approval the amount needs is recorded. Throwing rolls back the transition.
      if (!(await this.approvals.isFullyApproved(em, 'payout', request.id))) {
        throw new BadRequestException('This payout needs its approvals before it can be paid');
      }
      // Retail and wholesale lines are both paid here (M5). TypeORM returns [rows, rowCount] for UPDATE.
      const paidLines: { amount: string }[] = [];
      for (const channel of VENDOR_LINE_CHANNELS) {
        const [rows]: [{ amount: string }[], number] = await em.query(
          `UPDATE ${VENDOR_LINE_TABLE[channel]} SET payout_status = 'paid'
            WHERE payout_request_id = $1 AND payout_status = 'requested'
            RETURNING vendor_payable_amount AS amount`,
          [request.id],
        );
        paidLines.push(...rows);
      }
      const [finalAdjustments]: [{ amount: string }[], number] = await em.query(
        `UPDATE vendor_payable_adjustments SET status = 'final'
          WHERE payout_request_id = $1 AND status = 'applied'
          RETURNING amount`,
        [request.id],
      );
      const total = roundMoney(
        paidLines.reduce((sum, row) => sum + Number(row.amount), 0) +
          finalAdjustments.reduce((sum, row) => sum + Number(row.amount), 0),
      );
      if (total <= 0) {
        throw new BadRequestException(
          'Nothing is left to pay: every sale in this request was returned or cancelled. Reject the request instead.',
        );
      }
      request.amount = total;
      request.decidedBy = adminUserId;
      request.decidedAt = new Date();
      request.paidAt = new Date();
      request.reference = reference;
      request.proofUrl = proofUrl;
    });
  }

  private async transition(
    id: string,
    next: PayoutRequestStatus,
    apply: (request: CommissionPayoutRequest, em: EntityManager) => Promise<void>,
  ): Promise<PayoutRequestView> {
    return this.dataSource.transaction(async (em) => {
      const repository = em.getRepository(CommissionPayoutRequest);
      const request = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!request) {
        throw new NotFoundException('Payout request not found');
      }
      if (!ALLOWED[request.status].includes(next)) {
        throw new BadRequestException(`Cannot move a payout request from ${request.status} to ${next}`);
      }
      request.status = next;
      await apply(request, em);
      const saved = await repository.save(request);
      const [vendor] = (await em.query('SELECT business_name FROM vendors WHERE id = $1', [
        saved.beneficiaryId,
      ])) as { business_name: string }[];
      return toPayoutRequestView(saved, vendor?.business_name ?? null);
    });
  }
}
