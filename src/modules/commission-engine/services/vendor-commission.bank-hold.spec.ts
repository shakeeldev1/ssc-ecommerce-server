import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VendorCommissionService } from './vendor-commission.service';

/** Builds the service with the vendor's bank_change_pending value as the only thing that varies. */
const buildService = (bankChangePending: unknown) => {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT id FROM vendors WHERE user_id')) return [{ id: 'vendor-1' }];
    if (sql.includes('bank_change_pending FROM vendors')) return [{ bank_change_pending: bankChangePending }];
    return [];
  });
  const em = { query, createQueryBuilder: vi.fn(), getRepository: vi.fn() };
  const dataSource = { transaction: async (cb: (manager: typeof em) => unknown) => cb(em) };
  return new VendorCommissionService(dataSource as never);
};

describe('payout requests during a bank change (M3)', () => {
  it('returns 409 while a bank change is awaiting an admin decision', async () => {
    const service = buildService({ status: 'pending', id: 'c1' });
    await expect(service.requestPayout('user-1')).rejects.toThrow(ConflictException);
  });

  it('does not block once the change is approved or rejected', async () => {
    // With no payable lines the request is refused for that reason, not for the bank change.
    const service = buildService({ status: 'approved', id: 'c1' });
    await expect(service.requestPayout('user-1')).rejects.toThrow(BadRequestException);
  });

  it('does not block when there is no pending change', async () => {
    const service = buildService(null);
    await expect(service.requestPayout('user-1')).rejects.toThrow(BadRequestException);
  });
});
