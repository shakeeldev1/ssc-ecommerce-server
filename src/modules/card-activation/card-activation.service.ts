import { consentRecord } from '@/common/legal/legal-consent';
import type { BloodGroup } from '@/common/blood-group';
import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthService } from '@/modules/auth/auth.service';
import {
  CardActivationOutcome,
  CardActivationResultDto,
} from '@/modules/card-activation/dto/card-activation-result.dto';
import {
  ExternalAccount,
  ExternalCardProfile,
  STUDENT_SYNC_PROVIDER,
  StudentSyncProvider,
} from '@/modules/card-activation/interfaces/student-sync-provider.interface';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { SmartCardsService } from '@/modules/smart-cards/smart-cards.service';
import { StudentsService } from '@/modules/students/students.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';
import { BLOOD_GROUPS, DEFAULT_BLOOD_GROUP } from '@/common/blood-group';

const BCRYPT_SALT_ROUNDS = 10;

const normalizeCardNumber = (cardNumber: string): string => cardNumber.trim().toUpperCase();

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** "ayesha@example.com" → "a*****@example.com" (for a reassuring, low-leak UI message). */
const maskEmail = (email: string): string => {
  const [local, domain] = email.split('@');
  if (!domain || local.length === 0) return email;
  return `${local[0]}${'*'.repeat(Math.max(local.length - 1, 1))}@${domain}`;
};

@Injectable()
export class CardActivationService {
  private readonly logger = new Logger(CardActivationService.name);

  constructor(
    @Inject(STUDENT_SYNC_PROVIDER)
    private readonly studentSyncProvider: StudentSyncProvider,
    private readonly usersService: UsersService,
    private readonly studentsService: StudentsService,
    private readonly smartCardsService: SmartCardsService,
    private readonly authService: AuthService,
    private readonly auditLogService: AuditLogService,
    private readonly notificationsService: NotificationsService,
    private readonly otpService: OtpService,
  ) {}

  async requestOtp(cardNumber: string): Promise<void> {
    await this.studentSyncProvider.requestOtp(normalizeCardNumber(cardNumber));
  }

  // ---- Cross-site account import (sign in with a .com account) ----------------

  /**
   * Whether an email can be imported from the issuer: only when the store has
   * NO account for it (so a wrong-password login on an existing store account
   * is never treated as import) AND the issuer has a holder account for it.
   * Fails closed to "not importable" if the issuer can't be reached, so the
   * login form just shows normal invalid-credentials.
   */
  async isImportableEmail(
    email: string,
  ): Promise<{ importable: boolean; maskedEmail: string | null }> {
    const normalized = normalizeEmail(email);
    if (await this.usersService.findByEmail(normalized)) {
      return { importable: false, maskedEmail: null };
    }
    const account = await this.studentSyncProvider
      .fetchAccountByEmail(normalized)
      .catch(() => null);
    return account
      ? { importable: true, maskedEmail: maskEmail(account.email) }
      : { importable: false, maskedEmail: null };
  }

  /**
   * Sends the store's own OTP to the email, but only when it is genuinely
   * importable. Otherwise a silent no-op, so this can't be used to probe which
   * emails have a .com account or to spam a stranger's inbox.
   */
  async requestImportOtp(email: string): Promise<void> {
    const normalized = normalizeEmail(email);
    if (await this.usersService.findByEmail(normalized)) {
      return;
    }
    const account = await this.studentSyncProvider.fetchAccountByEmail(normalized);
    if (!account) {
      return;
    }
    await this.otpService.requestOtp(normalized, OtpPurpose.ACCOUNT_IMPORT);
  }

  /**
   * Verifies the store OTP (proving the person owns the email), then creates the
   * store account from the issuer's account data and, when the holder has an
   * active card, links and syncs it too. The holder sets a store password next
   * via AuthService.setPassword using the session issued here.
   */
  async verifyAndImportAccount(
    email: string,
    code: string,
    bloodGroup: BloodGroup | undefined,
    ipAddress?: string,
  ): Promise<CardActivationResultDto> {
    const normalized = normalizeEmail(email);

    // Consume the OTP first - nothing is created until the email is proven.
    await this.otpService.verifyOtp(normalized, code, OtpPurpose.ACCOUNT_IMPORT);

    if (await this.usersService.findByEmail(normalized)) {
      throw new ConflictException(
        'An account already exists for this email. Please sign in instead.',
      );
    }

    const account = await this.studentSyncProvider.fetchAccountByEmail(normalized);
    if (!account) {
      throw new NotFoundException(
        'We could not find a Student Smart Card account for this email.',
      );
    }

    return this.createImportedAccount(account, bloodGroup, ipAddress);
  }

  private async createImportedAccount(
    account: ExternalAccount,
    bloodGroup: BloodGroup | undefined,
    ipAddress?: string,
  ): Promise<CardActivationResultDto> {
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      ...consentRecord(),
      email: account.email,
      phone: account.contactNumber ?? undefined,
      passwordHash,
      fullName: account.fullName,
      role: UserRole.STUDENT,
      isPasswordSet: false,
      bloodGroup: this.resolveBloodGroup(bloodGroup, account.bloodGroup),
    });

    let cardStatus: SmartCardStatus | null = null;
    try {
      // OTP already proved the holder controls this email/identity.
      await this.usersService.markEmailVerified(user.id);
      if (account.activeCardNumber) {
        const cardProfile = await this.studentSyncProvider.fetchProfile(account.activeCardNumber);
        if (cardProfile) {
          const card = await this.attachCard(user.id, account.activeCardNumber, cardProfile);
          cardStatus = card.status;
        }
      }
    } catch (error) {
      // Roll back the half-created account so the holder can simply retry.
      this.logger.error(`account import failed for ${account.email}; rolling back user ${user.id}`);
      await this.usersService.removeById(user.id).catch(() => undefined);
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'account_import.account_created',
      entityName: 'User',
      entityId: user.id,
      newValue: { holderType: account.holderType, cardLinked: Boolean(cardStatus) },
      ipAddress,
    });

    if (cardStatus && account.activeCardNumber) {
      await this.notificationsService.cardActivated(user.id, account.activeCardNumber);
    }

    return this.result(user, 'created', cardStatus);
  }

  /** Uses the form value if given, else the issuer's, else the safe default - always a valid group. */
  private resolveBloodGroup(
    form: BloodGroup | undefined,
    external: string | null,
  ): BloodGroup {
    const candidate = form ?? external ?? undefined;
    return candidate && (BLOOD_GROUPS as readonly string[]).includes(candidate)
      ? (candidate as BloodGroup)
      : DEFAULT_BLOOD_GROUP;
  }

  /**
   * Unauthenticated flow. The OTP is emailed by the issuer to the card's
   * registered address, so passing it proves the person controls that email.
   * On that basis we branch instead of dead-ending:
   *
   *  - the card is already on SS, owned by this email  re-sync it and log in
   *    ('already_active' when it was active, 'reactivated' when it wasn't);
   *  - the card isn't on SS yet and no account uses this email  create the
   *    account and activate ('created'; a password is set afterward);
   *  - the card isn't on SS yet but an account already uses this email  link
   *    the card to it, sync the issuer data, and log in ('linked').
   *
   * The card-status check runs AFTER the OTP so nothing is revealed, and no
   * one is logged in, without proof.
   *
   * Both holder types use this flow (school-linked students and individuals);
   * the account role is STUDENT for both, and `externalHolderType` on the
   * profile drives the card design and which card discount applies.
   */
  async verifyAndActivate(
    cardNumber: string,
    code: string,
    bloodGroup: BloodGroup,
    ipAddress?: string,
  ): Promise<CardActivationResultDto> {
    const normalized = normalizeCardNumber(cardNumber);

    const externalProfile = await this.verifyAndFetchProfile(normalized, code);
    if (!externalProfile.email) {
      throw new BadRequestException(
        'This card has no email on file; ask your institution to add one before activating',
      );
    }
    const email = externalProfile.email;

    const existingCard = await this.smartCardsService.findByCardNumberWithHolder(normalized);
    if (existingCard) {
      return this.handleExistingCard(existingCard, email, externalProfile, ipAddress);
    }

    const existingUser = await this.usersService.findByEmail(email);
    if (existingUser) {
      return this.linkToExistingAccount(existingUser, normalized, externalProfile, bloodGroup);
    }

    return this.createAccountAndActivate(normalized, externalProfile, bloodGroup, ipAddress);
  }

  /** The card already exists on SS: only its own holder (same email) may re-sync and log in. */
  private async handleExistingCard(
    existingCard: SmartCard,
    email: string,
    externalProfile: ExternalCardProfile,
    ipAddress?: string,
  ): Promise<CardActivationResultDto> {
    const owner = existingCard.studentProfile.user;

    // Generic wording so card numbers can't be probed for which account holds them.
    if (owner.email.toLowerCase() !== email.toLowerCase()) {
      throw new ConflictException(
        'This card is linked to another account. Please contact support to move it.',
      );
    }
    this.assertAccountUsable(owner);

    if (
      existingCard.status === SmartCardStatus.BLOCKED ||
      existingCard.status === SmartCardStatus.RE_ISSUED
    ) {
      throw new ConflictException(
        'This card was reported lost or replaced, so it can no longer be activated. Please contact support.',
      );
    }

    const wasActive =
      existingCard.status === SmartCardStatus.ACTIVE &&
      existingCard.expiresAt.getTime() > Date.now();

    const card = await this.attachCard(owner.id, existingCard.cardNumber, externalProfile);
    const nowActive = card.status === SmartCardStatus.ACTIVE;
    const outcome: CardActivationOutcome = wasActive ? 'already_active' : 'reactivated';

    // Only email the holder when the card is genuinely active now; an expired
    // card shows its status (and the renew prompt) on the dashboard instead.
    if (nowActive && outcome === 'already_active') {
      await this.notificationsService.cardAlreadyActive(owner.id, card.cardNumber);
    } else if (nowActive) {
      await this.notificationsService.cardActivated(owner.id, card.cardNumber);
    }

    await this.auditLogService.record({
      actorUserId: owner.id,
      action: wasActive ? 'card_activation.already_active' : 'card_activation.reactivated',
      entityName: 'SmartCard',
      entityId: card.id,
      newValue: { cardNumber: card.cardNumber, cardStatus: card.status },
      ipAddress,
    });

    return this.result(owner, outcome, card.status);
  }

  /** An account already uses the card's email: link the card to it and log in (no error). */
  private async linkToExistingAccount(
    existingUser: User,
    cardNumber: string,
    externalProfile: ExternalCardProfile,
    bloodGroup: BloodGroup,
  ): Promise<CardActivationResultDto> {
    this.assertAccountUsable(existingUser);

    // A Smart Card belongs to a card holder (STUDENT role). If the email is
    // already used by a different kind of account (e.g. a wholesale buyer),
    // we don't silently attach a card and log them into a flow they can't use.
    if (existingUser.role !== UserRole.STUDENT) {
      throw new ConflictException(
        'An account already exists for this email. Please sign in to it, or contact support to link your card.',
      );
    }

    const card = await this.attachCard(existingUser.id, cardNumber, externalProfile);

    // The OTP went to this account's own email, so it is now proven.
    await this.usersService.markEmailVerified(existingUser.id);
    await this.usersService.setBloodGroupIfMissing(existingUser.id, bloodGroup);
    await this.usersService.recordConsent(existingUser.id, consentRecord());

    await this.auditLogService.record({
      actorUserId: existingUser.id,
      action: 'card_activation.linked_existing',
      entityName: 'SmartCard',
      entityId: card.id,
      newValue: { cardNumber: card.cardNumber, holderType: externalProfile.holderType },
    });

    await this.notificationsService.cardActivated(existingUser.id, card.cardNumber);

    return this.result(existingUser, 'linked', card.status);
  }

  /**
   * No account and no card yet: create a brand-new SS account and log the
   * holder in immediately. The account gets an unusable random password
   * (`isPasswordSet: false`) until they set a real one via
   * AuthService.setPassword, using the session issued here.
   */
  private async createAccountAndActivate(
    cardNumber: string,
    externalProfile: ExternalCardProfile,
    bloodGroup: BloodGroup,
    ipAddress?: string,
  ): Promise<CardActivationResultDto> {
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      ...consentRecord(),
      email: externalProfile.email as string,
      phone: externalProfile.contactNumber ?? undefined,
      passwordHash,
      fullName: externalProfile.fullName,
      role: UserRole.STUDENT,
      isPasswordSet: false,
      bloodGroup,
    });

    let card: SmartCard;
    try {
      // Card OTP already proved the holder controls this email/identity
      // no separate email-verification loop needed on top of it.
      await this.usersService.markEmailVerified(user.id);
      card = await this.attachCard(user.id, cardNumber, externalProfile);
    } catch (error) {
      // Roll back the half-created account so the holder can simply retry
      // (otherwise the email would be taken by an account with no card).
      this.logger.error(`card activation failed for ${cardNumber}; rolling back user ${user.id}`);
      await this.usersService.removeById(user.id).catch(() => undefined);
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'card_activation.account_created',
      entityName: 'User',
      entityId: user.id,
      newValue: { cardNumber, holderType: externalProfile.holderType },
      ipAddress,
    });

    // Sent to the account's verified email only, after the activation has committed.
    await this.notificationsService.cardActivated(user.id, cardNumber);

    return this.result(user, 'created', card.status);
  }

  private assertAccountUsable(user: User): void {
    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.BLOCKED) {
      throw new ForbiddenException('This account is not active. Please contact support.');
    }
  }

  private async result(
    user: User,
    outcome: CardActivationOutcome,
    cardStatus: SmartCardStatus | null,
  ): Promise<CardActivationResultDto> {
    const tokens = await this.authService.issueTokensForUser(user);
    return { ...tokens, outcome, isPasswordSet: user.isPasswordSet, cardStatus };
  }

  /** Authenticated flow: an existing SS user links (or re-links) a card to their own account. */
  async linkToCurrentUser(userId: string, cardNumber: string, code: string): Promise<SmartCard> {
    const normalized = normalizeCardNumber(cardNumber);
    const externalProfile = await this.verifyAndFetchProfile(normalized, code);

    const card = await this.attachCard(userId, normalized, externalProfile);

    await this.auditLogService.record({
      actorUserId: userId,
      action: 'card_activation.linked',
      entityName: 'SmartCard',
      entityId: card.id,
      newValue: { cardNumber: normalized, holderType: externalProfile.holderType },
    });

    return card;
  }

  /**
   * Re-reads the current card from the issuer and mirrors its status,
   * validity dates and holder details (e.g. after the school updated the
   * roll number or logo, or the issuer renewed/suspended the card).
   * Exposed as "renew"  SS can't extend a card itself.
   */
  async refreshFromIssuer(userId: string): Promise<SmartCard> {
    const card = await this.smartCardsService.getCurrentCard(userId);
    const externalProfile = await this.studentSyncProvider.fetchProfile(card.cardNumber);

    if (!externalProfile) {
      // The issuer returns active and expired cards. Not found means suspended or pending there.
      return this.smartCardsService.applyIssuerState(card, false);
    }

    await this.studentsService.applyExternalSync(card.studentProfileId, externalProfile);
    return this.smartCardsService.applyIssuerState(card, true, {
      issuedAt: externalProfile.issuedAt,
      expiresAt: externalProfile.expiresAt,
      expired: externalProfile.issuerExpired,
    });
  }

  private async attachCard(
    userId: string,
    cardNumber: string,
    externalProfile: ExternalCardProfile,
  ): Promise<SmartCard> {
    const profile = await this.studentsService.findOrCreateForUser(userId);
    if (externalProfile.holderId) {
      const existing = await this.studentsService.findByExternalHolderId(
        externalProfile.holderId,
        profile.id,
      );
      if (existing) {
        throw new ConflictException(
          'This card holder is already linked to another Smart Card account. Sign in to that account, or contact support.',
        );
      }
    }
    const card = await this.smartCardsService.activateExternalCard(profile.id, cardNumber, {
      issuedAt: externalProfile.issuedAt,
      expiresAt: externalProfile.expiresAt,
    });
    await this.studentsService.applyExternalSync(profile.id, externalProfile);
    return card;
  }

  private async verifyAndFetchProfile(cardNumber: string, code: string) {
    const isValid = await this.studentSyncProvider.verifyOtp(cardNumber, code.trim());
    if (!isValid) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    const profile = await this.studentSyncProvider.fetchProfile(cardNumber);
    if (!profile) {
      throw new NotFoundException('Card not found or not active with the issuer');
    }

    return profile;
  }
}
