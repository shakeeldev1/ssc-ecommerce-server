import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, LessThan, Repository } from 'typeorm';
import { AdjustmentType } from '@/modules/inventory/enums/adjustment-type.enum';
import { ReservationStatus } from '@/modules/inventory/enums/reservation-status.enum';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { StockReservation } from '@/modules/inventory/entities/stock-reservation.entity';

const DEFAULT_RESERVATION_HOLD_MINUTES = 15;

type CounterSet = Partial<
  Record<
    'availableQuantity' | 'reservedQuantity' | 'damagedQuantity' | 'totalSoldQuantity' | 'totalReturnedQuantity',
    string
  >
>;

interface StockGuard {
  /** SQL predicate over the inventory row; the change applies only while it holds. */
  sql: string;
  message: string;
}

/**
 * Stock counters are only ever changed by single relative UPDATE statements (never by
 * reading a value, computing it in JavaScript and writing it back), so concurrent
 * checkouts, cancellations and stock-takes cannot overwrite each other. Mutators that
 * touch several rows run inside one transaction, which rolls back together on failure.
 */
@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepository: Repository<Inventory>,
    @InjectRepository(InventoryAdjustment)
    private readonly adjustmentsRepository: Repository<InventoryAdjustment>,
    @InjectRepository(StockReservation)
    private readonly reservationsRepository: Repository<StockReservation>,
    private readonly dataSource: DataSource,
  ) {}

  async initializeForVariant(productVariantId: string): Promise<Inventory> {
    return this.inventoryRepository.save(this.inventoryRepository.create({ productVariantId }));
  }

  async getByVariantId(productVariantId: string): Promise<Inventory> {
    return this.dataSource.transaction((em) => this.loadInventory(em, productVariantId));
  }

  async listLowStock(): Promise<Inventory[]> {
    // Load variant + product so the admin report can show names/SKUs, not just ids.
    const inventories = await this.inventoryRepository.find({
      relations: { productVariant: { product: true } },
    });
    return inventories.filter((inv) => inv.availableQuantity <= inv.lowStockThreshold);
  }

  async listAdjustments(productVariantId: string): Promise<InventoryAdjustment[]> {
    const inventory = await this.getByVariantId(productVariantId);
    return this.adjustmentsRepository.find({
      where: { inventoryId: inventory.id },
      order: { createdAt: 'DESC' },
    });
  }

  async restock(
    productVariantId: string,
    quantity: number,
    actorUserId: string,
    reason?: string,
    manager?: EntityManager,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      await this.updateCounters(em, productVariantId, {
        availableQuantity: 'available_quantity + :qty',
      }, { qty: quantity });
      await this.recordAdjustment(em, inventory.id, AdjustmentType.RESTOCK, quantity, actorUserId, reason);
      return this.loadInventory(em, productVariantId);
    });
  }

  async markDamaged(
    productVariantId: string,
    quantity: number,
    actorUserId: string,
    reason?: string,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(undefined, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      await this.updateCounters(
        em,
        productVariantId,
        {
          availableQuantity: 'available_quantity - :qty',
          damagedQuantity: 'damaged_quantity + :qty',
        },
        { qty: quantity },
        {
          sql: 'available_quantity >= :qty',
          message: 'Not enough available stock to mark as damaged',
        },
      );
      await this.recordAdjustment(em, inventory.id, AdjustmentType.DAMAGE, -quantity, actorUserId, reason);
      return this.loadInventory(em, productVariantId);
    });
  }

  /** Records a returned item; `restock: true` puts it back in available stock, otherwise it's written off (mark it damaged separately if needed). */
  async recordReturn(
    productVariantId: string,
    quantity: number,
    restock: boolean,
    actorUserId: string,
    reason?: string,
    manager?: EntityManager,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      const counters: CounterSet = { totalReturnedQuantity: 'total_returned_quantity + :qty' };
      if (restock) counters.availableQuantity = 'available_quantity + :qty';
      await this.updateCounters(em, productVariantId, counters, { qty: quantity });
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.RETURN,
        restock ? quantity : 0,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId);
    });
  }

  /** Arbitrary correction to available stock (e.g. after a physical stock-take). */
  async manualAdjustment(
    productVariantId: string,
    quantityChange: number,
    actorUserId: string,
    reason: string,
  ): Promise<Inventory> {
    if (quantityChange === 0) {
      throw new BadRequestException('Quantity change must not be zero');
    }

    return this.inTransaction(undefined, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      await this.updateCounters(
        em,
        productVariantId,
        { availableQuantity: 'available_quantity + :change' },
        { change: quantityChange },
        {
          sql: 'available_quantity + :change >= 0',
          message: 'Adjustment would result in negative available stock',
        },
      );
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.MANUAL_CORRECTION,
        quantityChange,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId);
    });
  }

  /**
   * Undoes a sale that must be voided entirely — e.g. a checkout that failed
   * partway through, or an order cancelled before it ever shipped. Unlike
   * `recordReturn`, nothing was actually received back from a customer, so
   * `totalSoldQuantity` itself is reversed instead of counting it as sold
   * and then separately returned.
   */
  async voidSale(
    productVariantId: string,
    quantity: number,
    actorUserId: string,
    reason?: string,
    manager?: EntityManager,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      await this.updateCounters(
        em,
        productVariantId,
        {
          availableQuantity: 'available_quantity + :qty',
          totalSoldQuantity: 'GREATEST(total_sold_quantity - :qty, 0)',
        },
        { qty: quantity },
      );
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.MANUAL_CORRECTION,
        quantity,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId);
    });
  }

  /** Holds stock for a limited time (e.g. an item added to a cart) — see StockReservation. */
  async reserve(
    productVariantId: string,
    quantity: number,
    holdMinutes: number = DEFAULT_RESERVATION_HOLD_MINUTES,
    manager?: EntityManager,
  ): Promise<StockReservation> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId);
      await this.updateCounters(
        em,
        productVariantId,
        {
          availableQuantity: 'available_quantity - :qty',
          reservedQuantity: 'reserved_quantity + :qty',
        },
        { qty: quantity },
        {
          sql: 'available_quantity >= :qty',
          message: 'Not enough available stock to reserve',
        },
      );
      await this.recordAdjustment(em, inventory.id, AdjustmentType.RESERVE, -quantity, null);

      return em.getRepository(StockReservation).save(
        em.getRepository(StockReservation).create({
          productVariantId,
          quantity,
          status: ReservationStatus.ACTIVE,
          expiresAt: new Date(Date.now() + holdMinutes * 60_000),
        }),
      );
    });
  }

  async releaseReservation(reservationId: string, manager?: EntityManager): Promise<void> {
    await this.inTransaction(manager, (em) =>
      this.closeReservation(em, reservationId, ReservationStatus.RELEASED),
    );
  }

  /** Converts a reservation into a completed sale (called at checkout time). */
  async consumeReservation(reservationId: string, manager?: EntityManager): Promise<void> {
    await this.inTransaction(manager, async (em) => {
      const reservation = await em.getRepository(StockReservation).findOne({
        where: { id: reservationId },
      });
      if (!reservation || reservation.status !== ReservationStatus.ACTIVE) {
        throw new BadRequestException('Reservation is not active');
      }
      // Claiming first makes a second consume of the same reservation fail instead of double-selling.
      if (!(await this.claimReservation(em, reservationId, ReservationStatus.CONSUMED))) {
        throw new BadRequestException('Reservation is not active');
      }

      const inventory = await em.getRepository(Inventory).findOneOrFail({
        where: { productVariantId: reservation.productVariantId },
      });
      await this.updateCounters(
        em,
        reservation.productVariantId,
        {
          reservedQuantity: 'reserved_quantity - :qty',
          totalSoldQuantity: 'total_sold_quantity + :qty',
        },
        { qty: reservation.quantity },
      );
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.SALE,
        -reservation.quantity,
        null,
      );
    });
  }

  /** Runs `work` in the caller's transaction when given one, otherwise in a new transaction. */
  private inTransaction<T>(
    manager: EntityManager | undefined,
    work: (em: EntityManager) => Promise<T>,
  ): Promise<T> {
    return manager ? work(manager) : this.dataSource.transaction(work);
  }

  /** Loads the inventory row after sweeping this variant's expired holds back to stock. */
  private async loadInventory(em: EntityManager, productVariantId: string): Promise<Inventory> {
    await this.expireStaleReservations(em, productVariantId);
    const inventory = await em.getRepository(Inventory).findOne({ where: { productVariantId } });
    if (!inventory) {
      throw new NotFoundException('No inventory record for this variant');
    }
    return inventory;
  }

  /**
   * Applies counter changes as one UPDATE. `assignments` are SQL expressions over the current
   * row, using named parameters from `params`. If `guard` is given and fails, nothing changes.
   */
  private async updateCounters(
    em: EntityManager,
    productVariantId: string,
    assignments: CounterSet,
    params: Record<string, number>,
    guard?: StockGuard,
  ): Promise<void> {
    const values = Object.fromEntries(
      Object.entries(assignments).map(([property, expression]) => [property, () => expression]),
    );
    let builder = em
      .createQueryBuilder()
      .update(Inventory)
      .set(values)
      .where('product_variant_id = :productVariantId', { productVariantId })
      .setParameters(params);
    if (guard) {
      builder = builder.andWhere(guard.sql);
    }

    const result = await builder.execute();
    if (!result.affected) {
      throw new BadRequestException(guard?.message ?? 'Inventory record was not updated');
    }
  }

  /**
   * Atomically moves an ACTIVE reservation to a terminal status. Returns false if another
   * request already did, so the caller must not touch stock.
   */
  private async claimReservation(
    em: EntityManager,
    reservationId: string,
    status: ReservationStatus,
  ): Promise<boolean> {
    const completedAt = new Date();
    const result = await em
      .createQueryBuilder()
      .update(StockReservation)
      .set(
        status === ReservationStatus.CONSUMED
          ? { status, consumedAt: completedAt }
          : { status, releasedAt: completedAt },
      )
      .where('id = :id', { id: reservationId })
      .andWhere('status = :active', { active: ReservationStatus.ACTIVE })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  /** Releases or expires one hold: claims it, then returns its quantity to available stock. */
  private async closeReservation(
    em: EntityManager,
    reservationId: string,
    status: ReservationStatus.RELEASED | ReservationStatus.EXPIRED,
  ): Promise<void> {
    const reservation = await em.getRepository(StockReservation).findOne({
      where: { id: reservationId },
    });
    if (!reservation || reservation.status !== ReservationStatus.ACTIVE) {
      return;
    }
    if (!(await this.claimReservation(em, reservationId, status))) {
      return;
    }

    const inventory = await em.getRepository(Inventory).findOneOrFail({
      where: { productVariantId: reservation.productVariantId },
    });
    await this.updateCounters(
      em,
      reservation.productVariantId,
      {
        availableQuantity: 'available_quantity + :qty',
        reservedQuantity: 'reserved_quantity - :qty',
      },
      { qty: reservation.quantity },
    );
    await this.recordAdjustment(
      em,
      inventory.id,
      AdjustmentType.RELEASE_RESERVATION,
      reservation.quantity,
      null,
    );
  }

  /** Sweeps this variant's expired-but-active holds back to available stock. */
  private async expireStaleReservations(em: EntityManager, productVariantId: string): Promise<void> {
    const expired = await em.getRepository(StockReservation).find({
      where: {
        productVariantId,
        status: ReservationStatus.ACTIVE,
        expiresAt: LessThan(new Date()),
      },
    });

    for (const reservation of expired) {
      await this.closeReservation(em, reservation.id, ReservationStatus.EXPIRED);
    }
  }

  private async recordAdjustment(
    em: EntityManager,
    inventoryId: string,
    type: AdjustmentType,
    quantityChange: number,
    actorUserId: string | null,
    reason?: string,
  ): Promise<void> {
    const adjustments = em.getRepository(InventoryAdjustment);
    await adjustments.save(
      adjustments.create({
        inventoryId,
        type,
        quantityChange,
        actorUserId,
        reason: reason ?? null,
      }),
    );
  }
}
