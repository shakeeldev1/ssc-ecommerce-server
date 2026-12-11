import { describe, expect, it, vi } from 'vitest';
import { PartnerCommissionController } from '@/modules/partners/partner-commission.controller';

const countQuery = (salesCount: string) => {
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'where', 'andWhere']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.getRawOne = vi.fn(async () => ({ salesCount }));
  return builder;
};

const build = (opts: { unsettled: number; awaiting: number; salesCount: string }) => {
  const partnersService = {
    getMembership: vi.fn(async () => ({ partner: { id: 'partner-1' } })),
  };
  const ledgerService = {
    unsettledCommission: vi.fn(async () => opts.unsettled),
    openSettlements: vi.fn(async () => ({ count: 1, amount: opts.awaiting, nextDue: null })),
  };
  const transactionsRepository = {
    createQueryBuilder: vi.fn(() => countQuery(opts.salesCount)),
  };
  const controller = new PartnerCommissionController(
    partnersService as never,
    ledgerService as never,
    transactionsRepository as never,
  );
  return { controller, partnersService, ledgerService, transactionsRepository };
};

const user = { id: 'user-1' } as never;

describe('PartnerCommissionController.summary', () => {
  it('totals unsettled commission and payments awaiting confirmation, the same as the overview', async () => {
    const { controller } = build({ unsettled: 1200.5, awaiting: 300.25, salesCount: '4' });

    const summary = await controller.summary(user);

    expect(summary).toEqual({
      totalDue: 1500.75,
      unsettledCommission: 1200.5,
      awaitingConfirmation: 300.25,
      salesCount: 4,
      currency: 'PKR',
    });
  });

  it('equals the unsettled commission when no payment is awaiting confirmation', async () => {
    const { controller } = build({ unsettled: 640, awaiting: 0, salesCount: '2' });

    const summary = await controller.summary(user);

    expect(summary.totalDue).toBe(640);
    expect(summary.awaitingConfirmation).toBe(0);
  });

  it('reads only the signed-in partner\'s figures', async () => {
    const { controller, ledgerService, partnersService } = build({
      unsettled: 0,
      awaiting: 0,
      salesCount: '0',
    });

    await controller.summary(user);

    expect(partnersService.getMembership).toHaveBeenCalledWith('user-1');
    expect(ledgerService.unsettledCommission).toHaveBeenCalledWith('partner-1');
    expect(ledgerService.openSettlements).toHaveBeenCalledWith('partner-1');
  });
});
