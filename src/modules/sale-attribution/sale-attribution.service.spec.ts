import { describe, expect, it, vi } from 'vitest';
import type { CardProfileOutcome, StudentSyncProvider } from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { SaleAttributionService, MAX_ATTEMPTS } from '@/modules/sale-attribution/sale-attribution.service';

const SALE_ID = '11111111-1111-4111-8111-111111111111';

const profileOutcome = (overrides: Record<string, unknown> = {}): CardProfileOutcome => ({
  kind: 'profile',
  profile: {
    cardNumber: '7727723392238502',
    holderId: 'holder-1',
    holderType: ExternalHolderType.STUDENT,
    fullName: 'Test Holder',
    institutionId: 'school-9',
    institutionName: 'Test School',
    franchiseId: 'franchise-4',
    ...overrides,
  } as never,
});

const buildService = (
  outcome: CardProfileOutcome | Error,
  existing: Record<string, unknown> | null = null,
) => {
  const studentSync: StudentSyncProvider = {
    requestOtp: vi.fn(),
    verifyOtp: vi.fn(),
    fetchProfile: vi.fn(),
    fetchProfileOutcome: vi.fn(async () => {
      if (outcome instanceof Error) throw outcome;
      return outcome;
    }),
    fetchAccountByEmail: vi.fn(),
  };
  const repository = {
    findOne: vi.fn(async () => existing),
    create: vi.fn((data: Record<string, unknown>) => ({ ...data })),
    save: vi.fn(async (row: Record<string, unknown>) => row),
    query: vi.fn(async () => []),
  };
  const commissionLedger = {
    rebuildForPartnerSale: vi.fn(async () => ({ rebuilt: false, reason: 'no change' })),
  };
  const commissionOutbox = { dispatchAfterCommit: vi.fn(async () => undefined) };
  const service = new SaleAttributionService(
    repository as never,
    studentSync,
    commissionLedger as never,
    commissionOutbox as never,
  );
  return { service, repository, studentSync };
};

describe('SaleAttributionService.attributeSale', () => {
  it('stores the holder and beneficiaries when the card system returns a profile', async () => {
    const { service, repository } = buildService(profileOutcome());

    const row = await service.attributeSale('partner_transaction', SALE_ID, '7727 7233 9223 8502');

    expect(row).toMatchObject({
      status: 'resolved',
      holderId: 'holder-1',
      holderType: 'student',
      schoolId: 'school-9',
      schoolName: 'Test School',
      franchiseId: 'franchise-4',
      attempts: 1,
      lastError: null,
    });
    expect(row?.profileResolvedAt).toBeInstanceOf(Date);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('strips spaces and dashes from the card number before calling the card system', async () => {
    const { service, studentSync } = buildService(profileOutcome());

    await service.attributeSale('order', SALE_ID, '7727 7233-9223 8502');

    expect(studentSync.fetchProfileOutcome).toHaveBeenCalledWith('7727723392238502');
  });

  it('records unresolved with no beneficiaries when the card is not found', async () => {
    const { service } = buildService({ kind: 'not_found' });

    const row = await service.attributeSale('order', SALE_ID, '7727723392238502');

    expect(row).toMatchObject({
      status: 'unresolved',
      schoolId: null,
      franchiseId: null,
      holderId: null,
      lastError: null,
    });
  });

  it('records unresolved with the reason when the card is not servable', async () => {
    const { service } = buildService({
      kind: 'unavailable',
      code: 'CARD_NOT_ACTIVATED',
      message: 'This card has not been activated yet',
    });

    const row = await service.attributeSale('partner_transaction', SALE_ID, '7727723392238502');

    expect(row).toMatchObject({ status: 'unresolved', lastError: 'CARD_NOT_ACTIVATED' });
  });

  it('records pending and never throws when the card system cannot be reached', async () => {
    const { service } = buildService(new Error('card system timed out'));

    const row = await service.attributeSale('partner_transaction', SALE_ID, '7727723392238502');

    expect(row).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: 'card system timed out',
    });
  });

  it('does not call the card system again for a sale that already has a final result', async () => {
    const existing = { sourceId: SALE_ID, status: 'resolved', attempts: 1 };
    const { service, studentSync, repository } = buildService(profileOutcome(), existing);

    const row = await service.attributeSale('partner_transaction', SALE_ID, '7727723392238502');

    expect(row).toBe(existing);
    expect(studentSync.fetchProfileOutcome).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('updates the existing pending row instead of inserting a duplicate', async () => {
    const existing = { sourceId: SALE_ID, status: 'pending', attempts: 3 };
    const { service, repository } = buildService(profileOutcome(), existing);

    const row = await service.attributeSale('partner_transaction', SALE_ID, '7727723392238502');

    expect(repository.create).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: 'resolved', attempts: 4 });
  });

  it('returns null instead of throwing when the row cannot be stored at all', async () => {
    const { service, repository } = buildService(new Error('network down'));
    repository.save.mockRejectedValue(new Error('database down'));

    await expect(
      service.attributeSale('order', SALE_ID, '7727723392238502'),
    ).resolves.toBeNull();
  });
});

describe('SaleAttributionService.retryPendingAttributions', () => {
  it('retries pending rows that have a card number and reports the results', async () => {
    const { service, repository, studentSync } = buildService(profileOutcome(), {
      sourceId: SALE_ID,
      status: 'pending',
      attempts: 2,
    });
    repository.query.mockResolvedValue([
      { id: 'a', source_type: 'partner_transaction', source_id: SALE_ID, card_number: '7727723392238502' },
      { id: 'b', source_type: 'order', source_id: SALE_ID, card_number: null },
    ] as never);

    const result = await service.retryPendingAttributions();

    expect(result).toEqual({ checked: 2, resolved: 1, stillPending: 1 });
    expect(studentSync.fetchProfileOutcome).toHaveBeenCalledTimes(1);
  });

  it('only selects pending rows below the attempt limit', async () => {
    const { service, repository } = buildService(profileOutcome());

    await service.retryPendingAttributions();

    const [sql, params] = repository.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("a.status = 'pending'");
    expect(params[0]).toBe(MAX_ATTEMPTS);
  });
});
