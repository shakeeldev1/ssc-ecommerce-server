import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { CardProfileOutcome, StudentSyncProvider } from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { PartnerSalesService } from '@/modules/partners/services/partner-sales.service';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

const NOW = new Date('2026-11-23T12:00:00Z');
const FUTURE = new Date('2027-10-13T00:00:00Z').toISOString();

const buildService = (outcome: CardProfileOutcome | Error, localCard: unknown = null) => {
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
  const cardsRepository = { findOne: vi.fn(async () => localCard) };
  const partnersService = {
    getMembership: vi.fn(async () => ({ partner: { id: 'p1' }, member: { branchId: null } })),
    assertApproved: vi.fn(),
  };
  const service = new PartnerSalesService(
    cardsRepository as never,
    {} as never,
    partnersService as never,
    {} as never,
    {} as never,
    studentSync,
  );
  return { service, cardsRepository, studentSync };
};

const lookup = (service: PartnerSalesService, cardNumber: string) =>
  service.lookupCard('user-1', { cardNumber });

describe('PartnerSalesService.lookupCard (card system first)', () => {
  it('returns the holder and an eligible status for an active card', async () => {
    const { service, cardsRepository } = buildService({
      kind: 'profile',
      profile: {
        cardNumber: '7727723392238502',
        fullName: 'Muhammad Shaheer',
        issuerExpired: false,
        expiresAt: FUTURE,
      } as never,
    });

    const view = await lookup(service, '7727 7233 9223 8502');

    expect(view).toMatchObject({
      cardNumber: '7727723392238502',
      cardholderName: 'Muhammad Shaheer',
      cardStatus: SmartCardStatus.ACTIVE,
      eligible: true,
      reason: null,
    });
    expect(cardsRepository.findOne).not.toHaveBeenCalled();
  });

  it('explains a card that is not activated yet, without using the local copy', async () => {
    const { service, cardsRepository } = buildService({
      kind: 'unavailable',
      code: 'CARD_NOT_ACTIVATED',
      message: 'This card has not been activated yet',
    });

    await expect(lookup(service, '7727723316069570')).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(lookup(service, '7727723316069570')).rejects.toThrow(/not been activated yet/);
    expect(cardsRepository.findOne).not.toHaveBeenCalled();
  });

  it('explains a suspended card', async () => {
    const { service } = buildService({
      kind: 'unavailable',
      code: 'CARD_SUSPENDED',
      message: 'This card is suspended',
    });

    await expect(lookup(service, '7727723316069570')).rejects.toThrow(/suspended/);
  });

  it('falls back to the local copy when the card system does not know the card', async () => {
    const localCard = {
      cardNumber: '7727723316069570',
      status: SmartCardStatus.ACTIVE,
      expiresAt: new Date(FUTURE),
      studentProfile: { user: { fullName: 'Local Holder' } },
    };
    const { service } = buildService({ kind: 'not_found' }, localCard);

    const view = await lookup(service, '7727723316069570');

    expect(view.cardholderName).toBe('Local Holder');
    expect(view.eligible).toBe(true);
  });

  it('says no card matches when neither the card system nor the local copy has it', async () => {
    const { service } = buildService({ kind: 'not_found' }, null);

    await expect(lookup(service, '7727723316069570')).rejects.toThrow(NotFoundException);
    await expect(lookup(service, '7727723316069570')).rejects.toThrow(/No smart card matches/);
  });

  it('uses the local copy when the card system cannot be reached', async () => {
    const localCard = {
      cardNumber: '7727723316069570',
      status: SmartCardStatus.SUSPENDED,
      expiresAt: new Date(FUTURE),
      studentProfile: { user: { fullName: 'Local Holder' } },
    };
    const { service } = buildService(new Error('network down'), localCard);

    const view = await lookup(service, '7727723316069570');

    expect(view.eligible).toBe(false);
    expect(view.reason).toBe('This card is suspended');
  });
});
