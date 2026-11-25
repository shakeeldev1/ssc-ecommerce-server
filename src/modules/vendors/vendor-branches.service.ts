import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import {
  CreateVendorBranchDto,
  UpdateVendorBranchDto,
} from '@/modules/vendors/dto/vendor-branch.dto';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { Vendor } from '@/modules/vendors/entities/vendor.entity';
import {
  MAIN_BRANCH_NAME,
  VendorBranchStatus,
} from '@/modules/vendors/enums/vendor-branch-status.enum';
import {
  deactivationBlockReason,
  normaliseBranchName,
} from '@/modules/vendors/utils/branch-rules.util';
import { VendorsService } from '@/modules/vendors/vendors.service';

/** Branch fields a vendor may edit. Each one is a column on vendor_branches. */
const EDITABLE_FIELDS = [
  'name',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  'phone',
  'email',
  'operatingHours',
] as const;

type EditableField = (typeof EDITABLE_FIELDS)[number];

/**
 * Every query is scoped to the calling vendor's own id, taken from the session. A branch id from
 * another vendor is reported as not found, so existence is not revealed.
 */
@Injectable()
export class VendorBranchesService {
  constructor(
    @InjectRepository(VendorBranch)
    private readonly branchesRepository: Repository<VendorBranch>,
    @InjectRepository(Vendor)
    private readonly vendorsRepository: Repository<Vendor>,
    private readonly vendorsService: VendorsService,
    private readonly auditLogService: AuditLogService,
    private readonly dataSource: DataSource,
  ) {}

  async listMine(userId: string): Promise<VendorBranch[]> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    await this.ensureMainBranch(vendorId);
    return this.branchesRepository.find({
      where: { vendorId },
      order: { isPrimary: 'DESC', name: 'ASC' },
    });
  }

  async createForUser(userId: string, dto: CreateVendorBranchDto): Promise<VendorBranch> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    await this.ensureMainBranch(vendorId);

    const values = this.editableValues(dto);
    values.name = normaliseBranchName(values.name ?? '');
    await this.assertNameFree(vendorId, values.name);

    const branch = await this.branchesRepository.save(
      this.branchesRepository.create({
        ...values,
        vendorId,
        country: values.country ?? 'Pakistan',
        isPrimary: false,
        status: VendorBranchStatus.ACTIVE,
      } as VendorBranch),
    );

    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor_branch.created',
      entityName: 'VendorBranch',
      entityId: branch.id,
      newValue: this.snapshot(branch),
    });
    return branch;
  }

  async updateForUser(
    userId: string,
    branchId: string,
    dto: UpdateVendorBranchDto,
  ): Promise<VendorBranch> {
    const branch = await this.ownedBranch(userId, branchId);
    const before = this.snapshot(branch);

    const values = this.editableValues(dto);
    if (values.name !== undefined) {
      values.name = normaliseBranchName(values.name);
      if (values.name !== branch.name) {
        await this.assertNameFree(branch.vendorId, values.name, branch.id);
      }
    }
    Object.assign(branch, values);

    const saved = await this.branchesRepository.save(branch);
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor_branch.updated',
      entityName: 'VendorBranch',
      entityId: saved.id,
      previousValue: before,
      newValue: this.snapshot(saved),
    });
    return saved;
  }

  async setStatusForUser(
    userId: string,
    branchId: string,
    status: VendorBranchStatus,
  ): Promise<VendorBranch> {
    const branch = await this.ownedBranch(userId, branchId);
    if (branch.status === status) {
      return branch;
    }

    if (status === VendorBranchStatus.INACTIVE) {
      const activeBranchCount = await this.branchesRepository.count({
        where: { vendorId: branch.vendorId, status: VendorBranchStatus.ACTIVE },
      });
      const reason = deactivationBlockReason(branch, activeBranchCount);
      if (reason) {
        throw new BadRequestException(reason);
      }
    }

    const previousStatus = branch.status;
    branch.status = status;
    const saved = await this.branchesRepository.save(branch);
    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor_branch.status_changed',
      entityName: 'VendorBranch',
      entityId: saved.id,
      previousValue: { status: previousStatus },
      newValue: { status },
    });
    return saved;
  }

  /** Makes a branch the vendor's main branch. The previous main branch is demoted in the same step. */
  async setMainForUser(userId: string, branchId: string): Promise<VendorBranch> {
    const branch = await this.ownedBranch(userId, branchId);
    if (branch.isPrimary) {
      return branch;
    }
    if (branch.status !== VendorBranchStatus.ACTIVE) {
      throw new BadRequestException('Activate the branch before making it the main branch');
    }

    const previousMain = await this.branchesRepository.findOne({
      where: { vendorId: branch.vendorId, isPrimary: true },
    });
    await this.dataSource.transaction(async (em) => {
      const repository = em.getRepository(VendorBranch);
      // Demote first: the partial unique index allows only one main branch at a time.
      await repository.update({ vendorId: branch.vendorId, isPrimary: true }, { isPrimary: false });
      await repository.update({ id: branch.id }, { isPrimary: true });
    });

    await this.auditLogService.record({
      actorUserId: userId,
      action: 'vendor_branch.main_changed',
      entityName: 'VendorBranch',
      entityId: branch.id,
      previousValue: { previousMainBranchId: previousMain?.id ?? null },
      newValue: { mainBranchId: branch.id },
    });
    return this.ownedBranch(userId, branchId);
  }

  /** Creates the main branch for a vendor that has none. Existing vendors get one from the migration. */
  private async ensureMainBranch(vendorId: string): Promise<void> {
    const existing = await this.branchesRepository.count({ where: { vendorId } });
    if (existing > 0) {
      return;
    }
    const vendor = await this.vendorsRepository.findOneOrFail({ where: { id: vendorId } });
    // orIgnore: two requests racing here both succeed, and only one branch is created.
    await this.branchesRepository
      .createQueryBuilder()
      .insert()
      .into(VendorBranch)
      .values({
        vendorId,
        name: MAIN_BRANCH_NAME,
        country: 'Pakistan',
        phone: vendor.contactPhone,
        isPrimary: true,
        status: VendorBranchStatus.ACTIVE,
      })
      .orIgnore()
      .execute();
  }

  /** The vendor's main branch id, creating the branch first if the vendor has none yet. */
  async primaryBranchIdFor(vendorId: string): Promise<string> {
    await this.ensureMainBranch(vendorId);
    const main = await this.branchesRepository.findOneOrFail({
      where: { vendorId, isPrimary: true },
    });
    return main.id;
  }

  /**
   * The branch that stock goes to when a request names none: the primary branch, or the
   * vendor's oldest branch when none is primary. Null when the vendor has no branch. Unlike
   * primaryBranchIdFor, it never creates one. Matches the rule used by catalog import.
   */
  async defaultBranchIdFor(vendorId: string): Promise<string | null> {
    const branches = await this.branchesRepository.find({
      where: { vendorId },
      order: { isPrimary: 'DESC', createdAt: 'ASC' },
      select: { id: true },
    });
    return branches[0]?.id ?? null;
  }

  /** Throws unless the branch belongs to this vendor. Used for branch ids that arrive in a request. */
  async assertBranchOfVendor(branchId: string, vendorId: string): Promise<VendorBranch> {
    const branch = await this.branchesRepository.findOne({ where: { id: branchId, vendorId } });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }
    return branch;
  }

  private async ownedBranch(userId: string, branchId: string): Promise<VendorBranch> {
    const vendorId = await this.vendorsService.getApprovedVendorIdForUser(userId);
    const branch = await this.branchesRepository.findOne({ where: { id: branchId, vendorId } });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }
    return branch;
  }

  private async assertNameFree(vendorId: string, name: string, exceptBranchId?: string) {
    const query = this.branchesRepository
      .createQueryBuilder('branch')
      .where('branch.vendorId = :vendorId', { vendorId })
      .andWhere('lower(branch.name) = lower(:name)', { name });
    if (exceptBranchId) {
      query.andWhere('branch.id <> :exceptBranchId', { exceptBranchId });
    }
    if (await query.getExists()) {
      throw new ConflictException('You already have a branch with this name');
    }
  }

  /** Only the fields the request actually sent. Missing fields are left alone. */
  private editableValues(dto: CreateVendorBranchDto | UpdateVendorBranchDto) {
    const values: Partial<Record<EditableField, string | null>> = {};
    for (const field of EDITABLE_FIELDS) {
      const value = dto[field];
      if (value !== undefined) {
        values[field] = value === '' ? null : value;
      }
    }
    return values as Partial<VendorBranch>;
  }

  private snapshot(branch: VendorBranch): Record<string, unknown> {
    const fields: Record<string, unknown> = {
      isPrimary: branch.isPrimary,
      status: branch.status,
    };
    for (const field of EDITABLE_FIELDS) {
      fields[field] = branch[field];
    }
    return fields;
  }
}
