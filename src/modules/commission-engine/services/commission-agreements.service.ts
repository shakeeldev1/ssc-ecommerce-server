import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { CommissionAgreement } from '../entities/commission-agreement.entity';
import { CommissionAgreementSplit } from '../entities/commission-agreement-split.entity';
import type {
  CommissionSubjectType,
  CommissionValueType,
  SplitBeneficiaryType,
} from '../enums/commission.enums';

export interface AgreementSplitInput {
  beneficiaryType: SplitBeneficiaryType;
  valueType: CommissionValueType;
  value: number;
}

export interface CreateAgreementInput {
  subjectType: CommissionSubjectType;
  subjectId: string;
  totalType: CommissionValueType;
  totalValue: number;
  reason: string;
  splits: AgreementSplitInput[];
}

export interface AgreementSplitView {
  id: string;
  beneficiaryType: SplitBeneficiaryType;
  valueType: CommissionValueType;
  value: number;
}

export interface AgreementView {
  id: string;
  subjectType: CommissionSubjectType;
  subjectId: string;
  totalType: CommissionValueType;
  totalValue: number;
  version: number;
  validFrom: string;
  validTo: string | null;
  reason: string;
  createdAt: string;
  splits: AgreementSplitView[];
}

export interface AgreementHistoryView {
  current: AgreementView | null;
  history: AgreementView[];
}

const SPLIT_ORDER: SplitBeneficiaryType[] = ['school', 'franchise'];

/**
 * Checks a new agreement version before it is stored (commission design, sections 5.1 and 12).
 * Mixed units are allowed (Q12). Shares that could exceed the total on a small sale are handled
 * by the cap rule when the sale is priced, so only the same-unit sums are checked here.
 */
export function assertValidAgreementInput(input: CreateAgreementInput): void {
  if (input.reason === undefined || input.reason.trim().length < 3) {
    throw new BadRequestException('A reason of at least 3 characters is required to change a commission.');
  }
  assertValidValue(input.totalType, input.totalValue, 'Commission total');

  const seen = new Set<SplitBeneficiaryType>();
  for (const split of input.splits) {
    if (!SPLIT_ORDER.includes(split.beneficiaryType)) {
      throw new BadRequestException(`Unknown beneficiary type: ${String(split.beneficiaryType)}`);
    }
    if (seen.has(split.beneficiaryType)) {
      throw new BadRequestException(`Only one ${split.beneficiaryType} share is allowed per agreement.`);
    }
    seen.add(split.beneficiaryType);
    assertValidValue(split.valueType, split.value, `${split.beneficiaryType} share`);
  }

  // Rounded to 4 decimals so binary float noise (0.1 + 0.2) cannot reject a valid split.
  const sameUnitSum = (unit: CommissionValueType): number =>
    Math.round(
      input.splits
        .filter((split) => split.valueType === unit)
        .reduce((sum, split) => sum + split.value, 0) * 10_000,
    ) / 10_000;

  if (input.totalType === 'percent' && sameUnitSum('percent') > input.totalValue) {
    throw new BadRequestException(
      `Percent shares (${sameUnitSum('percent')}%) cannot be more than the total commission (${input.totalValue}%).`,
    );
  }
  if (input.totalType === 'fixed' && sameUnitSum('fixed') > input.totalValue) {
    throw new BadRequestException(
      `Fixed shares (Rs ${sameUnitSum('fixed')}) cannot be more than the total commission (Rs ${input.totalValue}).`,
    );
  }
}

function assertValidValue(type: CommissionValueType, value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new BadRequestException(`${label} must be zero or more.`);
  }
  if (type === 'percent' && value > 100) {
    throw new BadRequestException(`${label} cannot be more than 100 percent.`);
  }
}

const toSplitView = (split: CommissionAgreementSplit): AgreementSplitView => ({
  id: split.id,
  beneficiaryType: split.beneficiaryType,
  valueType: split.valueType,
  value: split.value,
});

const sortSplits = (splits: CommissionAgreementSplit[] = []): CommissionAgreementSplit[] =>
  [...splits].sort(
    (a, b) => SPLIT_ORDER.indexOf(a.beneficiaryType) - SPLIT_ORDER.indexOf(b.beneficiaryType),
  );

export const toAgreementView = (agreement: CommissionAgreement): AgreementView => ({
  id: agreement.id,
  subjectType: agreement.subjectType,
  subjectId: agreement.subjectId,
  totalType: agreement.totalType,
  totalValue: agreement.totalValue,
  version: agreement.version,
  validFrom: new Date(agreement.validFrom).toISOString(),
  validTo: agreement.validTo ? new Date(agreement.validTo).toISOString() : null,
  reason: agreement.reason,
  createdAt: new Date(agreement.createdAt).toISOString(),
  splits: sortSplits(agreement.splits).map(toSplitView),
});

/**
 * Commission agreements per partner or vendor (commission design, section 5.1).
 * An edit never changes a stored version: it closes the open one and starts the next.
 */
@Injectable()
export class CommissionAgreementsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
  ) {}

  /**
   * A vendor's card-holder discount on one product, plus the vendor's percent commission, must not be
   * more than 100% (decision V1). Fixed-amount commission is not compared.
   */
  async assertCardDiscountFits(vendorId: string, cardPercent: number): Promise<void> {
    const current = await this.findCurrent('vendor', vendorId);
    if (current?.totalType === 'percent' && current.totalValue + cardPercent > 100) {
      throw new BadRequestException(
        `The card-holder discount (${cardPercent}%) plus the commission (${current.totalValue}%) cannot be more than 100%.`,
      );
    }
  }

  /** A vendor's percent commission must leave room for the highest card-holder discount on its products (V1). */
  private async assertAgreementFitsCardDiscounts(
    em: EntityManager,
    vendorId: string,
    totalValue: number,
  ): Promise<void> {
    const [row] = (await em.query(
      'SELECT COALESCE(MAX(vendor_card_discount_percent), 0) AS highest FROM products WHERE vendor_id = $1',
      [vendorId],
    )) as { highest: string }[];
    const highest = Number(row?.highest ?? 0);
    if (totalValue + highest > 100) {
      throw new BadRequestException(
        `The commission (${totalValue}%) plus the highest card-holder discount on this vendor's products (${highest}%) cannot be more than 100%.`,
      );
    }
  }

  /** The open version for a subject, with its splits. Null when none exists yet. */
  async findCurrent(
    subjectType: CommissionSubjectType,
    subjectId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CommissionAgreement | null> {
    return manager.getRepository(CommissionAgreement).findOne({
      where: { subjectType, subjectId, validTo: IsNull() },
      relations: { splits: true },
    });
  }

  async listForSubject(
    subjectType: CommissionSubjectType,
    subjectId: string,
  ): Promise<AgreementHistoryView> {
    const versions = await this.dataSource.manager.getRepository(CommissionAgreement).find({
      where: { subjectType, subjectId },
      relations: { splits: true },
      order: { version: 'DESC' },
    });
    const current = versions.find((version) => version.validTo === null) ?? null;
    return {
      current: current ? toAgreementView(current) : null,
      history: versions.map(toAgreementView),
    };
  }

  /**
   * Stores a new version. Closes the open version at the same moment, so there is never a
   * gap or an overlap. The subject must exist (partner in v1).
   */
  async createVersion(input: CreateAgreementInput, actorUserId: string): Promise<AgreementView> {
    assertValidAgreementInput(input);

    const created = await this.dataSource.transaction(async (em) => {
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `commission-agreement:${input.subjectType}:${input.subjectId}`,
      ]);
      await this.assertSubjectExists(em, input.subjectType, input.subjectId);
      if (input.subjectType === 'vendor' && input.totalType === 'percent') {
        await this.assertAgreementFitsCardDiscounts(em, input.subjectId, input.totalValue);
      }

      const previous = await this.findCurrent(input.subjectType, input.subjectId, em);
      const version = await this.nextVersion(em, input.subjectType, input.subjectId);
      const now = new Date();
      if (previous) {
        previous.validTo = now;
        await em.getRepository(CommissionAgreement).save(previous);
      }

      const agreement = await em.getRepository(CommissionAgreement).save(
        em.getRepository(CommissionAgreement).create({
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          totalType: input.totalType,
          totalValue: input.totalValue,
          version,
          validFrom: now,
          validTo: null,
          reason: input.reason.trim(),
          createdBy: actorUserId,
        }),
      );
      const splits = await em.getRepository(CommissionAgreementSplit).save(
        input.splits.map((split) =>
          em.getRepository(CommissionAgreementSplit).create({
            agreementId: agreement.id,
            beneficiaryType: split.beneficiaryType,
            beneficiaryId: null,
            valueType: split.valueType,
            value: split.value,
          }),
        ),
      );
      agreement.splits = splits;
      return { agreement, previousVersion: previous?.version ?? null };
    });

    await this.auditLogService.record({
      actorUserId,
      action: 'commission.agreement_created',
      entityName: 'CommissionAgreement',
      entityId: created.agreement.id,
      previousValue: created.previousVersion === null ? null : { version: created.previousVersion },
      newValue: {
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        version: created.agreement.version,
        totalType: input.totalType,
        totalValue: input.totalValue,
        splits: input.splits,
        reason: input.reason.trim(),
      },
    });

    return toAgreementView(created.agreement);
  }

  /**
   * Used when pricing a sale: returns the open version, creating version 1 from the legacy
   * percentage when a subject has none yet. Runs inside the caller's transaction.
   */
  async ensureCurrentForPartner(
    em: EntityManager,
    partnerId: string,
    legacyPercent: number,
  ): Promise<CommissionAgreement> {
    const existing = await this.findCurrent('partner', partnerId, em);
    if (existing) return existing;

    const version = await this.nextVersion(em, 'partner', partnerId);
    const now = new Date();
    const agreement = await em.getRepository(CommissionAgreement).save(
      em.getRepository(CommissionAgreement).create({
        subjectType: 'partner',
        subjectId: partnerId,
        totalType: 'percent',
        totalValue: legacyPercent,
        version,
        validFrom: now,
        validTo: null,
        reason: 'Created from partner commission percentage',
        createdBy: null,
      }),
    );
    agreement.splits = [];
    return agreement;
  }

  private async nextVersion(
    em: EntityManager,
    subjectType: CommissionSubjectType,
    subjectId: string,
  ): Promise<number> {
    const rows: { max: number | null }[] = await em.query(
      'SELECT MAX(version) AS max FROM commission_agreements WHERE subject_type = $1 AND subject_id = $2',
      [subjectType, subjectId],
    );
    return (rows[0]?.max ?? 0) + 1;
  }

  private async assertSubjectExists(
    em: EntityManager,
    subjectType: CommissionSubjectType,
    subjectId: string,
  ): Promise<void> {
    // Partners (sales) and vendors (order lines) each have a table; the subject must exist in it.
    const table = subjectType === 'vendor' ? 'vendors' : 'partners';
    const label = subjectType === 'vendor' ? 'Vendor' : 'Partner';
    const rows: unknown[] = await em.query(`SELECT 1 FROM ${table} WHERE id = $1`, [subjectId]);
    if (rows.length === 0) {
      throw new NotFoundException(`${label} not found`);
    }
  }
}
