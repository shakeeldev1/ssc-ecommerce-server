import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { roundMoney } from '@/common/money/round-money';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import {
  AdjustRemittanceDto,
  CreateCourierDto,
  RecordRemittanceDto,
  UpdateCourierDto,
} from '@/modules/courier/dto/courier.dto';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { CodRemittanceAllocation } from '@/modules/courier/entities/cod-remittance-allocation.entity';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import { allocateCodFifo } from '@/modules/courier/utils/shipment-rules.util';

export interface CourierWithCod extends CourierCompany {
  /** COD still to be remitted by this courier, across delivered shipments. */
  codOutstanding: number;
  /** Delivered shipments that still owe COD. */
  openShipments: number;
}

@Injectable()
export class CouriersService {
  constructor(
    @InjectRepository(CourierCompany)
    private readonly couriersRepository: Repository<CourierCompany>,
    @InjectRepository(Shipment)
    private readonly shipmentsRepository: Repository<Shipment>,
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
  ) {}

  /** Every courier, with the COD it still owes. */
  async list(): Promise<CourierWithCod[]> {
    const couriers = await this.couriersRepository.find({ order: { name: 'ASC' } });
    const totals = await this.shipmentsRepository
      .createQueryBuilder('s')
      .select('s.courier_id', 'courierId')
      .addSelect('COALESCE(SUM(s.cod_amount - s.cod_received_amount), 0)', 'codOutstanding')
      .addSelect('COUNT(*)', 'openShipments')
      .where('s.status = :delivered', { delivered: ShipmentStatus.DELIVERED })
      .andWhere('s.cod_amount > s.cod_received_amount')
      .groupBy('s.courier_id')
      .getRawMany<{ courierId: string; codOutstanding: string; openShipments: string }>();

    const byCourier = new Map(totals.map((row) => [row.courierId, row]));
    return couriers.map((courier) => {
      const row = byCourier.get(courier.id);
      return {
        ...courier,
        codOutstanding: row ? Number(row.codOutstanding) : 0,
        openShipments: row ? Number(row.openShipments) : 0,
      };
    });
  }

  async create(actorUserId: string, dto: CreateCourierDto): Promise<CourierCompany> {
    await this.assertUnique(dto.name, dto.code);
    const courier = await this.couriersRepository.save(
      this.couriersRepository.create({
        name: dto.name,
        code: dto.code,
        contactPhone: dto.contactPhone ?? null,
        contactEmail: dto.contactEmail ?? null,
        notes: dto.notes ?? null,
        status: 'active',
      }),
    );
    await this.auditLogService.record({
      actorUserId,
      action: 'courier.created',
      entityName: 'CourierCompany',
      entityId: courier.id,
      newValue: { name: courier.name, code: courier.code },
    });
    return courier;
  }

  async update(actorUserId: string, id: string, dto: UpdateCourierDto): Promise<CourierCompany> {
    const courier = await this.findOrFail(id);
    if (
      (dto.name !== undefined && dto.name !== courier.name) ||
      (dto.code !== undefined && dto.code !== courier.code)
    ) {
      await this.assertUnique(dto.name ?? courier.name, dto.code ?? courier.code, courier.id);
    }
    const before = { name: courier.name, code: courier.code, status: courier.status };
    const patch = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.code !== undefined ? { code: dto.code } : {}),
      ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone ?? null } : {}),
      ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail ?? null } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes ?? null } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
    };
    Object.assign(courier, patch);
    const saved = await this.couriersRepository.save(courier);
    await this.auditLogService.record({
      actorUserId,
      action: 'courier.updated',
      entityName: 'CourierCompany',
      entityId: saved.id,
      previousValue: before,
      newValue: { name: saved.name, code: saved.code, status: saved.status },
    });
    return saved;
  }

  /**
   * Records cash a courier has paid over. It settles the courier's oldest delivered COD shipments first,
   * and cannot exceed what the courier still owes.
   */
  async recordRemittance(
    actorUserId: string,
    courierId: string,
    dto: RecordRemittanceDto,
  ): Promise<CodRemittance> {
    return this.dataSource.transaction(async (em) => {
      const courier = await em.getRepository(CourierCompany).findOne({ where: { id: courierId } });
      if (!courier) {
        throw new NotFoundException('Courier not found');
      }

      // Locked, so two remittances for the same courier cannot both settle the same shipment.
      const owing = await em
        .getRepository(Shipment)
        .createQueryBuilder('s')
        .where('s.courierId = :courierId', { courierId })
        .andWhere('s.status = :delivered', { delivered: ShipmentStatus.DELIVERED })
        .andWhere('s.codAmount > s.codReceivedAmount')
        .orderBy('s.deliveredAt', 'ASC')
        .addOrderBy('s.id', 'ASC')
        .setLock('pessimistic_write')
        .getMany();

      const { allocations, unallocated } = allocateCodFifo(
        owing.map((shipment) => ({
          id: shipment.id,
          outstanding: shipment.codAmount - shipment.codReceivedAmount,
        })),
        dto.amount,
      );
      if (unallocated > 0) {
        throw new BadRequestException(
          `This remittance is more than ${courier.name} owes. Their outstanding COD is less than the amount entered.`,
        );
      }

      const remittance = await em.getRepository(CodRemittance).save(
        em.getRepository(CodRemittance).create({
          courierId,
          amount: dto.amount,
          reference: dto.reference ?? null,
          remittedAt: dto.remittedAt ? new Date(dto.remittedAt) : new Date(),
          recordedByUserId: actorUserId,
        }),
      );

      const shipments = new Map(owing.map((shipment) => [shipment.id, shipment]));
      for (const allocation of allocations) {
        await em.getRepository(CodRemittanceAllocation).save(
          em.getRepository(CodRemittanceAllocation).create({
            remittanceId: remittance.id,
            shipmentId: allocation.shipmentId,
            amount: allocation.amount,
          }),
        );
        const shipment = shipments.get(allocation.shipmentId);
        if (shipment) {
          shipment.codReceivedAmount =
            Math.round((shipment.codReceivedAmount + allocation.amount) * 100) / 100;
          await em.getRepository(Shipment).save(shipment);
        }
      }

      await this.auditLogService.record({
        actorUserId,
        action: 'courier.cod_remitted',
        entityName: 'CourierCompany',
        entityId: courierId,
        newValue: {
          amount: dto.amount,
          reference: dto.reference ?? null,
          shipments: allocations.length,
        },
      });
      return remittance;
    });
  }

  /**
   * Corrects a recorded remittance (H13). The original row is never edited: a linked adjustment row is
   * written, and its allocations move the shipments' COD received figures.
   * - Negative: reverses cash this remittance settled, newest allocation first. It cannot reverse more
   *   than the remittance still holds (after earlier adjustments).
   * - Positive: settles more COD, FIFO over the courier's open shipments (the same over-collection guard).
   */
  async adjustRemittance(
    actorUserId: string,
    remittanceId: string,
    dto: AdjustRemittanceDto,
  ): Promise<CodRemittance> {
    const amount = roundMoney(dto.amount);
    if (amount === 0) {
      throw new BadRequestException('An adjustment must be a non-zero amount');
    }

    return this.dataSource.transaction(async (em) => {
      const remittances = em.getRepository(CodRemittance);
      // Locked, so two adjustments to one remittance cannot both reverse the same allocation.
      const original = await remittances.findOne({
        where: { id: remittanceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!original) {
        throw new NotFoundException('Remittance not found');
      }
      if (original.adjustsRemittanceId) {
        throw new BadRequestException('Adjust the original remittance, not an adjustment');
      }
      const courier = await em.getRepository(CourierCompany).findOne({ where: { id: original.courierId } });
      if (!courier) {
        throw new NotFoundException('Courier not found');
      }

      const shipments = em.getRepository(Shipment);
      let moves: { shipmentId: string; amount: number }[];

      if (amount < 0) {
        const need = roundMoney(-amount);
        // This remittance's own allocations, less what earlier adjustments already reversed per shipment.
        const rows: { shipment_id: string; remaining: string }[] = await em.query(
          `SELECT a.shipment_id,
                  a.amount + COALESCE((
                    SELECT SUM(adj.amount) FROM cod_remittance_allocations adj
                      JOIN cod_remittances ar ON ar.id = adj.remittance_id
                     WHERE ar.adjusts_remittance_id = $1 AND adj.shipment_id = a.shipment_id
                  ), 0) AS remaining
             FROM cod_remittance_allocations a
            WHERE a.remittance_id = $1
            ORDER BY a.created_at DESC, a.id DESC`,
          [original.id],
        );
        const held = roundMoney(rows.reduce((sum, row) => sum + Number(row.remaining), 0));
        if (need > held) {
          throw new BadRequestException(
            `Only ${held} is still held from this remittance, so it cannot be reduced by ${need}.`,
          );
        }
        moves = [];
        let left = need;
        for (const row of rows) {
          if (left <= 0) break;
          const take = roundMoney(Math.min(Number(row.remaining), left));
          if (take <= 0) continue;
          moves.push({ shipmentId: row.shipment_id, amount: -take });
          left = roundMoney(left - take);
        }
      } else {
        // Locked like recordRemittance, so the same shipment is never settled twice.
        const owing = await shipments
          .createQueryBuilder('s')
          .where('s.courierId = :courierId', { courierId: original.courierId })
          .andWhere('s.status = :delivered', { delivered: ShipmentStatus.DELIVERED })
          .andWhere('s.codAmount > s.codReceivedAmount')
          .orderBy('s.deliveredAt', 'ASC')
          .addOrderBy('s.id', 'ASC')
          .setLock('pessimistic_write')
          .getMany();
        const { allocations, unallocated } = allocateCodFifo(
          owing.map((shipment) => ({
            id: shipment.id,
            outstanding: shipment.codAmount - shipment.codReceivedAmount,
          })),
          amount,
        );
        if (unallocated > 0) {
          throw new BadRequestException(
            `This adjustment is more than ${courier.name} owes. Their outstanding COD is less than the amount entered.`,
          );
        }
        moves = allocations.map((allocation) => ({ shipmentId: allocation.shipmentId, amount: allocation.amount }));
      }

      const adjustment = await remittances.save(
        remittances.create({
          courierId: original.courierId,
          amount,
          reference: null,
          remittedAt: new Date(),
          recordedByUserId: actorUserId,
          adjustsRemittanceId: original.id,
          reason: dto.reason,
        }),
      );

      for (const move of moves) {
        await em.getRepository(CodRemittanceAllocation).save(
          em.getRepository(CodRemittanceAllocation).create({
            remittanceId: adjustment.id,
            shipmentId: move.shipmentId,
            amount: move.amount,
          }),
        );
        const shipment = await shipments.findOne({
          where: { id: move.shipmentId },
          lock: { mode: 'pessimistic_write' },
        });
        if (shipment) {
          shipment.codReceivedAmount = roundMoney(shipment.codReceivedAmount + move.amount);
          await shipments.save(shipment);
        }
      }

      await this.auditLogService.record({
        actorUserId,
        action: 'courier.cod_adjusted',
        entityName: 'CourierCompany',
        entityId: original.courierId,
        newValue: {
          remittanceId: original.id,
          adjustmentId: adjustment.id,
          amount,
          reason: dto.reason,
          shipments: moves.length,
        },
      });
      return adjustment;
    });
  }

  private async findOrFail(id: string): Promise<CourierCompany> {
    const courier = await this.couriersRepository.findOne({ where: { id } });
    if (!courier) {
      throw new NotFoundException('Courier not found');
    }
    return courier;
  }

  private async assertUnique(name: string, code: string, exceptId?: string): Promise<void> {
    const clash = await this.couriersRepository
      .createQueryBuilder('c')
      .where('(c.name = :name OR c.code = :code)', { name, code })
      .andWhere(exceptId ? 'c.id <> :exceptId' : '1 = 1', { exceptId })
      .getOne();
    if (clash) {
      throw new ConflictException('A courier with this name or code already exists');
    }
  }
}
