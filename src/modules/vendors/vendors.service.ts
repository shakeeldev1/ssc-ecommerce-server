import { randomUUID } from 'crypto';
import { consentRecord } from '@/common/legal/legal-consent';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource, EntityManager, FindOptionsWhere, Not, Repository } from 'typeorm';
import { PaginatedResult } from '@/common/interfaces/paginated-result.interface';
import { nameSearchWhere } from '@/common/utils/name-search.util';
import {
  ListAdminVendorsQueryDto,
  VendorStatusCounts,
} from '@/modules/vendors/dto/list-admin-vendors-query.dto';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { MediaService } from '@/modules/media/media.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { OtpService } from '@/modules/otp/otp.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { UsersService } from '@/modules/users/users.service';
import type {
  VendorBankChange,
  VendorBankDetails,
} from '@/modules/vendors/interfaces/vendor-bank-change.interface';
import { isBankChangePending, resolveBankChange } from '@/modules/vendors/utils/bank-change.util';
import { ApplyVendorDto } from '@/modules/vendors/dto/apply-vendor.dto';
import { UpdateVendorProfileDto } from '@/modules/vendors/dto/update-vendor-profile.dto';
import { VendorApplicationResponseDto } from '@/modules/vendors/dto/vendor-application-response.dto';
import { VendorDocument } from '@/modules/vendors/entities/vendor-document.entity';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import { VendorDocumentType } from '@/modules/vendors/enums/vendor-document-type.enum';
import { FeaturedVendor } from '@/modules/vendors/interfaces/featured-vendor.interface';
import {
  ALLOWED_VENDOR_STATUS_TRANSITIONS,
  VendorStatus,
} from '@/modules/vendors/enums/vendor-status.enum';

const BCRYPT_SALT_ROUNDS = 10;

interface BankChangeRow {
  id: string;
  business_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_name: string;
  bank_change_pending: VendorBankChange;
}

export interface BankChangeView {
  changeId: string;
  vendorId: string;
  businessName: string;
  status: VendorBankChange['status'];
  current: VendorBankDetails;
  proposed: VendorBankDetails;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
}

const toBankChangeView = (row: BankChangeRow): BankChangeView => ({
  changeId: row.bank_change_pending.id,
  vendorId: row.id,
  businessName: row.business_name,
  status: row.bank_change_pending.status,
  current: {
    bankAccountName: row.bank_account_name,
    bankAccountNumber: row.bank_account_number,
    bankName: row.bank_name,
  },
  proposed: {
    bankAccountName: row.bank_change_pending.bankAccountName,
    bankAccountNumber: row.bank_change_pending.bankAccountNumber,
    bankName: row.bank_change_pending.bankName,
  },
  requestedBy: row.bank_change_pending.requestedBy,
  requestedAt: row.bank_change_pending.requestedAt,
  decidedBy: row.bank_change_pending.decidedBy ?? null,
  decidedAt: row.bank_change_pending.decidedAt ?? null,
  rejectionReason: row.bank_change_pending.rejectionReason ?? null,
});

@Injectable()
export class VendorsService {
  constructor(
    @InjectRepository(Vendor)
    private readonly vendorsRepository: Repository<Vendor>,
    @InjectRepository(VendorDocument)
    private readonly documentsRepository: Repository<VendorDocument>,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
    private readonly auditLogService: AuditLogService,
    private readonly mediaService: MediaService,
    private readonly dataSource: DataSource,
  ) {}

  async apply(dto: ApplyVendorDto): Promise<VendorApplicationResponseDto> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.create({
      ...consentRecord(),
      email: dto.email,
      phone: dto.phone,
      passwordHash,
      fullName: dto.fullName,
      role: dto.role ?? UserRole.VENDOR,
      bloodGroup: dto.bloodGroup,
    });

    try {
      await this.vendorsRepository.save(
        this.vendorsRepository.create({
          userId: user.id,
          businessName: dto.businessName,
          businessType: dto.businessType ?? null,
          taxId: dto.taxId ?? null,
          contactPhone: dto.contactPhone,
          bankAccountName: dto.bankAccountName,
          bankAccountNumber: dto.bankAccountNumber,
          bankName: dto.bankName,
        }),
      );

      // If the verification email cannot be sent (for example SMTP is not configured),
      // the application is rolled back below so the applicant can retry with the same email.
      await this.otpService.requestOtp(user.email, OtpPurpose.EMAIL_VERIFICATION);
    } catch (error) {
      await this.vendorsRepository.delete({ userId: user.id });
      await this.usersService.removeById(user.id);
      throw error;
    }

    await this.auditLogService.record({
      actorUserId: user.id,
      action: 'vendor.apply',
      entityName: 'Vendor',
      entityId: user.id,
    });

    return {
      email: user.email,
      message: 'Application submitted. An OTP has been sent to your email to verify it.',
    };
  }

  async getForUser(userId: string): Promise<Vendor> {
    const vendor = await this.vendorsRepository.findOne({
      where: { userId },
      relations: { documents: true },
    });
    if (!vendor) {
      throw new NotFoundException('No vendor application found for this account');
    }
    return vendor;
  }

  async findOrFail(id: string): Promise<Vendor> {
    const vendor = await this.vendorsRepository.findOne({
      where: { id },
      relations: { documents: true },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    return vendor;
  }

  /** A vendor edits their own business details (never their approval status). */
  async updateOwnProfile(userId: string, dto: UpdateVendorProfileDto): Promise<Vendor> {
    const vendor = await this.getForUser(userId);
    const { bankAccountName, bankAccountNumber, bankName, ...details } = dto;
    const bankInput = { bankAccountName, bankAccountNumber, bankName };
    const live = {
      bankAccountName: vendor.bankAccountName,
      bankAccountNumber: vendor.bankAccountNumber,
      bankName: vendor.bankName,
    };
    const bank = resolveBankChange(live, bankInput);

    // Non-bank details apply straight away.
    if (Object.keys(details).length > 0) {
      await this.vendorsRepository.update(vendor.id, { ...details });
      const previous = vendor as unknown as Record<string, unknown>;
      await this.auditLogService.record({
        actorUserId: userId,
        action: 'vendor.profile_updated',
        entityName: 'Vendor',
        entityId: vendor.id,
        previousValue: Object.fromEntries(
          Object.keys(details).map((field) => [field, previous[field] ?? null]),
        ),
        newValue: { ...details },
      });
    }

    // Bank details never apply directly (M3): they wait for an admin, and payouts pause meanwhile.
    if (bank.bankChanged) {
      const change: VendorBankChange = {
        id: randomUUID(),
        status: 'pending',
        ...bank.proposed,
        requestedBy: userId,
        requestedAt: new Date().toISOString(),
      };
      await this.vendorsRepository.update(vendor.id, { bankChangePending: change });
      await this.auditLogService.record({
        actorUserId: userId,
        action: 'vendor.bank_change_requested',
        entityName: 'Vendor',
        entityId: vendor.id,
        previousValue: { ...live, replacedPendingChangeId: vendor.bankChangePending?.id ?? null },
        newValue: { ...bank.proposed, changeId: change.id },
      });
    } else if (bank.withdrawPending && isBankChangePending(vendor.bankChangePending)) {
      // The vendor put the live details back: the waiting change is no longer wanted.
      await this.vendorsRepository.update(vendor.id, { bankChangePending: null });
      await this.auditLogService.record({
        actorUserId: userId,
        action: 'vendor.bank_change_withdrawn',
        entityName: 'Vendor',
        entityId: vendor.id,
        previousValue: { changeId: vendor.bankChangePending?.id ?? null },
        newValue: null,
      });
    }
    return this.getForUser(userId);
  }

  /** Admin: bank detail changes by decision status (pending by default), newest first. */
  async listBankChanges(
    status: VendorBankChange['status'],
    page: number,
    limit: number,
  ): Promise<{ items: BankChangeView[]; total: number; page: number; limit: number }> {
    const rows: BankChangeRow[] = await this.dataSource.query(
      `SELECT id, business_name, bank_account_name, bank_account_number, bank_name, bank_change_pending
         FROM vendors
        WHERE bank_change_pending IS NOT NULL AND bank_change_pending->>'status' = $1
        ORDER BY bank_change_pending->>'requestedAt' DESC, id DESC
        LIMIT $2 OFFSET $3`,
      [status, limit, (page - 1) * limit],
    );
    const [count] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM vendors
        WHERE bank_change_pending IS NOT NULL AND bank_change_pending->>'status' = $1`,
      [status],
    );
    return {
      items: rows.map(toBankChangeView),
      total: count.total,
      page,
      limit,
    };
  }

  /** Admin: applies a pending bank change to the vendor's live details. Locks the vendor row. */
  async approveBankChange(changeId: string, adminUserId: string): Promise<BankChangeView> {
    return this.dataSource.transaction(async (em) => {
      const row = await this.lockChange(em, changeId);
      const change = row.bank_change_pending as VendorBankChange;
      if (change.status !== 'pending') {
        throw new BadRequestException(`This bank change has already been ${change.status}`);
      }
      const decided: VendorBankChange = {
        ...change,
        status: 'approved',
        decidedBy: adminUserId,
        decidedAt: new Date().toISOString(),
      };
      await em.getRepository(Vendor).update(row.id, {
        bankAccountName: change.bankAccountName,
        bankAccountNumber: change.bankAccountNumber,
        bankName: change.bankName,
        bankChangePending: decided,
      });
      await this.auditLogService.record({
        actorUserId: adminUserId,
        action: 'vendor.bank_change_approved',
        entityName: 'Vendor',
        entityId: row.id,
        previousValue: { changeId, bankName: row.bank_name },
        newValue: { changeId, bankName: change.bankName },
      });
      return toBankChangeView({ ...row, bank_change_pending: decided });
    });
  }

  /** Admin: rejects a pending bank change. The live details stay as they were. */
  async rejectBankChange(changeId: string, adminUserId: string, reason: string): Promise<BankChangeView> {
    return this.dataSource.transaction(async (em) => {
      const row = await this.lockChange(em, changeId);
      const change = row.bank_change_pending as VendorBankChange;
      if (change.status !== 'pending') {
        throw new BadRequestException(`This bank change has already been ${change.status}`);
      }
      const decided: VendorBankChange = {
        ...change,
        status: 'rejected',
        decidedBy: adminUserId,
        decidedAt: new Date().toISOString(),
        rejectionReason: reason,
      };
      await em.getRepository(Vendor).update(row.id, { bankChangePending: decided });
      await this.auditLogService.record({
        actorUserId: adminUserId,
        action: 'vendor.bank_change_rejected',
        entityName: 'Vendor',
        entityId: row.id,
        previousValue: { changeId },
        newValue: { changeId, reason },
      });
      return toBankChangeView({ ...row, bank_change_pending: decided });
    });
  }

  private async lockChange(em: EntityManager, changeId: string): Promise<BankChangeRow> {
    const [row]: BankChangeRow[] = await em.query(
      `SELECT id, business_name, bank_account_name, bank_account_number, bank_name, bank_change_pending
         FROM vendors WHERE bank_change_pending->>'id' = $1 FOR UPDATE`,
      [changeId],
    );
    if (!row) {
      throw new NotFoundException('Bank change not found');
    }
    return row;
  }

  /** Upload/replace the vendor's business logo (Cloudinary). */
  async updateLogo(userId: string, fileBuffer: Buffer): Promise<Vendor> {
    const vendor = await this.getForUser(userId);
    const uploaded = await this.mediaService.uploadImage(fileBuffer, 'vendor-logos');
    if (vendor.logoPublicId) {
      await this.mediaService.deleteImage(vendor.logoPublicId);
    }
    await this.vendorsRepository.update(vendor.id, {
      logoUrl: uploaded.url,
      logoPublicId: uploaded.publicId,
    });
    return this.getForUser(userId);
  }

  async list(status?: VendorStatus): Promise<Vendor[]> {
    return this.vendorsRepository.find({
      where: status ? { status } : {},
      order: { createdAt: 'DESC' },
    });
  }

  /** Admin: one page of vendors, optionally filtered by status and matched on business name. */
  async listPaged(query: ListAdminVendorsQueryDto): Promise<PaginatedResult<Vendor>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: FindOptionsWhere<Vendor> = {};
    if (query.status) where.status = query.status;
    if (query.q?.trim())
      where.businessName = nameSearchWhere(query.q.trim(), {
        table: 'vendors',
        column: 'business_name',
      });

    const [items, total] = await this.vendorsRepository.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, total, page, limit };
  }

  /** Admin: vendor counts per status, computed in SQL. */
  async countByStatus(): Promise<VendorStatusCounts> {
    const rows: { status: VendorStatus; count: number }[] = await this.vendorsRepository.query(
      `SELECT status, COUNT(*)::int AS count FROM vendors GROUP BY status`,
    );
    const counts: VendorStatusCounts = {
      pending: 0,
      approved: 0,
      suspended: 0,
      blocked: 0,
      rejected: 0,
      deactivated: 0,
    };
    for (const row of rows) {
      if (row.status in counts) counts[row.status as keyof VendorStatusCounts] += row.count;
    }
    return counts;
  }

  /** Public  only ever the handful of fields safe to show on the storefront. */
  async listFeatured(limit: number): Promise<FeaturedVendor[]> {
    const vendors = await this.vendorsRepository.find({
      where: { status: VendorStatus.APPROVED },
      order: { approvedAt: 'DESC' },
      take: limit,
    });
    return vendors.map((vendor) => ({
      id: vendor.id,
      businessName: vendor.businessName,
      businessType: vendor.businessType,
    }));
  }

  async updateStatus(
    id: string,
    nextStatus: VendorStatus,
    actorUserId: string,
    reason?: string,
  ): Promise<Vendor> {
    const vendor = await this.findOrFail(id);
    const allowed = ALLOWED_VENDOR_STATUS_TRANSITIONS[vendor.status];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestException(`Cannot move a vendor from ${vendor.status} to ${nextStatus}`);
    }

    await this.dataSource.transaction(async (em) => {
      await em.getRepository(Vendor).update(id, {
        status: nextStatus,
        rejectionReason: nextStatus === VendorStatus.REJECTED ? (reason ?? null) : null,
        approvedAt: nextStatus === VendorStatus.APPROVED ? new Date() : vendor.approvedAt,
      });
      await this.syncAccountStatus(em, vendor.userId, nextStatus);
    });

    await this.auditLogService.record({
      actorUserId,
      action: `vendor.${nextStatus}`,
      entityName: 'Vendor',
      entityId: id,
      newValue: reason ? { reason } : null,
    });

    return this.findOrFail(id);
  }

  /** A rejected applicant corrects their details and sends the application back for review. */
  async resubmit(userId: string): Promise<Vendor> {
    const vendor = await this.getForUser(userId);
    if (vendor.status !== VendorStatus.REJECTED) {
      throw new BadRequestException('Only a rejected application can be resubmitted');
    }

    await this.vendorsRepository.update(vendor.id, {
      status: VendorStatus.PENDING,
      rejectionReason: null,
    });
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor.resubmitted',
      entityName: 'Vendor',
      entityId: vendor.id,
      previousValue: { status: vendor.status },
    });

    return this.findOrFail(vendor.id);
  }

  /**
   * Keeps the login account in step with the vendor: suspended, deactivated and blocked vendors
   * cannot sign in, and approval restores an account that was suspended for this reason.
   */
  private async syncAccountStatus(
    em: EntityManager,
    userId: string,
    vendorStatus: VendorStatus,
  ): Promise<void> {
    const users = em.getRepository(User);
    switch (vendorStatus) {
      case VendorStatus.SUSPENDED:
      case VendorStatus.DEACTIVATED:
        await users.update(
          { id: userId, status: UserStatus.ACTIVE },
          { status: UserStatus.SUSPENDED },
        );
        break;
      case VendorStatus.BLOCKED:
        await users.update(
          { id: userId, status: Not(UserStatus.BLOCKED) },
          { status: UserStatus.BLOCKED },
        );
        break;
      case VendorStatus.APPROVED:
        await users.update(
          { id: userId, status: UserStatus.SUSPENDED },
          { status: UserStatus.ACTIVE },
        );
        break;
      default:
        break;
    }
  }

  async addDocument(
    userId: string,
    type: VendorDocumentType,
    fileBuffer: Buffer,
  ): Promise<VendorDocument> {
    const vendor = await this.getForUser(userId);
    const uploaded = await this.mediaService.uploadImage(fileBuffer, 'vendor-documents');

    return this.documentsRepository.save(
      this.documentsRepository.create({
        vendorId: vendor.id,
        type,
        url: uploaded.url,
        publicId: uploaded.publicId,
      }),
    );
  }

  countApproved(): Promise<number> {
    return this.vendorsRepository.count({ where: { status: VendorStatus.APPROVED } });
  }

  /** Used by the catalog module to scope a vendor's product mutations to their own approved account. */
  async getApprovedVendorIdForUser(userId: string): Promise<string> {
    const vendor = await this.vendorsRepository.findOne({ where: { userId } });
    if (!vendor || vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Your vendor account is not approved to manage products yet');
    }
    return vendor.id;
  }
}
