import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository, SelectQueryBuilder } from 'typeorm';
import { escapeLike } from '@/common/utils/escape-like.util';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { MediaService } from '@/modules/media/media.service';
import { CancelPartnerSettlementDto } from '@/modules/partners/dto/cancel-partner-settlement.dto';
import { CreatePartnerSettlementDto } from '@/modules/partners/dto/create-partner-settlement.dto';
import {
  ListAdminSettlementsQueryDto,
  ListPartnerSettlementsQueryDto,
} from '@/modules/partners/dto/list-partner-settlements-query.dto';
import { ReceivePartnerSettlementDto } from '@/modules/partners/dto/receive-partner-settlement.dto';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { PartnerSettlementSummary } from '@/modules/partners/interfaces/partner-settlement-summary.interface';
import { PartnerSettlementView } from '@/modules/partners/interfaces/partner-views.interface';
import { PartnersService } from '@/modules/partners/services/partners.service';
import {
  canCancelSettlement,
  canSubmitSettlementProof,
  canTransitionSettlement,
} from '@/modules/partners/utils/settlement-transitions.util';
import { parsePktDate, pktDayRange } from '@/modules/partners/utils/pkt-date.util';
import { sumMoney } from '@/modules/partners/utils/sale-calculation.util';
import { toSettlementView } from '@/modules/partners/utils/partner-views.util';

const PROOF_FOLDER = 'partner-settlement-proofs';

const SUMMARY_KEYS: Record<PartnerSettlementStatus, keyof PartnerSettlementSummary> = {
  [PartnerSettlementStatus.REQUESTED]: 'requested',
  [PartnerSettlementStatus.PROOF_SUBMITTED]: 'proofSubmitted',
  [PartnerSettlementStatus.RECEIVED]: 'received',
  [PartnerSettlementStatus.CANCELLED]: 'cancelled',
};

@Injectable()
export class PartnerSettlementsService {
  constructor(
    @InjectRepository(PartnerSettlement)
    private readonly settlementsRepository: Repository<PartnerSettlement>,
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
    private readonly partnersService: PartnersService,
    private readonly mediaService: MediaService,
    private readonly auditLogService: AuditLogService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Admin creates a payment request. Its amount is the unsettled commission of the partner's
   * completed sales in the period, and those sales are linked to it so they are never counted twice.
   */
  async createForPartner(
    partnerId: string,
    dto: CreatePartnerSettlementDto,
    actorUserId: string,
  ): Promise<PartnerSettlementView> {
    const periodStart = parsePktDate(dto.periodStart);
    const periodEnd = parsePktDate(dto.periodEnd);
    const dueDate = parsePktDate(dto.dueDate);
    if (!periodStart || !periodEnd || !dueDate) {
      throw new BadRequestException('Dates must be real calendar dates in YYYY-MM-DD format');
    }
    if (dto.periodStart > dto.periodEnd) {
      throw new BadRequestException('periodStart must be on or before periodEnd');
    }
    if (dto.dueDate < dto.periodEnd) {
      throw new BadRequestException('dueDate must be on or after periodEnd');
    }
    const windowEnd = pktDayRange(dto.periodEnd).to;

    const created = await this.dataSource.transaction(async (em) => {
      // Lock the partner row so two requests for the same partner run one at a time.
      const partner = await em.getRepository(Partner).findOne({
        where: { id: partnerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!partner) {
        throw new NotFoundException('Partner not found');
      }

      const unsettled = await em
        .getRepository(PartnerTransaction)
        .createQueryBuilder('tx')
        .select(['tx.id', 'tx.commissionAmount'])
        .where('tx.partnerId = :partnerId', { partnerId })
        .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED })
        .andWhere('tx.settlementId IS NULL')
        .andWhere('tx.createdAt >= :from', { from: periodStart })
        .andWhere('tx.createdAt < :to', { to: windowEnd })
        .getMany();

      if (unsettled.length === 0) {
        throw new BadRequestException('There is no unsettled commission in this period');
      }

      const settlement = await em.getRepository(PartnerSettlement).save(
        em.getRepository(PartnerSettlement).create({
          partnerId,
          status: PartnerSettlementStatus.REQUESTED,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          dueDate: dto.dueDate,
          amount: sumMoney(unsettled.map((tx) => tx.commissionAmount)),
          transactionCount: unsettled.length,
          createdByUserId: actorUserId,
          note: dto.note?.trim() || null,
        }),
      );

      const linked = await em
        .getRepository(PartnerTransaction)
        .update(
          { id: In(unsettled.map((tx) => tx.id)), settlementId: IsNull() },
          { settlementId: settlement.id },
        );
      if (linked.affected !== unsettled.length) {
        throw new ConflictException(
          'Some of these sales were settled by another request. Try again.',
        );
      }

      return { settlement, partnerName: partner.businessName };
    });

    await this.auditLogService.record({
      actorUserId,
      action: 'partner_settlement.created',
      entityName: 'PartnerSettlement',
      entityId: created.settlement.id,
      newValue: {
        partnerId,
        amount: created.settlement.amount,
        transactionCount: created.settlement.transactionCount,
        periodStart: dto.periodStart,
        periodEnd: dto.periodEnd,
        dueDate: dto.dueDate,
      },
    });

    return toSettlementView(created.settlement, created.partnerName);
  }

  /** Admin confirms a payment that the partner has evidenced with a proof upload. */
  async receive(
    id: string,
    dto: ReceivePartnerSettlementDto,
    actorUserId: string,
  ): Promise<PartnerSettlementView> {
    const settlement = await this.findWithPartnerOrFail(id);
    if (!canTransitionSettlement(settlement.status, PartnerSettlementStatus.RECEIVED)) {
      throw new BadRequestException(
        `Only a settlement with proof submitted can be marked received (current status: ${settlement.status})`,
      );
    }

    const result = await this.settlementsRepository.update(
      { id, status: PartnerSettlementStatus.PROOF_SUBMITTED },
      {
        status: PartnerSettlementStatus.RECEIVED,
        receivedAt: new Date(),
        receivedByUserId: actorUserId,
        note: dto.note?.trim() || settlement.note,
      },
    );
    if (!result.affected) {
      throw new ConflictException(
        'This settlement changed while being updated. Refresh and retry.',
      );
    }

    await this.auditLogService.record({
      actorUserId,
      action: 'partner_settlement.received',
      entityName: 'PartnerSettlement',
      entityId: id,
      previousValue: { status: PartnerSettlementStatus.PROOF_SUBMITTED },
      newValue: { status: PartnerSettlementStatus.RECEIVED, amount: settlement.amount },
    });

    return this.toView(await this.findWithPartnerOrFail(id));
  }

  /** Cancels a requested settlement with no proof, and releases its sales back to the unsettled ledger. */
  async cancel(
    id: string,
    dto: CancelPartnerSettlementDto,
    actorUserId: string,
  ): Promise<PartnerSettlementView> {
    const settlement = await this.findWithPartnerOrFail(id);
    if (!canCancelSettlement(settlement)) {
      throw new BadRequestException(
        settlement.paymentProofPublicId
          ? 'A settlement with payment proof cannot be cancelled'
          : `Only a requested settlement can be cancelled (current status: ${settlement.status})`,
      );
    }

    const reason = dto.reason?.trim() || null;
    const released = await this.dataSource.transaction(async (em) => {
      const result = await em.getRepository(PartnerSettlement).update(
        { id, status: PartnerSettlementStatus.REQUESTED, paymentProofPublicId: IsNull() },
        {
          status: PartnerSettlementStatus.CANCELLED,
          cancelledAt: new Date(),
          note: reason ?? settlement.note,
        },
      );
      if (!result.affected) {
        throw new ConflictException(
          'This settlement changed while being updated. Refresh and retry.',
        );
      }

      const releasedRows = await em
        .getRepository(PartnerTransaction)
        .update({ settlementId: id }, { settlementId: null });
      return releasedRows.affected ?? 0;
    });

    await this.auditLogService.record({
      actorUserId,
      action: 'partner_settlement.cancelled',
      entityName: 'PartnerSettlement',
      entityId: id,
      previousValue: { status: PartnerSettlementStatus.REQUESTED },
      newValue: {
        status: PartnerSettlementStatus.CANCELLED,
        reason,
        transactionsReleased: released,
      },
    });

    return this.toView(await this.findWithPartnerOrFail(id));
  }

  /** Partner admin uploads the payment screenshot. Only allowed while the settlement is requested. */
  async submitProof(
    userId: string,
    id: string,
    fileBuffer: Buffer,
    note?: string,
  ): Promise<PartnerSettlementView> {
    const membership = await this.partnersService.getMembership(userId);
    this.partnersService.assertAdminMember(membership);

    const settlement = await this.settlementsRepository.findOne({
      where: { id, partnerId: membership.partner.id },
    });
    if (!settlement) {
      throw new NotFoundException('Settlement not found');
    }
    if (!canSubmitSettlementProof(settlement.status)) {
      throw new BadRequestException(
        `Proof can only be uploaded while the settlement is requested (current status: ${settlement.status})`,
      );
    }

    // MediaService rejects anything whose leading bytes are not JPEG, PNG or WEBP before uploading.
    const uploaded = await this.mediaService.uploadImage(fileBuffer, PROOF_FOLDER);

    const result = await this.settlementsRepository.update(
      { id, status: PartnerSettlementStatus.REQUESTED },
      {
        status: PartnerSettlementStatus.PROOF_SUBMITTED,
        paymentProofUrl: uploaded.url,
        paymentProofPublicId: uploaded.publicId,
        submittedAt: new Date(),
        note: note?.trim() || settlement.note,
      },
    );
    if (!result.affected) {
      await this.mediaService.deleteImage(uploaded.publicId);
      throw new ConflictException('This settlement is no longer awaiting proof');
    }

    await this.auditLogService.record({
      actorUserId: userId,
      action: 'partner_settlement.proof_submitted',
      entityName: 'PartnerSettlement',
      entityId: id,
      previousValue: { status: PartnerSettlementStatus.REQUESTED },
      newValue: { status: PartnerSettlementStatus.PROOF_SUBMITTED },
    });

    return this.toView(await this.findWithPartnerOrFail(id));
  }

  async listForPartner(
    userId: string,
    query: ListPartnerSettlementsQueryDto,
  ): Promise<PaginatedResult<PartnerSettlementView>> {
    const { partner } = await this.partnersService.getMembership(userId);
    const builder = this.baseQuery().where('s.partnerId = :partnerId', { partnerId: partner.id });
    this.applyFilters(builder, query);
    return this.paginate(builder, query.page ?? 1, query.limit ?? 20);
  }

  /** Count and amount per status for the partner's stats cards. Not affected by list filters. */
  async summaryForPartner(userId: string): Promise<PartnerSettlementSummary> {
    const { partner } = await this.partnersService.getMembership(userId);
    const rows = await this.settlementsRepository
      .createQueryBuilder('s')
      .select('s.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(s.amount), 0)', 'amount')
      .where('s.partnerId = :partnerId', { partnerId: partner.id })
      .groupBy('s.status')
      .getRawMany<{ status: PartnerSettlementStatus; count: string; amount: string }>();

    const summary: PartnerSettlementSummary = {
      requested: { count: 0, amount: 0 },
      proofSubmitted: { count: 0, amount: 0 },
      received: { count: 0, amount: 0 },
      cancelled: { count: 0, amount: 0 },
    };
    for (const row of rows) {
      summary[SUMMARY_KEYS[row.status]] = { count: Number(row.count), amount: Number(row.amount) };
    }
    return summary;
  }

  private applyFilters(
    builder: SelectQueryBuilder<PartnerSettlement>,
    query: ListPartnerSettlementsQueryDto,
  ): void {
    if (query.status) builder.andWhere('s.status = :status', { status: query.status });
    if (query.dueFrom) builder.andWhere('s.dueDate >= :dueFrom', { dueFrom: query.dueFrom });
    if (query.dueTo) builder.andWhere('s.dueDate <= :dueTo', { dueTo: query.dueTo });

    const term = query.search?.trim();
    if (term) {
      const pattern = `%${escapeLike(term.toLowerCase())}%`;
      builder.andWhere(
        new Brackets((qb) =>
          qb
            .where("LOWER(COALESCE(s.note, '')) LIKE :pattern", { pattern })
            .orWhere('CAST(s.amount AS TEXT) LIKE :pattern')
            .orWhere('CAST(s.dueDate AS TEXT) LIKE :pattern'),
        ),
      );
    }
  }

  async listForAdmin(
    query: ListAdminSettlementsQueryDto,
  ): Promise<PaginatedResult<PartnerSettlementView>> {
    const builder = this.baseQuery();
    if (query.status) builder.andWhere('s.status = :status', { status: query.status });
    if (query.partnerId)
      builder.andWhere('s.partnerId = :partnerId', { partnerId: query.partnerId });
    return this.paginate(builder, query.page ?? 1, query.limit ?? 20);
  }

  // ---------------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------------

  private toView(settlement: PartnerSettlement): PartnerSettlementView {
    return toSettlementView(settlement, settlement.partner.businessName);
  }

  private baseQuery(): SelectQueryBuilder<PartnerSettlement> {
    return this.settlementsRepository
      .createQueryBuilder('s')
      .innerJoin('s.partner', 'partner')
      .addSelect(['partner.id', 'partner.businessName']);
  }

  private async findWithPartnerOrFail(id: string): Promise<PartnerSettlement> {
    const settlement = await this.baseQuery().where('s.id = :id', { id }).getOne();
    if (!settlement) {
      throw new NotFoundException('Settlement not found');
    }
    return settlement;
  }

  private async paginate(
    builder: SelectQueryBuilder<PartnerSettlement>,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<PartnerSettlementView>> {
    const [items, total] = await builder
      .orderBy('s.createdAt', 'DESC')
      .addOrderBy('s.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return {
      items: items.map((settlement) =>
        toSettlementView(settlement, settlement.partner.businessName),
      ),
      total,
      page,
      limit,
    };
  }
}
