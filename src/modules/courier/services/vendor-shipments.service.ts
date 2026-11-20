import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { VendorShipmentsQueryDto } from '@/modules/courier/dto/vendor-shipments.dto';
import { ShipmentEvent } from '@/modules/courier/entities/shipment-event.entity';
import { Shipment } from '@/modules/courier/entities/shipment.entity';
import { ShipmentStatus } from '@/modules/courier/enums/shipment-status.enum';
import { VendorsService } from '@/modules/vendors/vendors.service';

/** A branch shipment as the vendor sees it: where it ships from, who it goes to, and how it is moving. */
export interface VendorShipmentView {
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
  branch: { id: string; name: string };
  courier: { name: string };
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
}

/**
 * The vendor's view of shipments from their own branches. Read only: couriers and the store record the steps.
 * Shipments for the store's own lines, and for other vendors, are never returned.
 */
@Injectable()
export class VendorShipmentsService {
  constructor(
    @InjectRepository(Shipment)
    private readonly shipmentsRepository: Repository<Shipment>,
    @InjectRepository(ShipmentEvent)
    private readonly eventsRepository: Repository<ShipmentEvent>,
    private readonly vendorsService: VendorsService,
  ) {}

  async list(
    userId: string,
    query: VendorShipmentsQueryDto,
  ): Promise<PaginatedResult<VendorShipmentView>> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.shipmentsRepository.findAndCount({
      where: {
        branch: { vendorId },
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      relations: { branch: true, courier: true, order: true },
      order: { bookedAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items: items.map(toView), total, page, limit };
  }

  async getOne(
    userId: string,
    id: string,
  ): Promise<
    VendorShipmentView & {
      events: { id: string; status: ShipmentStatus; note: string | null; occurredAt: Date }[];
    }
  > {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const shipment = await this.shipmentsRepository.findOne({
      where: { id, branch: { vendorId } },
      relations: { branch: true, courier: true, order: true },
    });
    if (!shipment) {
      throw new NotFoundException('Shipment not found');
    }
    const events = await this.eventsRepository.find({
      where: { shipmentId: id },
      order: { occurredAt: 'ASC', createdAt: 'ASC' },
    });
    return {
      ...toView(shipment),
      events: events.map((event) => ({
        id: event.id,
        status: event.status,
        note: event.note,
        occurredAt: event.occurredAt,
      })),
    };
  }
}

const toView = (shipment: Shipment): VendorShipmentView => {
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
    branch: { id: shipment.branch?.id ?? '', name: shipment.branch?.name ?? '' },
    courier: { name: shipment.courier?.name ?? '' },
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
  };
};
