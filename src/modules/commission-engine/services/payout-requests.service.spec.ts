import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PayoutRequestStatus } from '../entities/commission-payout-request.entity';
import { PayoutRequestsService } from './payout-requests.service';

const REQUEST_ID = '44444444-4444-4444-8444-444444444444';

/** The lines mark-paid pays (rows returned by its RETURNING clauses). Defaults to one 1,125 line. */
const buildService = (status: PayoutRequestStatus, paidLines: { amount: string }[] = [{ amount: '1125' }]) => {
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
    if (sql.includes('RETURNING vendor_payable_amount')) return [paidLines, paidLines.length];
    if (/^\s*UPDATE /i.test(sql)) return [[], 0];
    return [] as unknown[];
  });
  const repository = {
    findOne: vi.fn(async () => ({ ...request })),
    save: vi.fn(async (row: unknown) => row),
    find: vi.fn(async () => []),
  };
  const em = { query, getRepository: vi.fn(() => repository) };
  const dataSource = {
    transaction: async (cb: (manager: typeof em) => unknown) => cb(em),
    getRepository: vi.fn(() => repository),
  };
  return { service: new PayoutRequestsService(dataSource as never), query, repository };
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

  it('refuses to reject a payout that is already paid', async () => {
    const { service } = buildService('paid');
    await expect(service.reject(REQUEST_ID, 'admin-1', 'too late')).rejects.toThrow(BadRequestException);
  });
});
