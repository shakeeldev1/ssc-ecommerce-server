import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, LessThan, Repository } from 'typeorm';
import { AdjustmentType } from '@/modules/inventory/enums/adjustment-type.enum';
import { ReservationStatus } from '@/modules/inventory/enums/reservation-status.enum';
import { Inventory } from '@/modules/inventory/entities/inventory.entity';
import { InventoryAdjustment } from '@/modules/inventory/entities/inventory-adjustment.entity';
import { StockReservation } from '@/modules/inventory/entities/stock-reservation.entity';
import { rankAllocationCandidates } from '@/modules/inventory/utils/stock-allocation.util';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';
import { ListLowStockQueryDto } from '@/modules/inventory/dto/list-low-stock-query.dto';
import { escapeLike } from '@/common/utils/escape-like.util';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';

/** Totals across every low-stock row, shown on the inventory cards. */
export interface LowStockStats {
  count: number;
  outOfStock: number;
  deficit: number;
  damaged: number;
}

const DEFAULT_RESERVATION_HOLD_MINUTES = 15;

/**
 * Where stock is held: a vendor branch's id, or null for store-owned stock. Every stock operation
 * takes a place explicitly, so a vendor's stock can never be changed through the store's rows.
 */
export type StockPlace = string | null;

type CounterSet = Partial<
  Record<
    | 'availableQuantity'
    | 'reservedQuantity'
    | 'damagedQuantity'
    | 'totalSoldQuantity'
    | 'totalReturnedQuantity',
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

  async initializeForVariant(productVariantId: string, place: StockPlace): Promise<Inventory> {
    return this.inventoryRepository.save(
      this.inventoryRepository.create({ productVariantId, branchId: place }),
    );
  }

  async getByVariantId(productVariantId: string, place: StockPlace): Promise<Inventory> {
    return this.dataSource.transaction((em) => this.loadInventory(em, productVariantId, place));
  }

  /** The stock row for this variant at this place, created with zero stock if the place has none yet. */
  async getOrCreateByVariantId(productVariantId: string, place: StockPlace): Promise<Inventory> {
    return this.dataSource.transaction(async (em) => {
      // Insert-or-ignore: a racing creation is harmless, and the row is loaded either way.
      await em
        .createQueryBuilder()
        .insert()
        .into(Inventory)
        .values({ productVariantId, branchId: place })
        .orIgnore()
        .execute();
      return this.loadInventory(em, productVariantId, place);
    });
  }

  /** Stock rows that count as sellable or worth alerting on: store rows and rows of active branches. */
  /**
   * Stock rows at or below their threshold, paged in SQL. A row with no branch is store-owned
   * stock and always counts; a row with a branch counts only while that branch is active (the same
   * rule as isPlaceActive).
   */
  async listLowStock(
    query: ListLowStockQueryDto,
  ): Promise<PaginatedResult<Inventory> & { stats: LowStockStats }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const term = query.q?.trim();

    const rows = this.inventoryRepository
      .createQueryBuilder('inv')
      .leftJoinAndSelect('inv.productVariant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .leftJoinAndSelect('inv.branch', 'branch')
      .where('(inv.branchId IS NULL OR branch.status = :activeStatus)', {
        activeStatus: VendorBranchStatus.ACTIVE,
      })
      .andWhere('inv.availableQuantity <= inv.lowStockThreshold');
    if (term) {
      rows.andWhere('(product.name ILIKE :pattern OR variant.sku ILIKE :pattern)', {
        pattern: `%${escapeLike(term)}%`,
      });
    }
    const [items, total] = await rows
      .orderBy('inv.availableQuantity', 'ASC')
      .addOrderBy('inv.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    // Card totals cover the whole low-stock set (not the search or the page), computed in SQL.
    const summary = await this.inventoryRepository
      .createQueryBuilder('inv')
      .leftJoin('inv.branch', 'branch')
      .where('(inv.branchId IS NULL OR branch.status = :activeStatus)', {
        activeStatus: VendorBranchStatus.ACTIVE,
      })
      .andWhere('inv.availableQuantity <= inv.lowStockThreshold')
      .select('COUNT(*)', 'count')
      .addSelect('COUNT(*) FILTER (WHERE inv.available_quantity <= 0)', 'outOfStock')
      .addSelect(
        'COALESCE(SUM(GREATEST(inv.low_stock_threshold - inv.available_quantity, 0)), 0)',
        'deficit',
      )
      .addSelect('COALESCE(SUM(inv.damaged_quantity), 0)', 'damaged')
      .getRawOne<{ count: string; outOfStock: string; deficit: string; damaged: string }>();

    return {
      items,
      total,
      page,
      limit,
      stats: {
        count: Number(summary?.count ?? 0),
        outOfStock: Number(summary?.outOfStock ?? 0),
        deficit: Number(summary?.deficit ?? 0),
        damaged: Number(summary?.damaged ?? 0),
      },
    };
  }

  async listAdjustments(
    productVariantId: string,
    place: StockPlace,
  ): Promise<InventoryAdjustment[]> {
    const inventory = await this.getByVariantId(productVariantId, place);
    return this.adjustmentsRepository.find({
      where: { inventoryId: inventory.id },
      order: { createdAt: 'DESC' },
    });
  }

  async restock(
    productVariantId: string,
    place: StockPlace,
    quantity: number,
    actorUserId: string,
    reason?: string,
    manager?: EntityManager,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId, place);
      await this.updateCounters(
        em,
        productVariantId,
        place,
        { availableQuantity: 'available_quantity + :qty' },
        { qty: quantity },
      );
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.RESTOCK,
        quantity,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId, place);
    });
  }

  async markDamaged(
    productVariantId: string,
    place: StockPlace,
    quantity: number,
    actorUserId: string,
    reason?: string,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(undefined, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId, place);
      await this.updateCounters(
        em,
        productVariantId,
        place,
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
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.DAMAGE,
        -quantity,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId, place);
    });
  }

  /** Records a returned item; `restock: true` puts it back in available stock, otherwise it's written off (mark it damaged separately if needed). */
  async recordReturn(
    productVariantId: string,
    place: StockPlace,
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
      const inventory = await this.loadInventory(em, productVariantId, place);
      const counters: CounterSet = { totalReturnedQuantity: 'total_returned_quantity + :qty' };
      if (restock) counters.availableQuantity = 'available_quantity + :qty';
      await this.updateCounters(em, productVariantId, place, counters, { qty: quantity });
      await this.recordAdjustment(
        em,
        inventory.id,
        AdjustmentType.RETURN,
        restock ? quantity : 0,
        actorUserId,
        reason,
      );
      return this.loadInventory(em, productVariantId, place);
    });
  }

  /** Arbitrary correction to available stock (e.g. after a physical stock-take). */
  async manualAdjustment(
    productVariantId: string,
    place: StockPlace,
    quantityChange: number,
    actorUserId: string,
    reason: string,
  ): Promise<Inventory> {
    if (quantityChange === 0) {
      throw new BadRequestException('Quantity change must not be zero');
    }

    return this.inTransaction(undefined, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId, place);
      await this.updateCounters(
        em,
        productVariantId,
        place,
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
      return this.loadInventory(em, productVariantId, place);
    });
  }

  /**
   * Undoes a sale that must be voided entirely  e.g. a checkout that failed
   * partway through, or an order cancelled before it ever shipped. Unlike
   * `recordReturn`, nothing was actually received back from a customer, so
   * `totalSoldQuantity` itself is reversed instead of counting it as sold
   * and then separately returned.
   */
  async voidSale(
    productVariantId: string,
    place: StockPlace,
    quantity: number,
    actorUserId: string,
    reason?: string,
    manager?: EntityManager,
  ): Promise<Inventory> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId, place);
      await this.updateCounters(
        em,
        productVariantId,
        place,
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
      return this.loadInventory(em, productVariantId, place);
    });
  }

  /** Moves available stock from one branch to another. Reserved and sold stock do not move. */
  async transferStock(
    productVariantId: string,
    fromBranchId: string,
    toBranchId: string,
    quantity: number,
    actorUserId: string,
    reason?: string,
  ): Promise<void> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }
    if (fromBranchId === toBranchId) {
      throw new BadRequestException('Choose two different branches');
    }

    await this.dataSource.transaction(async (em) => {
      const source = await this.loadInventory(em, productVariantId, fromBranchId);
      await this.updateCounters(
        em,
        productVariantId,
        fromBranchId,
        { availableQuantity: 'available_quantity - :qty' },
        { qty: quantity },
        {
          sql: 'available_quantity >= :qty',
          message: 'Not enough available stock at the source branch',
        },
      );

      // Insert-or-ignore: a destination with no row yet gets one, and a racing insert is harmless.
      await em
        .createQueryBuilder()
        .insert()
        .into(Inventory)
        .values({ productVariantId, branchId: toBranchId })
        .orIgnore()
        .execute();
      const destination = await this.loadInventory(em, productVariantId, toBranchId);
      await this.updateCounters(
        em,
        productVariantId,
        toBranchId,
        { availableQuantity: 'available_quantity + :qty' },
        { qty: quantity },
      );

      await this.recordAdjustment(
        em,
        source.id,
        AdjustmentType.TRANSFER_OUT,
        -quantity,
        actorUserId,
        reason,
      );
      await this.recordAdjustment(
        em,
        destination.id,
        AdjustmentType.TRANSFER_IN,
        quantity,
        actorUserId,
        reason,
      );
    });
  }

  /** Holds stock for a limited time (e.g. an item added to a cart)  see StockReservation. */
  async reserve(
    productVariantId: string,
    place: StockPlace,
    quantity: number,
    holdMinutes: number = DEFAULT_RESERVATION_HOLD_MINUTES,
    manager?: EntityManager,
  ): Promise<StockReservation> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      const inventory = await this.loadInventory(em, productVariantId, place);
      await this.updateCounters(
        em,
        productVariantId,
        place,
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
          branchId: place,
          quantity,
          status: ReservationStatus.ACTIVE,
          expiresAt: new Date(Date.now() + holdMinutes * 60_000),
        }),
      );
    });
  }

  /**
   * Holds stock for one order line, choosing the place to take it from: the main branch first, then
   * the branch with the most stock. A place that runs short during the attempt is skipped, so two
   * checkouts racing for the last units cannot both succeed.
   */
  async reserveForLine(
    productVariantId: string,
    quantity: number,
    manager: EntityManager,
    holdMinutes: number = DEFAULT_RESERVATION_HOLD_MINUTES,
  ): Promise<StockReservation> {
    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    return this.inTransaction(manager, async (em) => {
      await this.expireStaleReservations(em, productVariantId);
      const rows = await em.getRepository(Inventory).find({
        where: { productVariantId },
        relations: { branch: true },
      });
      const ranked = rankAllocationCandidates(
        rows
          .filter((row) => isPlaceActive(row.branch))
          .map((row) => ({
            branchId: row.branchId,
            isPrimary: row.branch?.isPrimary ?? false,
            availableQuantity: row.availableQuantity,
          })),
        quantity,
      );

      for (const candidate of ranked) {
        try {
          return await this.reserve(
            productVariantId,
            candidate.branchId,
            quantity,
            holdMinutes,
            em,
          );
        } catch (error) {
          // Another checkout took this place's stock first. Try the next place.
          if (!(error instanceof BadRequestException)) throw error;
        }
      }
      throw new BadRequestException('Not enough available stock to reserve');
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
        where: {
          productVariantId: reservation.productVariantId,
          branchId: reservation.branchId ?? IsNull(),
        },
      });
      await this.updateCounters(
        em,
        reservation.productVariantId,
        reservation.branchId,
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

  /** Loads one stock row after sweeping this variant's expired holds back to stock. */
  private async loadInventory(
    em: EntityManager,
    productVariantId: string,
    place: StockPlace,
  ): Promise<Inventory> {
    await this.expireStaleReservations(em, productVariantId);
    const inventory = await em.getRepository(Inventory).findOne({
      where: { productVariantId, branchId: place ?? IsNull() },
    });
    if (!inventory) {
      throw new NotFoundException('No stock record for this variant at this location');
    }
    return inventory;
  }

  /**
   * Applies counter changes as one UPDATE to the row for this variant at this place. `assignments`
   * are SQL expressions over the current row, using named parameters from `params`. If `guard` is
   * given and fails, nothing changes.
   */
  private async updateCounters(
    em: EntityManager,
    productVariantId: string,
    place: StockPlace,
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
      .andWhere(place === null ? 'branch_id IS NULL' : 'branch_id = :place', { place })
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
      where: {
        productVariantId: reservation.productVariantId,
        branchId: reservation.branchId ?? IsNull(),
      },
    });
    await this.updateCounters(
      em,
      reservation.productVariantId,
      reservation.branchId,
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

  /** Sweeps this variant's expired-but-active holds back to available stock, at every place. */
  private async expireStaleReservations(
    em: EntityManager,
    productVariantId: string,
  ): Promise<void> {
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

/** Store-owned stock (no branch) is always active. A branch's stock counts only while the branch is active. */
export const isPlaceActive = (branch: { status: VendorBranchStatus } | null | undefined): boolean =>
  !branch || branch.status === VendorBranchStatus.ACTIVE;
