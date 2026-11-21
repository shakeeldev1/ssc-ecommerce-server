import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PartnerBranch } from '@/modules/partners/entities/partner-branch.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { pktInclusiveRange } from '@/modules/partners/utils/pkt-date.util';
import {
  byBranch,
  byOffer,
  totalOf,
  type GroupTotal,
  type ReportSaleRow,
} from '@/modules/partners/utils/report-summary.util';

export interface PartnerReportSummary {
  from: string | null;
  to: string | null;
  total: GroupTotal;
  byBranch: GroupTotal[];
  byOffer: GroupTotal[];
}

/**
 * Partner sales reports. Only completed sales count, so cancelled sales drop out. A member assigned to a
 * branch sees that branch only. Commission is shown to partner admins only.
 */
@Injectable()
export class PartnerReportsService {
  constructor(
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
    private readonly partnersService: PartnersService,
  ) {}

  async summary(userId: string, from?: string, to?: string): Promise<PartnerReportSummary> {
    const scope = await this.scope(userId);
    const range = pktInclusiveRange(from, to);

    const builder = this.transactionsRepository
      .createQueryBuilder('tx')
      .leftJoin(PartnerBranch, 'branch', 'branch.id = tx.branchId')
      .select('tx.branchId', 'branchId')
      .addSelect('branch.name', 'branchName')
      .addSelect('tx.offerNameSnapshot', 'offerName')
      .addSelect('tx.billAmount', 'billAmount')
      .addSelect('tx.discountAmount', 'discountAmount')
      .addSelect('tx.commissionAmount', 'commissionAmount');
    this.applyScope(builder, scope, range);

    const raw = await builder.getRawMany<{
      branchId: string | null;
      branchName: string | null;
      offerName: string | null;
      billAmount: string;
      discountAmount: string;
      commissionAmount: string;
    }>();

    const sales: ReportSaleRow[] = raw.map((row) => ({
      branchId: row.branchId,
      branchName: row.branchName,
      offerName: row.offerName,
      billAmount: Number(row.billAmount),
      discountAmount: Number(row.discountAmount),
      // Commission is an admin-only figure: members see sales without it.
      commissionAmount: scope.showCommission ? Number(row.commissionAmount) : 0,
    }));

    return {
      from: from ?? null,
      to: to ?? null,
      total: totalOf(sales),
      byBranch: byBranch(sales),
      byOffer: byOffer(sales),
    };
  }

  /** Every completed sale in the period, newest first, for the CSV export. */
  async transactionsForCsv(
    userId: string,
    from?: string,
    to?: string,
  ): Promise<PartnerTransaction[]> {
    const scope = await this.scope(userId);
    const range = pktInclusiveRange(from, to);
    const builder = this.transactionsRepository
      .createQueryBuilder('tx')
      .leftJoinAndSelect('tx.branch', 'branch');
    this.applyScope(builder, scope, range);
    return builder.orderBy('tx.createdAt', 'DESC').addOrderBy('tx.id', 'DESC').getMany();
  }

  private applyScope(
    builder: import('typeorm').SelectQueryBuilder<PartnerTransaction>,
    scope: { partnerId: string; branchId: string | null },
    range: { from: Date | null; to: Date | null },
  ): void {
    builder
      .where('tx.partnerId = :partnerId', { partnerId: scope.partnerId })
      .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED });
    if (scope.branchId) builder.andWhere('tx.branchId = :branchId', { branchId: scope.branchId });
    if (range.from) builder.andWhere('tx.createdAt >= :from', { from: range.from });
    if (range.to) builder.andWhere('tx.createdAt < :to', { to: range.to });
  }

  private async scope(userId: string) {
    const { partner, member } = await this.partnersService.getMembership(userId);
    return {
      partnerId: partner.id,
      branchId: member.branchId,
      showCommission: member.memberRole === PartnerMemberRole.ADMIN,
    };
  }
}
