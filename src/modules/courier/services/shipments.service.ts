import { randomBytes } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import {
  AddShipmentEventDto,
  CreateShipmentDto,
  ShipmentsQueryDto,
} from '@/modules/courier/dto/shipment.dto';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import {
  LIVE_SHIPMENT_STATUSES,
  ShipmentStatus,
} from '@/modules/courier/enums/shipment-status.enum';
import {
  allGroupsDelivered,
  canMoveShipment,
  splitCodAmount,
} from '@/modules/courier/utils/shipment-rules.util';
import { OrdersService } from '@/modules/orders/orders.service';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { OrderItem } from '@/modules/orders/entities/order-item.entity';
import { Order } from '@/modules/orders/entities/order.entity';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentMethod } from '@/modules/orders/enums/payment-method.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';

/** Orders can ship once they are confirmed or further along. */
const SHIPPABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.SHIPPED,
];

const STORE_GROUP = 'store';
const groupKey = (branchId: string | null | undefined) => branchId ?? STORE_GROUP;

const shipmentNumber = (): string =>
  `SHP-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;

@Injectable()
export class ShipmentsService {
  constructor(
    @InjectRepository(Shipment)
    private readonly shipmentsRepository: Repository<Shipment>,
    @InjectRepository(ShipmentEvent)
    private readonly eventsRepository: Repository<ShipmentEvent>,
    @InjectRepository(CourierCompany)
    private readonly couriersRepository: Repository<CourierCompany>,
    @InjectRepository(OrderItem)
    private readonly orderItemsRepository: Repository<OrderItem>,
    private readonly ordersService: OrdersService,
    private readonly dataSource: DataSource,
    private readonly auditLogService: AuditLogService,
  ) {}

  /**
   * Books a shipment for one group of an order's lines: the store's own, or one vendor branch's. The COD
   * the courier must collect is the group's share of the order total, when the order is cash on delivery and
   * unpaid. The order is locked so two requests cannot book the same group twice.
   */
  async create(actorUserId: string, dto: CreateShipmentDto): Promise<Shipment> {
    return this.dataSource.transaction(async (em) => {
      const order = await em.getRepository(Order).findOne({
        where: { id: dto.orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (!SHIPPABLE_ORDER_STATUSES.includes(order.status)) {
        throw new BadRequestException(
          'Shipments can be booked for confirmed, processing or shipped orders',
        );
      }

      const courier = await em
        .getRepository(CourierCompany)
        .findOne({ where: { id: dto.courierId } });
      if (!courier || courier.status !== 'active') {
        throw new BadRequestException('Choose an active courier');
      }

      const lines = await em.getRepository(OrderItem).find({ where: { orderId: order.id } });
      const branchId = dto.branchId ?? null;
      if (!lines.some((line) => (line.branchId ?? null) === branchId)) {
        throw new BadRequestException('No lines of this order come from that branch');
      }

      const live = await em.getRepository(Shipment).count({
        where: {
          orderId: order.id,
          branchId: branchId ?? IsNull(),
          status: In(LIVE_SHIPMENT_STATUSES),
        },
      });
      if (live > 0) {
        throw new ConflictException('This part of the order already has a shipment in progress');
      }

      const codAmount = this.codShareFor(order, lines, branchId);
      const shipment = await em.getRepository(Shipment).save(
        em.getRepository(Shipment).create({
          shipmentNumber: shipmentNumber(),
          orderId: order.id,
          branchId,
          courierId: courier.id,
          pieceCount: dto.pieceCount ?? 1,
          weightKg: dto.weightKg ?? null,
          codAmount,
          codReceivedAmount: 0,
          status: ShipmentStatus.BOOKED,
          createdByUserId: actorUserId,
        }),
      );
      await em.getRepository(ShipmentEvent).save(
        em.getRepository(ShipmentEvent).create({
          shipmentId: shipment.id,
          status: ShipmentStatus.BOOKED,
          note: 'Booked',
          recordedByUserId: actorUserId,
        }),
      );

      await this.auditLogService.record({
        actorUserId,
        action: 'shipment.booked',
        entityName: 'Shipment',
        entityId: shipment.id,
        newValue: {
          orderId: order.id,
          branchId,
          courierId: courier.id,
          codAmount,
        },
      });
      return shipment;
    });
  }

  /** The COD this group must collect: its share of the order total, split by line value across all groups. */
  private codShareFor(order: Order, lines: OrderItem[], branchId: string | null): number {
    if (
      order.paymentMethod !== PaymentMethod.CASH_ON_DELIVERY ||
      order.paymentStatus !== PaymentStatus.UNPAID
    ) {
      return 0;
    }
    const valueByGroup = new Map<string, number>();
    for (const line of lines) {
      const key = groupKey(line.branchId);
      valueByGroup.set(key, (valueByGroup.get(key) ?? 0) + Number(line.lineTotal));
    }
    const keys = [...valueByGroup.keys()];
    const shares = splitCodAmount(
      Number(order.totalAmount),
      keys.map((key) => valueByGroup.get(key) ?? 0),
    );
    return shares[keys.indexOf(groupKey(branchId))] ?? 0;
  }

  async list(query: ShipmentsQueryDto): Promise<PaginatedResult<Shipment>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.shipmentsRepository.findAndCount({
      where: {
        ...(query.orderId ? { orderId: query.orderId } : {}),
        ...(query.courierId ? { courierId: query.courierId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      relations: { courier: true, branch: true },
      order: { bookedAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  async findOne(id: string): Promise<Shipment & { events: ShipmentEvent[] }> {
    const shipment = await this.shipmentsRepository.findOne({
      where: { id },
      relations: { courier: true, branch: true },
    });
    if (!shipment) {
      throw new NotFoundException('Shipment not found');
    }
    const events = await this.eventsRepository.find({
      where: { shipmentId: id },
      order: { occurredAt: 'ASC', createdAt: 'ASC' },
    });
    return Object.assign(shipment, { events });
  }

  async updateTracking(actorUserId: string, id: string, trackingNumber: string): Promise<Shipment> {
    const shipment = await this.shipmentsRepository.findOne({ where: { id } });
    if (!shipment) {
      throw new NotFoundException('Shipment not found');
    }
    if (shipment.status === ShipmentStatus.CANCELLED) {
      throw new BadRequestException('A cancelled shipment cannot be given a tracking number');
    }
    const previous = shipment.trackingNumber;
    shipment.trackingNumber = trackingNumber;
    const saved = await this.shipmentsRepository.save(shipment);
    await this.auditLogService.record({
      actorUserId,
      action: 'shipment.tracking_set',
      entityName: 'Shipment',
      entityId: id,
      previousValue: { trackingNumber: previous },
      newValue: { trackingNumber },
    });
    return saved;
  }

  /** Records a status step. Only the moves the transition rules allow are accepted. */
  async addEvent(actorUserId: string, id: string, dto: AddShipmentEventDto): Promise<Shipment> {
    const saved = await this.dataSource.transaction(async (em) => {
      const shipment = await em.getRepository(Shipment).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!shipment) {
        throw new NotFoundException('Shipment not found');
      }
      if (!canMoveShipment(shipment.status, dto.status)) {
        throw new BadRequestException(
          `A shipment cannot move from ${shipment.status.replace(/_/g, ' ')} to ${dto.status.replace(/_/g, ' ')}`,
        );
      }

      const previous = shipment.status;
      shipment.status = dto.status;
      if (dto.status === ShipmentStatus.DELIVERED) {
        shipment.deliveredAt = new Date();
      }
      const saved = await em.getRepository(Shipment).save(shipment);
      await em.getRepository(ShipmentEvent).save(
        em.getRepository(ShipmentEvent).create({
          shipmentId: id,
          status: dto.status,
          note: dto.note ?? null,
          recordedByUserId: actorUserId,
        }),
      );
      await this.auditLogService.record({
        actorUserId,
        action: 'shipment.status_changed',
        entityName: 'Shipment',
        entityId: id,
        previousValue: { status: previous },
        newValue: { status: dto.status },
      });
      return saved;
    });

    // Runs after the step is committed. The order follows only once every part of it is delivered.
    if (dto.status === ShipmentStatus.DELIVERED) {
      await this.completeOrderIfDelivered(saved.orderId, actorUserId);
    }
    return saved;
  }

  private async completeOrderIfDelivered(orderId: string, actorUserId: string): Promise<void> {
    const lines = await this.orderItemsRepository.find({ where: { orderId } });
    const delivered = await this.shipmentsRepository.find({
      where: { orderId, status: ShipmentStatus.DELIVERED },
    });
    if (
      !allGroupsDelivered(
        lines.map((line) => line.branchId),
        delivered.map((s) => s.branchId),
      )
    ) {
      return;
    }
    await this.ordersService.markDelivered(
      orderId,
      actorUserId,
      'Every part of the order has been delivered',
    );
  }
}
