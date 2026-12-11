import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PayoutRequestStatus } from '../entities/commission-payout-request.entity';
import { MoneyApproval } from '@/modules/approvals/entities/money-approval.entity';
import { PayoutRequestsService } from './payout-requests.service';

const REQUEST_ID = '44444444-4444-4444-8444-444444444444';

/** The lines mark-paid pays (rows returned by its RETURNING clauses). Defaults to one 1,125 line. */
/** The approval row state the stub reports. `null` means no approval row exists yet. */
interface ApprovalFixture {
  row?: { firstApprovedBy: string | null; requiresSecond: boolean } | null;
  fullyAfterApprove?: boolean;
  fullyApprovedForPaid?: boolean;
}

const buildService = (
  status: PayoutRequestStatus,
  paidLines: { amount: string }[] = [{ amount: '1125' }],
  approval: ApprovalFixture = {},
) => {
  const request = {
    id: REQUEST_ID,
    beneficiaryType: 'vendor',
    beneficiaryId: 'vendor-1',
    amount: 1125,
    status,
    requestedBy: 'user-1',
    requestedAt: new Date('2026-11-20T00:00:00Z'),
    decidedBy: null,
    decidedAt: null,
    reference: null,
    proofUrl: null,
    rejectionReason: null,
    paidAt: null,
  };
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    // A driver returns [rows, rowCount] for UPDATE ... RETURNING (confirmed by the end-to-end run).
    // The seeded lines belong to retail order_items; wholesale_order_items has none in this scenario.
    if (sql.includes('RETURNING vendor_payable_amount') && sql.includes('UPDATE order_items')) {
      return [paidLines, paidLines.length];
    }
    if (sql.includes('RETURNING vendor_payable_amount')) return [[], 0];
    if (/^\s*UPDATE /i.test(sql)) return [[], 0];
    return [] as unknown[];
  });
  const repository = {
    findOne: vi.fn(async () => ({ ...request })),
    save: vi.fn(async (row: unknown) => row),
    find: vi.fn(async () => []),
  };
  const approvalRow = approval.row === undefined ? null : approval.row;
  const approvalRepository = { findOne: vi.fn(async () => approvalRow) };
  const em = {
    query,
    getRepository: vi.fn((entity: unknown) => (entity === MoneyApproval ? approvalRepository : repository)),
  };
  const dataSource = {
    transaction: async (cb: (manager: typeof em) => unknown) => cb(em),
    getRepository: vi.fn(() => repository),
  };
  const approvals = {
    open: vi.fn(async () => ({ firstApprovedBy: null })),
    approve: vi.fn(async () => ({ approval: {}, fullyApproved: approval.fullyAfterApprove ?? true })),
    isFullyApproved: vi.fn(async () => approval.fullyApprovedForPaid ?? true),
  };
  const service = new PayoutRequestsService(dataSource as never, approvals as never);
  return { service, query, repository, approvals };
};

describe('PayoutRequestsService transitions', () => {
  it('approves a requested payout', async () => {
    const { service } = buildService('requested');
    const view = await service.approve(REQUEST_ID, 'admin-1');
    expect(view.status).toBe('approved');
  });

  it('refuses to approve a payout that is already paid', async () => {
    const { service } = buildService('paid');
    await expect(service.approve(REQUEST_ID, 'admin-1')).rejects.toThrow(BadRequestException);
  });

  it('rejecting releases the lines and pending adjustments back to unpaid', async () => {
    const { service, query } = buildService('requested');
    const view = await service.reject(REQUEST_ID, 'admin-1', 'Bank details missing');
    expect(view.status).toBe('rejected');
    const sql = query.mock.calls.map(([text]) => String(text));
    // Lines go back to unpaid, but a line whose order was reversed stays reversed.
    expect(sql.some((text) => text.includes("CASE WHEN payout_status = 'reversed'"))).toBe(true);
    expect(sql.some((text) => text.includes("status = 'pending'"))).toBe(true);
  });

  it('mark-paid pays only lines still requested, and sets the amount to what was actually paid', async () => {
    // One line of the 1,125 request was returned after the request was made, so only 900 is paid.
    const { service, query } = buildService('approved', [{ amount: '900' }]);
    const view = await service.markPaid(REQUEST_ID, 'admin-1', 'BANK-REF-78', null);
    expect(view.amount).toBe(900);
    const paidSql = query.mock.calls.map(([text]) => String(text)).find((text) => text.includes("payout_status = 'requested'"));
    expect(paidSql).toBeDefined();
  });

  it('mark-paid refuses when every line in the request was returned', async () => {
    const { service } = buildService('approved', []);
    await expect(service.markPaid(REQUEST_ID, 'admin-1', 'BANK-REF-79', null)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('marks an approved payout paid, finalises its lines, and records the reference', async () => {
    const { service, query } = buildService('approved');
    const view = await service.markPaid(REQUEST_ID, 'admin-1', 'BANK-REF-77', null);
    expect(view.status).toBe('paid');
    expect(view.reference).toBe('BANK-REF-77');
    const sql = query.mock.calls.map(([text]) => String(text));
    expect(sql.some((text) => text.includes("payout_status = 'paid'"))).toBe(true);
    expect(sql.some((text) => text.includes("status = 'final'"))).toBe(true);
  });

  it('refuses to mark paid a payout that was never approved', async () => {
    const { service } = buildService('requested');
    await expect(service.markPaid(REQUEST_ID, 'admin-1', 'REF', null)).rejects.toThrow(BadRequestException);
  });

  it('a first approval above the threshold leaves the request requested until a second approval', async () => {
    const { service } = buildService('requested', undefined, { fullyAfterApprove: false });
    const view = await service.approve(REQUEST_ID, 'admin-1');
    expect(view.status).toBe('requested');
  });

  it('refuses a second approval until a first approval is recorded', async () => {
    const { service, approvals } = buildService('requested', undefined, {
      row: { firstApprovedBy: null, requiresSecond: true },
      fullyAfterApprove: true,
    });
    await expect(service.secondApprove(REQUEST_ID, 'admin-2')).rejects.toThrow(BadRequestException);
    expect(approvals.approve).not.toHaveBeenCalled();
  });

  it('a second approval by a different admin completes the payout approval', async () => {
    const { service, approvals } = buildService('requested', undefined, {
      row: { firstApprovedBy: 'admin-1', requiresSecond: true },
      fullyAfterApprove: true,
    });
    const view = await service.secondApprove(REQUEST_ID, 'admin-2');
    expect(view.status).toBe('approved');
    expect(approvals.approve).toHaveBeenCalledWith(expect.anything(), {
      entityType: 'payout',
      entityId: REQUEST_ID,
      actorId: 'admin-2',
    });
  });

  it('mark-paid refuses while the payout is missing a required approval (M4)', async () => {
    const { service } = buildService('approved', undefined, { fullyApprovedForPaid: false });
    await expect(service.markPaid(REQUEST_ID, 'admin-1', 'REF-80', null)).rejects.toThrow(BadRequestException);
  });

  it('refuses to reject a payout that is already paid', async () => {
    const { service } = buildService('paid');
    await expect(service.reject(REQUEST_ID, 'admin-1', 'too late')).rejects.toThrow(BadRequestException);
  });
});
