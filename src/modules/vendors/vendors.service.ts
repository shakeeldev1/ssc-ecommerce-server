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
    await this.vendorsRepository.update(vendor.id, { ...dto });

    // Bank and tax details decide where money goes, so every change leaves a before/after record.
    const previous = vendor as unknown as Record<string, unknown>;
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor.profile_updated',
      entityName: 'Vendor',
      entityId: vendor.id,
      previousValue: Object.fromEntries(
        Object.keys(dto).map((field) => [field, previous[field] ?? null]),
      ),
      newValue: { ...dto },
    });
    return this.getForUser(userId);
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
