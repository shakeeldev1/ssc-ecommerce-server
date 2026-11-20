import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { AddShipmentEventDto, ShipmentsQueryDto } from '@/modules/courier/dto/shipment.dto';
import { CodRemittance } from '@/modules/courier/entities/cod-remittance.entity';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import { ShipmentsService } from '@/modules/courier/services/shipments.service';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { StoreProfile } from '@/modules/store-profile/entities/store-profile.entity';
import { StoreProfileService } from '@/modules/store-profile/services/store-profile.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CreateCourierLoginDto } from '@/modules/courier/dto/courier-login.dto';
import {
  CourierAccountsService,
  CourierLoginView,
} from '@/modules/courier/services/courier-accounts.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';

/**
 * Where a courier collects a parcel: the vendor branch for its lines, or the store's own dispatch address.
 * Null only when the store's address has not been set yet.
 */
export const toPickupView = (
  branch: VendorBranch | null,
  store: StoreProfile | null,
): CourierShipmentView['pickup'] => {
  if (branch) {
    return {
      name: branch.name,
      phone: branch.phone,
      addressLine1: branch.addressLine1,
      city: branch.city,
    };
  }
  if (!store) return null;
  return {
    name: store.name,
    phone: store.phone,
    addressLine1: store.addressLine1,
    city: store.city,
  };
};

/** The steps a courier records. Booking, cancelling and returns to the store are admin decisions. */
export const COURIER_RECORDABLE_STEPS: readonly ShipmentStatus[] = [
  ShipmentStatus.PICKED_UP,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.OUT_FOR_DELIVERY,
  ShipmentStatus.DELIVERED,
  ShipmentStatus.DELIVERY_FAILED,
  ShipmentStatus.RETURNED,
];

/** What a courier sees about a parcel: what they need to collect and deliver it, and nothing about pricing or other couriers. */
export interface CourierShipmentView {
  id: string;
  shipmentNumber: string;
  status: ShipmentStatus;
  trackingNumber: string | null;
  pieceCount: number;
  weightKg: number | null;
  codAmount: number;
  codReceivedAmount: number;
  bookedAt: Date;
  deliveredAt: Date | null;
  orderNumber: string;
  recipient: {
    fullName: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string | null;
    country: string;
  };
  /** Where the parcel is collected. Null for the store's own lines, which leave from the store. */
  pickup: { name: string; phone: string; addressLine1: string | null; city: string | null } | null;
}

export interface CourierDashboard {
  counts: Record<ShipmentStatus, number>;
  /** Parcels still in the courier's hands. */
  active: number;
  /** Delivered out of all attempts that have ended (delivered, failed or returned). Null when none have ended. */
  successRate: number | null;
  codDue: number;
  codReceived: number;
  codOutstanding: number;
}

@Injectable()
export class CourierPortalService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Shipment)
    private readonly shipmentsRepository: Repository<Shipment>,
    @InjectRepository(ShipmentEvent)
    private readonly eventsRepository: Repository<ShipmentEvent>,
    @InjectRepository(CodRemittance)
    private readonly remittancesRepository: Repository<CodRemittance>,
    private readonly shipmentsService: ShipmentsService,
    private readonly storeProfiles: StoreProfileService,
    private readonly courierAccounts: CourierAccountsService,
  ) {}

  /**
   * The courier company of a courier admin. Only a courier login with the admin flag may manage the company's
   * logins; every other login is refused.
   */
  async courierAdminIdFor(userId: string): Promise<string> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user || user.role !== UserRole.COURIER || !user.courierId || !user.isCourierAdmin) {
      throw new ForbiddenException('Only courier admins can manage logins');
    }
    return user.courierId;
  }

  async listTeam(actor: AuthenticatedUser): Promise<CourierLoginView[]> {
    const courierId = await this.courierAdminIdFor(actor.id);
    return this.courierAccounts.listLogins(courierId);
  }

  async createTeamLogin(
    actor: AuthenticatedUser,
    dto: CreateCourierLoginDto,
  ): Promise<CourierLoginView> {
    const courierId = await this.courierAdminIdFor(actor.id);
    return this.courierAccounts.createLogin(actor, courierId, dto);
  }

  async setTeamLoginStatus(
    actor: AuthenticatedUser,
    userId: string,
    status: 'active' | 'suspended',
  ): Promise<CourierLoginView> {
    const courierId = await this.courierAdminIdFor(actor.id);
    return this.courierAccounts.setLoginStatus(actor, courierId, userId, status);
  }

  /** The courier company this login works for. A login with no courier company gets nothing. */
  async courierIdFor(userId: string): Promise<string> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user || user.role !== UserRole.COURIER || !user.courierId) {
      throw new ForbiddenException('This account is not linked to a courier company');
    }
    return user.courierId;
  }

  async dashboard(userId: string): Promise<CourierDashboard> {
    const courierId = await this.courierIdFor(userId);

    const rows = await this.shipmentsRepository
      .createQueryBuilder('s')
      .select('s.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('s.courier_id = :courierId', { courierId })
      .groupBy('s.status')
      .getRawMany<{ status: ShipmentStatus; count: string }>();

    const counts = Object.fromEntries(
      Object.values(ShipmentStatus).map((status) => [status, 0]),
    ) as Record<ShipmentStatus, number>;
    for (const row of rows) {
      counts[row.status] = Number(row.count);
    }

    const money = await this.shipmentsRepository
      .createQueryBuilder('s')
      .select('COALESCE(SUM(s.cod_amount), 0)', 'due')
      .addSelect('COALESCE(SUM(s.cod_received_amount), 0)', 'received')
      .addSelect(
        'COALESCE(SUM(CASE WHEN s.status = :delivered THEN s.cod_amount - s.cod_received_amount ELSE 0 END), 0)',
        'outstanding',
      )
      .where('s.courier_id = :courierId', { courierId })
      .setParameter('delivered', ShipmentStatus.DELIVERED)
      .getRawOne<{ due: string; received: string; outstanding: string }>();

    const ended = counts.delivered + counts.delivery_failed + counts.returned;
    return {
      counts,
      active:
        counts.booked +
        counts.picked_up +
        counts.in_transit +
        counts.out_for_delivery +
        counts.delivery_failed,
      successRate: ended === 0 ? null : Math.round((counts.delivered / ended) * 1000) / 10,
      codDue: Number(money?.due ?? 0),
      codReceived: Number(money?.received ?? 0),
      codOutstanding: Number(money?.outstanding ?? 0),
    };
  }

  async listShipments(
    userId: string,
    query: ShipmentsQueryDto,
  ): Promise<PaginatedResult<CourierShipmentView>> {
    const courierId = await this.courierIdFor(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.shipmentsRepository.findAndCount({
      where: { courierId, ...(query.status ? { status: query.status } : {}) },
      relations: { order: true, branch: true },
      order: { bookedAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const store = await this.storeProfiles.get();
    return { items: items.map((shipment) => this.toView(shipment, store)), total, page, limit };
  }

  async getShipment(
    userId: string,
    id: string,
  ): Promise<CourierShipmentView & { events: ShipmentEvent[] }> {
    const shipment = await this.ownedShipment(userId, id);
    const events = await this.eventsRepository.find({
      where: { shipmentId: id },
      order: { occurredAt: 'ASC', createdAt: 'ASC' },
    });
    return { ...this.toView(shipment, await this.storeProfiles.get()), events };
  }

  async setTracking(
    userId: string,
    id: string,
    trackingNumber: string,
  ): Promise<CourierShipmentView> {
    await this.ownedShipment(userId, id);
    await this.shipmentsService.updateTracking(userId, id, trackingNumber);
    return this.toView(await this.ownedShipment(userId, id), await this.storeProfiles.get());
  }

  async recordStep(
    userId: string,
    id: string,
    dto: AddShipmentEventDto,
  ): Promise<CourierShipmentView> {
    await this.ownedShipment(userId, id);
    if (!COURIER_RECORDABLE_STEPS.includes(dto.status)) {
      throw new BadRequestException(
        'Couriers record pickup, transit, out for delivery, delivered, failed delivery or returned',
      );
    }
    await this.shipmentsService.addEvent(userId, id, dto);
    return this.toView(await this.ownedShipment(userId, id), await this.storeProfiles.get());
  }

  /** The COD still owed by this courier, the parcels it applies to, and recent payments made. */
  async cod(userId: string): Promise<{
    outstanding: {
      id: string;
      shipmentNumber: string;
      orderNumber: string;
      deliveredAt: Date | null;
      owed: number;
    }[];
    totalOutstanding: number;
    remittances: { id: string; amount: number; reference: string | null; remittedAt: Date }[];
  }> {
    const courierId = await this.courierIdFor(userId);
    const delivered = await this.shipmentsRepository.find({
      where: { courierId, status: ShipmentStatus.DELIVERED },
      relations: { order: true },
      order: { deliveredAt: 'ASC', id: 'ASC' },
    });
    const outstanding = delivered
      .map((shipment) => ({
        id: shipment.id,
        shipmentNumber: shipment.shipmentNumber,
        orderNumber: shipment.order?.orderNumber ?? '',
        deliveredAt: shipment.deliveredAt,
        owed: Math.round((shipment.codAmount - shipment.codReceivedAmount) * 100) / 100,
      }))
      .filter((item) => item.owed > 0);

    const remittances = await this.remittancesRepository.find({
      where: { courierId },
      order: { remittedAt: 'DESC' },
      take: 50,
    });

    return {
      outstanding,
      totalOutstanding:
        Math.round(outstanding.reduce((sum, item) => sum + item.owed, 0) * 100) / 100,
      remittances: remittances.map((remittance) => ({
        id: remittance.id,
        amount: remittance.amount,
        reference: remittance.reference,
        remittedAt: remittance.remittedAt,
      })),
    };
  }

  /** Loads a shipment only if it belongs to this courier. Anything else reads as not found. */
  private async ownedShipment(userId: string, id: string): Promise<Shipment> {
    const courierId = await this.courierIdFor(userId);
    const shipment = await this.shipmentsRepository.findOne({
      where: { id, courierId },
      relations: { order: true, branch: true },
    });
    if (!shipment) {
      throw new NotFoundException('Shipment not found');
    }
    return shipment;
  }

  private toView(shipment: Shipment, store: StoreProfile | null): CourierShipmentView {
    const address = shipment.order?.shippingAddress;
    return {
      id: shipment.id,
      shipmentNumber: shipment.shipmentNumber,
      status: shipment.status,
      trackingNumber: shipment.trackingNumber,
      pieceCount: shipment.pieceCount,
      weightKg: shipment.weightKg,
      codAmount: shipment.codAmount,
      codReceivedAmount: shipment.codReceivedAmount,
      bookedAt: shipment.bookedAt,
      deliveredAt: shipment.deliveredAt,
      orderNumber: shipment.order?.orderNumber ?? '',
      recipient: {
        fullName: address?.fullName ?? '',
        phone: address?.phone ?? '',
        line1: address?.line1 ?? '',
        line2: address?.line2 ?? null,
        city: address?.city ?? '',
        state: address?.state ?? '',
        postalCode: address?.postalCode ?? null,
        country: address?.country ?? '',
      },
      pickup: toPickupView(shipment.branch, store),
    };
  }
}
