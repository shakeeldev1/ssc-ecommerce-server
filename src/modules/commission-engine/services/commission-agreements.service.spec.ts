import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  assertValidAgreementInput,
  CommissionAgreementsService,
  type CreateAgreementInput,
} from './commission-agreements.service';

const SUBJECT = '11111111-1111-4111-8111-111111111111';

const base = (): CreateAgreementInput => ({
  subjectType: 'partner',
  subjectId: SUBJECT,
  totalType: 'percent',
  totalValue: 3,
  reason: 'Standard partner rate',
  splits: [
    { beneficiaryType: 'school', valueType: 'percent', value: 0.5 },
    { beneficiaryType: 'franchise', valueType: 'percent', value: 0.5 },
  ],
});

describe('assertValidAgreementInput', () => {
  it('accepts a valid percent agreement', () => {
    expect(() => assertValidAgreementInput(base())).not.toThrow();
  });

  it('requires a reason of at least three characters', () => {
    expect(() => assertValidAgreementInput({ ...base(), reason: 'no' })).toThrow(BadRequestException);
  });

  it('rejects more than one share for the same beneficiary type', () => {
    const input = base();
    input.splits.push({ beneficiaryType: 'school', valueType: 'percent', value: 0.1 });
    expect(() => assertValidAgreementInput(input)).toThrow(BadRequestException);
  });

  it('rejects percent shares that add up to more than the percent total', () => {
    const input = { ...base(), totalValue: 3 };
    input.splits = [
      { beneficiaryType: 'school', valueType: 'percent', value: 2 },
      { beneficiaryType: 'franchise', valueType: 'percent', value: 2 },
    ];
    expect(() => assertValidAgreementInput(input)).toThrow(/cannot be more than the total/);
  });

  it('rejects fixed shares that add up to more than the fixed total', () => {
    const input: CreateAgreementInput = {
      ...base(),
      totalType: 'fixed',
      totalValue: 50,
      splits: [
        { beneficiaryType: 'school', valueType: 'fixed', value: 30 },
        { beneficiaryType: 'franchise', valueType: 'fixed', value: 30 },
      ],
    };
    expect(() => assertValidAgreementInput(input)).toThrow(BadRequestException);
  });

  it('allows a percent total with a fixed split (mixed units)', () => {
    const input = base();
    input.splits = [{ beneficiaryType: 'school', valueType: 'fixed', value: 20 }];
    expect(() => assertValidAgreementInput(input)).not.toThrow();
  });

  it('rejects a percent total above 100 and a negative total', () => {
    expect(() => assertValidAgreementInput({ ...base(), totalValue: 101 })).toThrow(BadRequestException);
    expect(() => assertValidAgreementInput({ ...base(), totalValue: -1 })).toThrow(BadRequestException);
  });

  it('rejects a share above 100 percent and an unknown beneficiary type', () => {
    const percentOver = base();
    percentOver.splits = [{ beneficiaryType: 'school', valueType: 'percent', value: 101 }];
    expect(() => assertValidAgreementInput(percentOver)).toThrow(BadRequestException);

    const unknown = base();
    unknown.splits = [{ beneficiaryType: 'platform' as never, valueType: 'percent', value: 1 }];
    expect(() => assertValidAgreementInput(unknown)).toThrow(BadRequestException);
  });
});

type Stored = Record<string, unknown> & { id?: string };

/** A minimal stand-in for the entity manager: enough for createVersion and listForSubject. */
function fakeDataSource(options: { partnerExists: boolean; priorVersion: number; current: Stored | null }) {
  let seq = 0;
  const assignId = (row: Stored): Stored => (row.id ? row : { ...row, id: `id-${++seq}` });
  const agreementRepo = {
    findOne: vi.fn(async () => options.current),
    find: vi.fn(async () => (options.current ? [options.current] : [])),
    // The database fills createdAt on insert; the fake does the same.
    create: vi.fn((row: Stored) => ({ createdAt: new Date(), ...row })),
    save: vi.fn(async (row: Stored | Stored[]) => (Array.isArray(row) ? row.map(assignId) : assignId(row))),
  };
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('pg_advisory')) return [];
    if (sql.includes('SELECT 1 FROM partners') || sql.includes('SELECT 1 FROM vendors')) {
      return options.partnerExists ? [{ '?column?': 1 }] : [];
    }
    if (sql.includes('MAX(version)')) return [{ max: options.priorVersion }];
    return [];
  });
  const manager = { query, getRepository: vi.fn(() => agreementRepo) };
  return {
    manager,
    agreementRepo,
    dataSource: { manager, transaction: async (cb: (em: unknown) => unknown) => cb(manager) },
  };
}

describe('CommissionAgreementsService versioning', () => {
  it('closes the open version and stores the next one with its splits', async () => {
    const current = {
      id: 'agreement-1',
      subjectType: 'partner',
      subjectId: SUBJECT,
      totalType: 'percent',
      totalValue: 2,
      version: 1,
      validFrom: new Date('2026-01-01T00:00:00Z'),
      validTo: null,
      reason: 'Migrated',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      splits: [],
    };
    const fake = fakeDataSource({ partnerExists: true, priorVersion: 1, current });
    const auditLog = { record: vi.fn(async () => undefined) };
    const service = new CommissionAgreementsService(fake.dataSource as never, auditLog as never);

    const view = await service.createVersion(base(), 'admin-1');

    expect(current.validTo).toBeInstanceOf(Date);
    expect(view.version).toBe(2);
    expect(view.validTo).toBeNull();
    expect(view.splits.map((s) => s.beneficiaryType)).toEqual(['school', 'franchise']);
    expect(auditLog.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'commission.agreement_created', actorUserId: 'admin-1' }),
    );
  });

  it('starts at version 1 when the subject has no earlier version', async () => {
    const fake = fakeDataSource({ partnerExists: true, priorVersion: 0, current: null });
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    const view = await service.createVersion(base(), 'admin-1');

    expect(view.version).toBe(1);
  });

  it('refuses a partner that does not exist', async () => {
    const fake = fakeDataSource({ partnerExists: false, priorVersion: 0, current: null });
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    await expect(service.createVersion(base(), 'admin-1')).rejects.toThrow(NotFoundException);
  });

  it('accepts a vendor agreement when the vendor exists', async () => {
    const fake = fakeDataSource({ partnerExists: true, priorVersion: 0, current: null });
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    const view = await service.createVersion({ ...base(), subjectType: 'vendor' }, 'admin-1');
    expect(view.subjectType).toBe('vendor');
  });

  it('refuses a vendor that does not exist', async () => {
    const fake = fakeDataSource({ partnerExists: false, priorVersion: 0, current: null });
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    await expect(
      service.createVersion({ ...base(), subjectType: 'vendor' }, 'admin-1'),
    ).rejects.toThrow(NotFoundException);
  });

  it('lists the open version as current and every version as history', async () => {
    const open = {
      id: 'v2',
      subjectType: 'partner',
      subjectId: SUBJECT,
      totalType: 'percent',
      totalValue: 3,
      version: 2,
      validFrom: new Date('2026-02-01T00:00:00Z'),
      validTo: null,
      reason: 'Raised',
      createdAt: new Date('2026-02-01T00:00:00Z'),
      splits: [],
    };
    const closed = { ...open, id: 'v1', version: 1, totalValue: 2, validTo: new Date('2026-02-01T00:00:00Z') };
    const fake = fakeDataSource({ partnerExists: true, priorVersion: 2, current: null });
    fake.agreementRepo.find.mockResolvedValueOnce([open, closed] as never);
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    const result = await service.listForSubject('partner', SUBJECT);

    expect(result.current?.id).toBe('v2');
    expect(result.history.map((v) => v.version)).toEqual([2, 1]);
  });

  it('ensures version 1 from the legacy percentage when a partner has none', async () => {
    const fake = fakeDataSource({ partnerExists: true, priorVersion: 0, current: null });
    const service = new CommissionAgreementsService(
      fake.dataSource as never,
      { record: vi.fn(async () => undefined) } as never,
    );

    const agreement = await service.ensureCurrentForPartner(
      fake.manager as never,
      SUBJECT,
      4,
    );

    expect(agreement).toMatchObject({ subjectType: 'partner', totalType: 'percent', totalValue: 4, version: 1 });
  });
});
