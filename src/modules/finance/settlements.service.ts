import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, In, IsNull, Not, Repository } from 'typeorm';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { MoneyApproval } from '@/modules/approvals/entities/money-approval.entity';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { CommissionService } from '@/modules/commission/commission.service';
import { CommissionEntry } from '@/modules/commission/entities/commission-entry.entity';
import { CommissionEntryStatus } from '@/modules/commission/enums/commission-entry-status.enum';
import { GenerateSettlementDto } from '@/modules/finance/dto/generate-settlement.dto';
import { ListSettlementsQueryDto } from '@/modules/finance/dto/list-settlements-query.dto';
import { SettlementStatement } from '@/modules/finance/entities/settlement-statement.entity';
import { SettlementStatus } from '@/modules/finance/enums/settlement-status.enum';

@Injectable()
export class SettlementsService {
  constructor(
    @InjectRepository(SettlementStatement)
    private readonly statementsRepository: Repository<SettlementStatement>,
    private readonly commissionService: CommissionService,
    private readonly auditLogService: AuditLogService,
    private readonly dataSource: DataSource,
    private readonly approvals: ApprovalsService,
  ) {}

  async generate(dto: GenerateSettlementDto, actorUserId: string): Promise<SettlementStatement> {
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException('periodEnd cannot be before periodStart');
    }

    // Release anything that just crossed the return-window hold so this statement includes it.
    await this.commissionService.releaseElapsedHolds();

    const periodEndExclusive = new Date(dto.periodEnd);
    periodEndExclusive.setDate(periodEndExclusive.getDate() + 1);

    // One transaction with the selected entries row-locked: a concurrent generate for the same
    // beneficiary waits here and, once it proceeds, no longer sees these entries as unassigned.
    const statement = await this.dataSource.transaction(async (em) => {
      const entriesRepository = em.getRepository(CommissionEntry);
      const entries = await entriesRepository.find({
        where: {
          beneficiaryUserId: dto.beneficiaryUserId,
          status: CommissionEntryStatus.EARNED,
          settlementStatementId: IsNull(),
          createdAt: Between(new Date(dto.periodStart), periodEndExclusive),
        },
        lock: { mode: 'pessimistic_write' },
      });

      const totalAmount = entries.reduce((sum, entry) => sum + entry.amount, 0);

      const statements = em.getRepository(SettlementStatement);
      const created = await statements.save(
        statements.create({
          beneficiaryUserId: dto.beneficiaryUserId,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          totalAmount,
          entryCount: entries.length,
        }),
      );

      if (entries.length > 0) {
        await entriesRepository.update(
          { id: In(entries.map((entry) => entry.id)) },
          { settlementStatementId: created.id },
        );
      }
      // M4: the statement needs approval before it can be marked paid. The generator can't approve it.
      await this.approvals.open(em, {
        entityType: 'settlement',
        entityId: created.id,
        amount: totalAmount,
        requestedBy: actorUserId,
      });
      return created;
    });

    await this.auditLogService.record({
      actorUserId,
      action: 'settlement.generated',
      entityName: 'SettlementStatement',
      entityId: statement.id,
      newValue: {
        beneficiaryUserId: statement.beneficiaryUserId,
        periodStart: statement.periodStart,
        periodEnd: statement.periodEnd,
        totalAmount: statement.totalAmount,
        entryCount: statement.entryCount,
      },
    });

    return statement;
  }

  /** First approval step for a statement (M4). The generator cannot be the approver. */
  async approve(id: string, actorUserId: string): Promise<SettlementStatement> {
    return this.approveStep(id, actorUserId, 'first');
  }

  /** Second approval step. Needs a first approval and a different admin. */
  async secondApprove(id: string, actorUserId: string): Promise<SettlementStatement> {
    return this.approveStep(id, actorUserId, 'second');
  }

  private async approveStep(
    id: string,
    actorUserId: string,
    step: 'first' | 'second',
  ): Promise<SettlementStatement> {
    await this.dataSource.transaction(async (em) => {
      const statement = await em.getRepository(SettlementStatement).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!statement) {
        throw new NotFoundException('Settlement statement not found');
      }
      if (statement.status === SettlementStatus.PAID) {
        throw new BadRequestException('This statement has already been marked paid');
      }
      // Statements generated before approvals existed have no row yet: open it with no requester restriction.
      let approval = await em.getRepository(MoneyApproval).findOne({
        where: { entityType: 'settlement', entityId: id },
      });
      if (!approval) {
        approval = await this.approvals.open(em, {
          entityType: 'settlement',
          entityId: id,
          amount: statement.totalAmount,
          requestedBy: null,
        });
      }
      if (step === 'second' && !approval.firstApprovedBy) {
        throw new BadRequestException('The first approval must be recorded before a second approval');
      }
      await this.approvals.approve(em, { entityType: 'settlement', entityId: id, actorId: actorUserId });
    });
    return this.findOrFail(id);
  }

  async markPaid(id: string, actorUserId: string): Promise<SettlementStatement> {
    const statement = await this.findOrFail(id);
    if (statement.status === SettlementStatus.PAID) {
      throw new BadRequestException('This statement has already been marked paid');
    }
    // M4: every approval the amount needs must be recorded first.
    if (!(await this.approvals.isFullyApproved(this.dataSource.manager, 'settlement', id))) {
      throw new BadRequestException('This statement needs its approvals before it can be marked paid');
    }
    // Conditional on not yet being paid, so two concurrent mark-paid calls cannot both apply and audit.
    const result = await this.statementsRepository.update(
      { id, status: Not(SettlementStatus.PAID) },
      { status: SettlementStatus.PAID, paidAt: new Date() },
    );
    if (!result.affected) {
      throw new BadRequestException('This statement has already been marked paid');
    }

    await this.auditLogService.record({
      actorUserId,
      action: 'settlement.marked_paid',
      entityName: 'SettlementStatement',
      entityId: id,
      previousValue: { status: statement.status },
      newValue: { status: SettlementStatus.PAID, totalAmount: statement.totalAmount },
    });

    return this.findOrFail(id);
  }

  async listAll(query: ListSettlementsQueryDto): Promise<SettlementStatement[]> {
    const where: FindOptionsWhere<SettlementStatement> = {};
    if (query.beneficiaryUserId) where.beneficiaryUserId = query.beneficiaryUserId;
    if (query.status) where.status = query.status;
    return this.statementsRepository.find({
      where,
      relations: { beneficiary: true },
      order: { generatedAt: 'DESC' },
    });
  }

  async listMine(beneficiaryUserId: string): Promise<SettlementStatement[]> {
    return this.statementsRepository.find({
      where: { beneficiaryUserId },
      order: { generatedAt: 'DESC' },
    });
  }

  async findOrFail(id: string): Promise<SettlementStatement> {
    const statement = await this.statementsRepository.findOne({ where: { id } });
    if (!statement) {
      throw new NotFoundException('Settlement statement not found');
    }
    return statement;
  }
}
