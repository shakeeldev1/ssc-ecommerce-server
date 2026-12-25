import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CardActivationService } from '@/modules/card-activation/card-activation.service';
import {
  ExternalAccount,
  ExternalCardProfile,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

const CARD = '7727010300000001';
const EMAIL = 'holder@example.com';

const profile = (overrides: Partial<ExternalCardProfile> = {}): ExternalCardProfile =>
  ({
    cardNumber: CARD,
    holderType: ExternalHolderType.INDIVIDUAL,
    fullName: 'Test Holder',
    email: EMAIL,
    contactNumber: '+923000000000',
    dateOfBirth: null,
    gender: null,
    photoUrl: null,
    institutionName: null,
    className: null,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    issuerExpired: false,
    holderId: 'holder-1',
    institutionId: null,
    franchiseId: null,
    province: null,
    district: null,
    institutionLogoUrl: null,
    sectionName: null,
    rollNumber: null,
    productVariant: null,
    coverageAmount: null,
    fatherName: null,
    bFormNumber: null,
    cnicNumber: null,
    address: null,
    city: null,
    guardianName: null,
    guardianRelationship: null,
    guardianMobile: null,
    nomineeName: null,
    nomineeRelationship: null,
    nomineeMobile: null,
    institutionAddress: null,
    institutionCity: null,
    institutionContact: null,
    ...overrides,
  }) as ExternalCardProfile;

const futureCard = (status: SmartCardStatus, owner: Record<string, unknown>) => ({
  id: 'card-1',
  cardNumber: CARD,
  status,
  expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  studentProfile: { user: owner },
});

describe('CardActivationService.verifyAndActivate', () => {
  let service: CardActivationService;
  let provider: {
    verifyOtp: Mock;
    fetchProfile: Mock;
    requestOtp: Mock;
    fetchProfileOutcome: Mock;
    fetchAccountByEmail: Mock;
  };
  let usersService: {
    findByEmail: Mock;
    findById: Mock;
    create: Mock;
    removeById: Mock;
    markEmailVerified: Mock;
    setBloodGroupIfMissing: Mock;
    recordConsent: Mock;
  };
  let studentsService: {
    findOrCreateForUser: Mock;
    findByExternalHolderId: Mock;
    applyExternalSync: Mock;
  };
  let smartCardsService: {
    findByCardNumberWithHolder: Mock;
    activateExternalCard: Mock;
  };
  let authService: { issueTokensForUser: Mock };
  let auditLogService: { record: Mock };
  let notificationsService: { cardActivated: Mock; cardAlreadyActive: Mock };
  let otpService: { requestOtp: Mock; verifyOtp: Mock };

  beforeEach(() => {
    provider = {
      verifyOtp: vi.fn().mockResolvedValue(true),
      fetchProfile: vi.fn().mockResolvedValue(profile()),
      requestOtp: vi.fn(),
      fetchProfileOutcome: vi.fn(),
      fetchAccountByEmail: vi.fn().mockResolvedValue(null),
    };
    usersService = {
      findByEmail: vi.fn().mockResolvedValue(null),
      findById: vi.fn(),
      create: vi.fn().mockResolvedValue({ id: 'new-user', isPasswordSet: false, status: UserStatus.ACTIVE }),
      removeById: vi.fn().mockResolvedValue(undefined),
      markEmailVerified: vi.fn().mockResolvedValue(undefined),
      setBloodGroupIfMissing: vi.fn().mockResolvedValue(undefined),
      recordConsent: vi.fn().mockResolvedValue(undefined),
    };
    studentsService = {
      findOrCreateForUser: vi.fn().mockResolvedValue({ id: 'profile-1' }),
      findByExternalHolderId: vi.fn().mockResolvedValue(null),
      applyExternalSync: vi.fn().mockResolvedValue(undefined),
    };
    smartCardsService = {
      findByCardNumberWithHolder: vi.fn().mockResolvedValue(null),
      activateExternalCard: vi
        .fn()
        .mockResolvedValue({ id: 'card-1', cardNumber: CARD, status: SmartCardStatus.ACTIVE }),
    };
    authService = {
      issueTokensForUser: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r' }),
    };
    auditLogService = { record: vi.fn().mockResolvedValue(undefined) };
    notificationsService = {
      cardActivated: vi.fn().mockResolvedValue(undefined),
      cardAlreadyActive: vi.fn().mockResolvedValue(undefined),
    };
    otpService = {
      requestOtp: vi.fn().mockResolvedValue(undefined),
      verifyOtp: vi.fn().mockResolvedValue(true),
    };

    service = new CardActivationService(
      provider as never,
      usersService as never,
      studentsService as never,
      smartCardsService as never,
      authService as never,
      auditLogService as never,
      notificationsService as never,
      otpService as never,
    );
  });

  it('creates a new account when neither the card nor an account exists', async () => {
    const result = await service.verifyAndActivate(CARD, 'CODE', 'O+');

    expect(usersService.create).toHaveBeenCalledTimes(1);
    expect(notificationsService.cardActivated).toHaveBeenCalledWith('new-user', CARD);
    expect(result).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      outcome: 'created',
      isPasswordSet: false,
      cardStatus: SmartCardStatus.ACTIVE,
    });
  });

  it('links the card to an existing account on the same email (no error, auto-login)', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'u2',
      email: EMAIL,
      role: 'student',
      isPasswordSet: true,
      status: UserStatus.ACTIVE,
    });

    const result = await service.verifyAndActivate(CARD, 'CODE', 'O+');

    expect(usersService.create).not.toHaveBeenCalled();
    expect(usersService.markEmailVerified).toHaveBeenCalledWith('u2');
    expect(usersService.recordConsent).toHaveBeenCalled();
    expect(notificationsService.cardActivated).toHaveBeenCalledWith('u2', CARD);
    expect(result.outcome).toBe('linked');
    expect(result.isPasswordSet).toBe(true);
    expect(authService.issueTokensForUser).toHaveBeenCalledTimes(1);
  });

  it('reports an already-active card and sends the "already active" email', async () => {
    smartCardsService.findByCardNumberWithHolder.mockResolvedValue(
      futureCard(SmartCardStatus.ACTIVE, {
        id: 'u3',
        email: EMAIL,
        isPasswordSet: true,
        status: UserStatus.ACTIVE,
      }),
    );

    const result = await service.verifyAndActivate(CARD, 'CODE', 'O+');

    expect(result.outcome).toBe('already_active');
    expect(notificationsService.cardAlreadyActive).toHaveBeenCalledWith('u3', CARD);
    expect(notificationsService.cardActivated).not.toHaveBeenCalled();
    expect(authService.issueTokensForUser).toHaveBeenCalledTimes(1);
  });

  it('reactivates a suspended card on the holder\u2019s own account', async () => {
    smartCardsService.findByCardNumberWithHolder.mockResolvedValue(
      futureCard(SmartCardStatus.SUSPENDED, {
        id: 'u4',
        email: EMAIL,
        isPasswordSet: true,
        status: UserStatus.ACTIVE,
      }),
    );

    const result = await service.verifyAndActivate(CARD, 'CODE', 'O+');

    expect(result.outcome).toBe('reactivated');
    expect(notificationsService.cardActivated).toHaveBeenCalledWith('u4', CARD);
    expect(notificationsService.cardAlreadyActive).not.toHaveBeenCalled();
  });

  it('refuses a card linked to a different account (generic message, no login)', async () => {
    smartCardsService.findByCardNumberWithHolder.mockResolvedValue(
      futureCard(SmartCardStatus.ACTIVE, {
        id: 'other',
        email: 'someone-else@example.com',
        isPasswordSet: true,
        status: UserStatus.ACTIVE,
      }),
    );

    await expect(service.verifyAndActivate(CARD, 'CODE', 'O+')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(authService.issueTokensForUser).not.toHaveBeenCalled();
  });

  it('refuses a card that was reported lost or replaced', async () => {
    smartCardsService.findByCardNumberWithHolder.mockResolvedValue(
      futureCard(SmartCardStatus.BLOCKED, {
        id: 'u5',
        email: EMAIL,
        isPasswordSet: true,
        status: UserStatus.ACTIVE,
      }),
    );

    await expect(service.verifyAndActivate(CARD, 'CODE', 'O+')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('refuses to attach a card to an existing non-holder account (e.g. wholesale buyer)', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'u7',
      email: EMAIL,
      role: 'wholesale_buyer',
      isPasswordSet: true,
      status: UserStatus.ACTIVE,
    });

    await expect(service.verifyAndActivate(CARD, 'CODE', 'O+')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(smartCardsService.activateExternalCard).not.toHaveBeenCalled();
  });

  it('refuses to log in a suspended account', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'u6',
      email: EMAIL,
      isPasswordSet: true,
      status: UserStatus.SUSPENDED,
    });

    await expect(service.verifyAndActivate(CARD, 'CODE', 'O+')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(smartCardsService.activateExternalCard).not.toHaveBeenCalled();
  });

  it('rejects a card with no email on file', async () => {
    provider.fetchProfile.mockResolvedValue(profile({ email: null }));

    await expect(service.verifyAndActivate(CARD, 'CODE', 'O+')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  // ---- Cross-site account import --------------------------------------------

  const account = (overrides: Partial<ExternalAccount> = {}): ExternalAccount => ({
    email: EMAIL,
    fullName: 'Imported Holder',
    holderType: ExternalHolderType.INDIVIDUAL,
    contactNumber: '+923000000009',
    bloodGroup: 'O+',
    activeCardNumber: null,
    ...overrides,
  });

  describe('isImportableEmail', () => {
    it('is importable when no store account exists but a .com account does', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account());

      const result = await service.isImportableEmail(EMAIL);

      expect(result.importable).toBe(true);
      expect(result.maskedEmail).toBe('h*****@example.com');
    });

    it('is NOT importable when a store account already exists (wrong-password login)', async () => {
      usersService.findByEmail.mockResolvedValue({ id: 'u1', email: EMAIL });
      provider.fetchAccountByEmail.mockResolvedValue(account());

      const result = await service.isImportableEmail(EMAIL);

      expect(result.importable).toBe(false);
      expect(provider.fetchAccountByEmail).not.toHaveBeenCalled();
    });

    it('is NOT importable when there is no .com account', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(null);

      await expect(service.isImportableEmail(EMAIL)).resolves.toEqual({
        importable: false,
        maskedEmail: null,
      });
    });

    it('fails closed to not-importable when the issuer lookup errors', async () => {
      provider.fetchAccountByEmail.mockRejectedValue(new Error('issuer down'));

      await expect(service.isImportableEmail(EMAIL)).resolves.toEqual({
        importable: false,
        maskedEmail: null,
      });
    });
  });

  describe('requestImportOtp', () => {
    it('sends an OTP for an importable email', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account());

      await service.requestImportOtp(EMAIL);

      expect(otpService.requestOtp).toHaveBeenCalledWith(EMAIL, 'account_import');
    });

    it('is a silent no-op when the email is not importable', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(null);

      await service.requestImportOtp(EMAIL);

      expect(otpService.requestOtp).not.toHaveBeenCalled();
    });

    it('does not send when a store account already exists', async () => {
      usersService.findByEmail.mockResolvedValue({ id: 'u1', email: EMAIL });

      await service.requestImportOtp(EMAIL);

      expect(otpService.requestOtp).not.toHaveBeenCalled();
    });
  });

  describe('verifyAndImportAccount', () => {
    it('creates the account (no card) after a valid OTP', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account({ activeCardNumber: null }));

      const result = await service.verifyAndImportAccount(EMAIL, 'CODE', undefined);

      expect(otpService.verifyOtp).toHaveBeenCalledWith(EMAIL, 'CODE', 'account_import');
      expect(usersService.create).toHaveBeenCalledTimes(1);
      expect(smartCardsService.activateExternalCard).not.toHaveBeenCalled();
      expect(notificationsService.cardActivated).not.toHaveBeenCalled();
      expect(result).toMatchObject({ outcome: 'created', isPasswordSet: false, cardStatus: null });
    });

    it('also links the active card when the .com account has one', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account({ activeCardNumber: CARD }));

      const result = await service.verifyAndImportAccount(EMAIL, 'CODE', undefined);

      expect(provider.fetchProfile).toHaveBeenCalledWith(CARD);
      expect(smartCardsService.activateExternalCard).toHaveBeenCalledTimes(1);
      expect(notificationsService.cardActivated).toHaveBeenCalledWith('new-user', CARD);
      expect(result.cardStatus).toBe(SmartCardStatus.ACTIVE);
    });

    it('refuses (Conflict) when a store account was created in the meantime', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account());
      usersService.findByEmail.mockResolvedValue({ id: 'u1', email: EMAIL });

      await expect(service.verifyAndImportAccount(EMAIL, 'CODE', undefined)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('fails with NotFound when the .com account vanished after OTP', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(null);

      await expect(service.verifyAndImportAccount(EMAIL, 'CODE', undefined)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('propagates a bad OTP and creates nothing', async () => {
      otpService.verifyOtp.mockRejectedValue(new BadRequestException('Invalid code'));

      await expect(service.verifyAndImportAccount(EMAIL, 'BAD', undefined)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('rolls back the new account if linking the card fails', async () => {
      provider.fetchAccountByEmail.mockResolvedValue(account({ activeCardNumber: CARD }));
      smartCardsService.activateExternalCard.mockRejectedValue(new Error('sync failed'));

      await expect(service.verifyAndImportAccount(EMAIL, 'CODE', undefined)).rejects.toThrow(
        'sync failed',
      );
      expect(usersService.removeById).toHaveBeenCalledWith('new-user');
    });
  });
});
