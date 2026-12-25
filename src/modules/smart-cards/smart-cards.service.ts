import { maskName } from '@/common/utils/mask-name.util';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { escapeLike } from '@/common/utils/escape-like.util';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CardVerificationResultDto } from '@/modules/smart-cards/dto/card-verification-result.dto';
import { ListSmartCardsQueryDto } from '@/modules/smart-cards/dto/list-smart-cards-query.dto';
import { AdminSmartCardRow } from '@/modules/smart-cards/interfaces/admin-smart-card-row.interface';
import { SmartCard } from '@/modules/smart-cards/entities/smart-card.entity';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { generateQrToken } from '@/modules/smart-cards/utils/generate-card-identifiers.util';
import { StudentProfile } from '@/modules/students/entities/student-profile.entity';
import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { StudentsService } from '@/modules/students/students.service';

// Fallback only, for an issuer that doesn't report card expiry yet.
const CARD_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;

export interface IssuerCardDates {
  issuedAt: string | null;
  expiresAt: string | null;
  /** The issuer reports the card as expired, whatever the dates say. */
  expired?: boolean;
}

const parseDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

@Injectable()
export class SmartCardsService {
  constructor(
    @InjectRepository(SmartCard)
    private readonly cardsRepository: Repository<SmartCard>,
    @InjectRepository(StudentProfile)
    private readonly profilesRepository: Repository<StudentProfile>,
    private readonly studentsService: StudentsService,
  ) {}

  findByCardNumber(cardNumber: string): Promise<SmartCard | null> {
    return this.cardsRepository.findOne({ where: { cardNumber } });
  }

  /**
   * Like findByCardNumber but eager-loads the owning profile and its user, so
   * the activation flow can tell whose account a card is already linked to
   * (to re-sync their own card, or refuse one linked to someone else).
   */
  findByCardNumberWithHolder(cardNumber: string): Promise<SmartCard | null> {
    return this.cardsRepository.findOne({
      where: { cardNumber },
      relations: { studentProfile: { user: true } },
    });
  }

  async getCurrentCard(userId: string): Promise<SmartCard> {
    const profile = await this.studentsService.findOrCreateForUser(userId);
    return this.getLatestCardOrFail(profile.id);
  }

  /**
   * Activates (or, if one already exists, re-issues) a smart card using a
   * card number issued by the external Student Smart Card system  see
   * EXTERNAL_INTEGRATION_SPEC.md. Called only after that system has already
   * confirmed OTP verification for this card number; SS never generates
   * its own card numbers.
   */
  async activateExternalCard(
    studentProfileId: string,
    cardNumber: string,
    dates: IssuerCardDates = { issuedAt: null, expiresAt: null },
  ): Promise<SmartCard> {
    const existingByNumber = await this.cardsRepository.findOne({ where: { cardNumber } });
    if (existingByNumber) {
      if (existingByNumber.studentProfileId === studentProfileId) {
        // Re-verifying the card already on this account: just re-sync it.
        return this.applyIssuerState(existingByNumber, true, dates);
      }
      throw new ConflictException(
        'This card is already activated on another SS account. Sign in to that account, or contact support.',
      );
    }

    const currentCard = await this.getLatestCard(studentProfileId);
    const activeOrSuspended =
      currentCard?.status === SmartCardStatus.ACTIVE ||
      currentCard?.status === SmartCardStatus.SUSPENDED;

    if (activeOrSuspended) {
      throw new ConflictException(
        'You already have an active smart card; report it lost before linking a new one',
      );
    }

    if (currentCard) {
      await this.cardsRepository.update(currentCard.id, { status: SmartCardStatus.RE_ISSUED });
    }

    return this.issueNewCard(studentProfileId, cardNumber, currentCard?.id ?? null, dates);
  }

  /**
   * Mirrors the issuer's view of a card onto SS's copy. Validity is owned
   * by the external Student Smart Card system - SS never extends a card on
   * its own (previously "renew" added a year locally, letting a holder keep
   * a card discount after the issuer had expired or suspended the card).
   * A card the user reported lost here (BLOCKED) or that was superseded
   * (RE_ISSUED) is never revived.
   */
  async applyIssuerState(
    card: SmartCard,
    issuerActive: boolean,
    dates: IssuerCardDates = { issuedAt: null, expiresAt: null },
  ): Promise<SmartCard> {
    if (card.status === SmartCardStatus.BLOCKED || card.status === SmartCardStatus.RE_ISSUED) {
      return card;
    }

    const expiresAt = parseDate(dates.expiresAt) ?? card.expiresAt;
    const issuedAt = parseDate(dates.issuedAt) ?? card.issuedAt;
    let status: SmartCardStatus;
    if (!issuerActive) {
      status = SmartCardStatus.SUSPENDED;
    } else if (dates.expired || expiresAt.getTime() < Date.now()) {
      status = SmartCardStatus.EXPIRED;
    } else {
      status = SmartCardStatus.ACTIVE;
    }

    await this.cardsRepository.update(card.id, { status, expiresAt, issuedAt });
    return this.cardsRepository.findOneByOrFail({ id: card.id });
  }

  async reportLost(userId: string): Promise<SmartCard> {
    const profile = await this.studentsService.findOrCreateForUser(userId);
    const card = await this.getLatestCardOrFail(profile.id);

    if (card.status !== SmartCardStatus.ACTIVE && card.status !== SmartCardStatus.SUSPENDED) {
      throw new BadRequestException('Only an active or suspended card can be reported lost');
    }

    await this.cardsRepository.update(card.id, { status: SmartCardStatus.BLOCKED });
    return this.getLatestCardOrFail(profile.id);
  }

  async rotateQrCode(userId: string): Promise<SmartCard> {
    const profile = await this.studentsService.findOrCreateForUser(userId);
    const card = await this.getLatestCardOrFail(profile.id);

    if (card.status !== SmartCardStatus.ACTIVE) {
      throw new BadRequestException('Only an active card can have its QR code rotated');
    }

    await this.cardsRepository.update(card.id, { qrToken: generateQrToken() });
    return this.getLatestCardOrFail(profile.id);
  }

  /** Admin review list. Read-only: card status is owned by the external system's sync. */
  async listForAdmin(query: ListSmartCardsQueryDto): Promise<PaginatedResult<AdminSmartCardRow>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const builder = this.cardsRepository
      .createQueryBuilder('card')
      .innerJoinAndSelect('card.studentProfile', 'profile')
      .leftJoinAndSelect('profile.user', 'holder')
      .leftJoinAndSelect('profile.institution', 'institution');

    if (query.status) builder.andWhere('card.status = :status', { status: query.status });
    if (query.search?.trim()) {
      const search = `%${escapeLike(query.search.trim().toLowerCase())}%`;
      builder.andWhere(
        "(LOWER(card.card_number) LIKE :search OR LOWER(COALESCE(holder.full_name, '')) LIKE :search OR LOWER(COALESCE(holder.email, '')) LIKE :search OR LOWER(COALESCE(profile.student_id_number, '')) LIKE :search)",
        { search },
      );
    }

    const [cards, total] = await builder
      .orderBy('card.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const items: AdminSmartCardRow[] = cards.map((card) => {
      const profile = card.studentProfile;
      return {
        id: card.id,
        cardNumber: card.cardNumber,
        status: card.status,
        issuedAt: card.issuedAt,
        expiresAt: card.expiresAt,
        createdAt: card.createdAt,
        holder: {
          userId: profile.userId,
          fullName: profile.user?.fullName ?? null,
          email: profile.user?.email ?? null,
          phone: profile.user?.phone ?? null,
          studentIdNumber: profile.studentIdNumber ?? null,
          holderType: profile.externalHolderType ?? null,
          institutionName: profile.institution?.name ?? profile.externalInstitutionName ?? null,
        },
      };
    });
    return { items, total, page, limit };
  }

  async verifyByQrToken(qrToken: string): Promise<CardVerificationResultDto> {
    const card = await this.cardsRepository.findOne({ where: { qrToken } });
    if (!card) {
      return { valid: false, reason: 'Card not found' };
    }

    if (this.isExpiredButNotMarked(card)) {
      await this.cardsRepository.update(card.id, { status: SmartCardStatus.EXPIRED });
      card.status = SmartCardStatus.EXPIRED;
    }

    if (card.status !== SmartCardStatus.ACTIVE) {
      return { valid: false, reason: `Card is ${card.status}`, cardStatus: card.status };
    }

    const profile = await this.profilesRepository.findOne({
      where: { id: card.studentProfileId },
      relations: { user: true, institution: true },
    });
    if (!profile) {
      return { valid: false, reason: 'Student profile not found' };
    }

    // Public page: status, a masked name and the school. No roll number, ID or photo.
    const isIndividual = profile.externalHolderType === ExternalHolderType.INDIVIDUAL;
    return {
      valid: true,
      studentName: maskName(profile.user.fullName),
      holderType: profile.externalHolderType ?? ExternalHolderType.STUDENT,
      institutionName: isIndividual
        ? null
        : (profile.externalInstitutionName ?? profile.institution?.name ?? null),
      cardStatus: card.status,
      expiresAt: card.expiresAt.toISOString(),
      // Eligible for card offers; which offers apply depends on the cart (see /card-discounts).
      discountEligible: true,
    };
  }

  private async issueNewCard(
    studentProfileId: string,
    cardNumber: string,
    replacesCardId: string | null,
    dates: IssuerCardDates,
  ): Promise<SmartCard> {
    const now = new Date();
    const issuedAt = parseDate(dates.issuedAt) ?? now;
    const expiresAt = parseDate(dates.expiresAt) ?? new Date(now.getTime() + CARD_VALIDITY_MS);
    const card = this.cardsRepository.create({
      studentProfileId,
      cardNumber,
      qrToken: generateQrToken(),
      status:
        expiresAt.getTime() < now.getTime() ? SmartCardStatus.EXPIRED : SmartCardStatus.ACTIVE,
      replacesCardId,
      issuedAt,
      expiresAt,
    });
    return this.cardsRepository.save(card);
  }

  private async getLatestCard(studentProfileId: string): Promise<SmartCard | null> {
    return this.cardsRepository.findOne({
      where: { studentProfileId },
      order: { issuedAt: 'DESC' },
    });
  }

  private async getLatestCardOrFail(studentProfileId: string): Promise<SmartCard> {
    const card = await this.getLatestCard(studentProfileId);
    if (!card) {
      throw new NotFoundException('No smart card has been activated for this student yet');
    }
    return card;
  }

  private isExpiredButNotMarked(card: SmartCard): boolean {
    return card.status === SmartCardStatus.ACTIVE && card.expiresAt.getTime() < Date.now();
  }
}
