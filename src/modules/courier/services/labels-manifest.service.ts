import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Not, Repository } from 'typeorm';
import { CourierCompany } from '@/modules/courier/entities/courier-company.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import {
  toPickupView,
  CourierShipmentView,
} from '@/modules/courier/services/courier-portal.service';
import { summariseManifest } from '@/modules/courier/utils/manifest.util';
import { DAY_MS, pakistanDayStart } from '@/modules/orders/utils/pakistan-day.util';
import { StoreProfileService } from '@/modules/store-profile/services/store-profile.service';

export interface ShipmentLabel {
  shipmentNumber: string;
  trackingNumber: string | null;
  orderNumber: string;
  bookedAt: Date;
  courier: { name: string; code: string };
  /** Where the parcel is collected from. Null until the store's address is set. */
  sender: CourierShipmentView['pickup'];
  recipient: CourierShipmentView['recipient'];
  pieceCount: number;
  weightKg: number | null;
  codAmount: number;
  /** "COLLECT" when the courier must take cash; "PREPAID" otherwise. */
  payment: 'COLLECT' | 'PREPAID';
}

export interface ManifestRow {
  shipmentNumber: string;
  trackingNumber: string | null;
  orderNumber: string;
  status: ShipmentStatus;
  recipientName: string;
  recipientPhone: string;
  recipientCity: string;
  recipientAddress: string;
  pickupName: string;
  pieceCount: number;
  weightKg: number | null;
  codAmount: number;
}

export interface ManifestData {
  courier: { name: string; code: string };
  date: string;
  generatedAt: string;
  rows: ManifestRow[];
  totals: ReturnType<typeof summariseManifest>;
}

/** Today’s date in Pakistan, as YYYY-MM-DD. */
export const pakistanToday = (now = new Date()): string =>
  new Date(now.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Printable paperwork: one label per parcel, and a manifest per courier per day. The data is shaped here and
 * printed by the client, so no separate PDF service is needed.
 */
@Injectable()
export class LabelsManifestService {
  constructor(
    @InjectRepository(Shipment)
    private readonly shipmentsRepository: Repository<Shipment>,
    @InjectRepository(CourierCompany)
    private readonly couriersRepository: Repository<CourierCompany>,
    private readonly storeProfiles: StoreProfileService,
  ) {}

  /** A parcel label. Pass a courier id to limit it to that courier's parcels. */
  async label(shipmentId: string, courierId: string | null): Promise<ShipmentLabel> {
    const shipment = await this.shipmentsRepository.findOne({
      where: courierId ? { id: shipmentId, courierId } : { id: shipmentId },
      relations: { order: true, branch: true, courier: true },
    });
    if (!shipment) {
      throw new NotFoundException('Shipment not found');
    }
    const store = await this.storeProfiles.get();
    const address = shipment.order?.shippingAddress;
    return {
      shipmentNumber: shipment.shipmentNumber,
      trackingNumber: shipment.trackingNumber,
      orderNumber: shipment.order?.orderNumber ?? '',
      bookedAt: shipment.bookedAt,
      courier: { name: shipment.courier.name, code: shipment.courier.code },
      sender: toPickupView(shipment.branch, store),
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
      pieceCount: shipment.pieceCount,
      weightKg: shipment.weightKg,
      codAmount: shipment.codAmount,
      payment: shipment.codAmount > 0 ? 'COLLECT' : 'PREPAID',
    };
  }

  /**
   * The courier's parcels booked on one Pakistan calendar day, excluding cancelled ones. The courier signs this
   * when it takes the parcels.
   */
  async manifest(courierId: string, day: string): Promise<ManifestData> {
    const start = pakistanDayStart(day);
    const end = new Date(start.getTime() + DAY_MS);
    const courier = await this.couriersRepository.findOne({ where: { id: courierId } });
    if (!courier) {
      throw new NotFoundException('Courier not found');
    }

    const shipments = await this.shipmentsRepository.find({
      where: {
        courierId,
        bookedAt: Between(start, end),
        status: Not(ShipmentStatus.CANCELLED),
      },
      relations: { order: true, branch: true },
      order: { bookedAt: 'ASC', shipmentNumber: 'ASC' },
    });
    const store = await this.storeProfiles.get();

    const rows: ManifestRow[] = shipments.map((shipment) => {
      const address = shipment.order?.shippingAddress;
      return {
        shipmentNumber: shipment.shipmentNumber,
        trackingNumber: shipment.trackingNumber,
        orderNumber: shipment.order?.orderNumber ?? '',
        status: shipment.status,
        recipientName: address?.fullName ?? '',
        recipientPhone: address?.phone ?? '',
        recipientCity: address?.city ?? '',
        recipientAddress: [address?.line1, address?.line2, address?.city]
          .filter(Boolean)
          .join(', '),
        pickupName: toPickupView(shipment.branch, store)?.name ?? 'Store',
        pieceCount: shipment.pieceCount,
        weightKg: shipment.weightKg,
        codAmount: shipment.codAmount,
      };
    });

    return {
      courier: { name: courier.name, code: courier.code },
      date: day,
      generatedAt: new Date().toISOString(),
      rows,
      totals: summariseManifest(rows),
    };
  }
}
