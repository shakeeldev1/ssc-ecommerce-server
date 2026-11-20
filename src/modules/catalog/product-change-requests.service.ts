import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { isStoreManager } from '@/modules/auth/access/permissions';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';
import { CreateProductChangeRequestDto } from '@/modules/catalog/dto/product-change-request.dto';
import { ProductChangeRequest } from '@/modules/catalog/entities/product-change-request.entity';
import { Product } from '@/modules/catalog/entities/product.entity';
import { ProductChangeRequestStatus } from '@/modules/catalog/enums/product-change-request-status.enum';
import {
  diffProductChanges,
  requestedFields,
  toColumnValues,
} from '@/modules/catalog/utils/product-change-request.util';
import { VendorsService } from '@/modules/vendors/vendors.service';

const INCOMING_LIMIT = 100;
const PRODUCT_HISTORY_LIMIT = 50;

/**
 * Admin requests for changes to vendor products. The admin proposes, the owning vendor accepts or
 * rejects. An accepted request is applied as-is: the admin is the reviewer, so it is not sent back
 * for approval the way a vendor's own edit is.
 */
@Injectable()
export class ProductChangeRequestsService {
  constructor(
    @InjectRepository(ProductChangeRequest)
    private readonly requestsRepository: Repository<ProductChangeRequest>,
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    private readonly vendorsService: VendorsService,
    private readonly auditLogService: AuditLogService,
    private readonly dataSource: DataSource,
  ) {}

  /** Admin: ask the vendor to change a vendor product. */
  async create(
    productId: string,
    dto: CreateProductChangeRequestDto,
    actor: AuthenticatedUser,
  ): Promise<ProductChangeRequest> {
    if (!isStoreManager(actor)) {
      throw new ForbiddenException('Only the store team can request changes to vendor products');
    }
    const product = await this.findProductOrFail(productId);
    if (product.vendorId === null) {
      throw new BadRequestException(
        'This is a platform product, so it is edited directly. Change requests are only for vendor products.',
      );
    }

    const changes = dto.changes;
    if (requestedFields(changes).length === 0) {
      throw new BadRequestException('Choose at least one field to change.');
    }
    if (changes.name !== undefined && (changes.name === null || changes.name.trim().length < 2)) {
      throw new BadRequestException('Product name must be at least 2 characters.');
    }
    if (diffProductChanges(product, changes).length === 0) {
      throw new BadRequestException(
        'These values already match the product, so there is nothing to request.',
      );
    }

    const pending = await this.requestsRepository.findOne({
      where: { productId, status: ProductChangeRequestStatus.PENDING },
    });
    if (pending) {
      throw new ConflictException(
        'A change request for this product is already waiting for the vendor. Withdraw it before sending a new one.',
      );
    }

    let saved: ProductChangeRequest;
    try {
      saved = await this.requestsRepository.save(
        this.requestsRepository.create({
          productId,
          requestedByUserId: actor.id,
          status: ProductChangeRequestStatus.PENDING,
          proposedChanges: changes,
          adminMessage: dto.message?.trim() || null,
          vendorResponse: null,
          resolvedByUserId: null,
          resolvedAt: null,
        }),
      );
    } catch (error) {
      // A concurrent request slipped in between the check and the insert; the unique index caught it.
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'A change request for this product is already waiting for the vendor. Withdraw it before sending a new one.',
        );
      }
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.change_requested',
      entityName: 'ProductChangeRequest',
      entityId: saved.id,
      newValue: { productId, fields: requestedFields(changes) },
    });
    return saved;
  }

  /** Admin or the owning vendor: the request history for one product, newest first. */
  async listForProduct(
    productId: string,
    actor: AuthenticatedUser,
  ): Promise<ProductChangeRequest[]> {
    const product = await this.findProductOrFail(productId);
    await this.assertCanView(product, actor);
    return this.requestsRepository.find({
      where: { productId },
      order: { createdAt: 'DESC' },
      take: PRODUCT_HISTORY_LIMIT,
    });
  }

  /** Vendor: requests waiting on this vendor's products, optionally filtered by status. */
  async listIncoming(
    actor: AuthenticatedUser,
    status?: ProductChangeRequestStatus,
  ): Promise<ProductChangeRequest[]> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(actor.id);
    return this.requestsRepository.find({
      where: { product: { vendorId }, ...(status ? { status } : {}) },
      relations: { product: true },
      order: { createdAt: 'DESC' },
      take: INCOMING_LIMIT,
    });
  }

  /** Vendor: accept the request. The proposed values are written to the product in the same step. */
  async accept(id: string, actor: AuthenticatedUser): Promise<ProductChangeRequest> {
    const request = await this.findRequestOrFail(id);
    await this.assertVendorOwns(request.product, actor);

    await this.dataSource.transaction(async (manager) => {
      await this.markAnswered(manager, request, ProductChangeRequestStatus.ACCEPTED, actor, null);
      await manager
        .getRepository(Product)
        .update(request.productId, toColumnValues(request.proposedChanges));
    });

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.change_request_accepted',
      entityName: 'ProductChangeRequest',
      entityId: id,
      newValue: { productId: request.productId, fields: requestedFields(request.proposedChanges) },
    });
    return this.findRequestOrFail(id);
  }

  /** Vendor: reject the request with a reason. The product is not changed. */
  async reject(
    id: string,
    reason: string,
    actor: AuthenticatedUser,
  ): Promise<ProductChangeRequest> {
    const request = await this.findRequestOrFail(id);
    await this.assertVendorOwns(request.product, actor);

    await this.dataSource.transaction((manager) =>
      this.markAnswered(
        manager,
        request,
        ProductChangeRequestStatus.REJECTED,
        actor,
        reason.trim(),
      ),
    );

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.change_request_rejected',
      entityName: 'ProductChangeRequest',
      entityId: id,
      newValue: { productId: request.productId, reason: reason.trim() },
    });
    return this.findRequestOrFail(id);
  }

  /** Admin: cancel a request the vendor has not answered yet. */
  async withdraw(id: string, actor: AuthenticatedUser): Promise<ProductChangeRequest> {
    if (!isStoreManager(actor)) {
      throw new ForbiddenException('Only the store team can withdraw a change request');
    }
    const request = await this.findRequestOrFail(id);

    await this.dataSource.transaction((manager) =>
      this.markAnswered(manager, request, ProductChangeRequestStatus.WITHDRAWN, actor, null),
    );

    await this.auditLogService.record({
      actorUserId: actor.id,
      action: 'product.change_request_withdrawn',
      entityName: 'ProductChangeRequest',
      entityId: id,
      newValue: { productId: request.productId },
    });
    return this.findRequestOrFail(id);
  }

  /**
   * Moves a pending request to its final status. The update only matches a still-pending row, so
   * two answers to the same request cannot both succeed.
   */
  private async markAnswered(
    manager: EntityManager,
    request: ProductChangeRequest,
    status: ProductChangeRequestStatus,
    actor: AuthenticatedUser,
    vendorResponse: string | null,
  ): Promise<void> {
    const result = await manager.getRepository(ProductChangeRequest).update(
      { id: request.id, status: ProductChangeRequestStatus.PENDING },
      {
        status,
        vendorResponse,
        resolvedByUserId: actor.id,
        resolvedAt: new Date(),
      },
    );
    if (!result.affected) {
      throw new ConflictException('This change request has already been answered.');
    }
  }

  private async findProductOrFail(productId: string): Promise<Product> {
    const product = await this.productsRepository.findOne({ where: { id: productId } });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async findRequestOrFail(
    id: string,
  ): Promise<ProductChangeRequest & { product: Product }> {
    const request = await this.requestsRepository.findOne({
      where: { id },
      relations: { product: true },
    });
    if (!request) throw new NotFoundException('Change request not found');
    return request;
  }

  private async assertVendorOwns(product: Product, actor: AuthenticatedUser): Promise<void> {
    const ownVendorId = await this.vendorsService.getApprovedVendorIdForUser(actor.id);
    if (product.vendorId !== ownVendorId) {
      throw new ForbiddenException('This change request is for a product you do not own');
    }
  }

  private async assertCanView(product: Product, actor: AuthenticatedUser): Promise<void> {
    if (isStoreManager(actor)) return;
    await this.assertVendorOwns(product, actor);
  }
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
