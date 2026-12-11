import { Controller, Get, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { ListPartnerCommissionLinesQueryDto } from '@/modules/partners/dto/list-partner-commission-lines-query.dto';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { PartnersService } from '@/modules/partners/services/partners.service';
import { PartnerLedgerService } from '@/modules/partners/services/partner-ledger.service';

export interface PartnerCommissionSummaryView {
  /** Everything the partner owes SS: unsettledCommission plus awaitingConfirmation. Same figure as the overview. */
  totalDue: number;
  /** Commission on completed sales that no payment request has picked up yet. */
  unsettledCommission: number;
  /** Open payment requests from SS: awaiting the partner's payment or SS's confirmation of the proof. */
  awaitingConfirmation: number;
  /** Completed sales that are not yet in a payment request. */
  salesCount: number;
  currency: 'PKR';
}

export interface PartnerCommissionLineView {
  id: string;
  createdAt: Date;
  billAmount: number;
  commissionAmount: number;
  status: PartnerTransactionStatus;
}

/**
 * The partner sees the total commission only (Q11). School and franchise shares are internal
 * and never appear in these responses.
 */
@ApiTags('Partner commission')
@ApiBearerAuth()
@Roles(UserRole.PARTNER)
@Controller('partner/commission')
export class PartnerCommissionController {
  constructor(
    private readonly partnersService: PartnersService,
    private readonly ledgerService: PartnerLedgerService,
    @InjectRepository(PartnerTransaction)
    private readonly transactionsRepository: Repository<PartnerTransaction>,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Commission you owe SS: total, unsettled sales and payments awaiting confirmation' })
  async summary(@CurrentUser() user: AuthenticatedUser): Promise<PartnerCommissionSummaryView> {
    const { partner } = await this.partnersService.getMembership(user.id);
    const [unsettledCommission, open, row] = await Promise.all([
      this.ledgerService.unsettledCommission(partner.id),
      this.ledgerService.openSettlements(partner.id),
      this.transactionsRepository
        .createQueryBuilder('tx')
        .select('COUNT(tx.id)', 'salesCount')
        .where('tx.partnerId = :partnerId', { partnerId: partner.id })
        .andWhere('tx.status = :status', { status: PartnerTransactionStatus.COMPLETED })
        .andWhere('tx.settlementId IS NULL')
        .getRawOne<{ salesCount: string }>(),
    ]);

    const awaitingConfirmation = open.amount;
    return {
      totalDue: Math.round((unsettledCommission + awaitingConfirmation) * 100) / 100,
      unsettledCommission,
      awaitingConfirmation,
      salesCount: Number(row?.salesCount ?? 0),
      currency: 'PKR',
    };
  }

  @Get('lines')
  @ApiOperation({ summary: 'Sales with their commission amount, newest first' })
  async lines(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPartnerCommissionLinesQueryDto,
  ): Promise<PaginatedResult<PartnerCommissionLineView>> {
    const { partner } = await this.partnersService.getMembership(user.id);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const [rows, total] = await this.transactionsRepository.findAndCount({
      where: { partnerId: partner.id },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items: rows.map((tx) => ({
        id: tx.id,
        createdAt: tx.createdAt,
        billAmount: tx.billAmount,
        commissionAmount: tx.commissionAmount,
        status: tx.status,
      })),
      total,
      page,
      limit,
    };
  }
}
