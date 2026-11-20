import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';
import { VendorBranchStatus } from '@/modules/vendors/enums/vendor-branch-status.enum';
import { VendorBranchesService } from '@/modules/vendors/vendor-branches.service';

const CALLER_VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_VENDOR_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const BRANCH_ID = '44444444-4444-4444-8444-444444444444';

const branch = (overrides: Partial<VendorBranch> = {}): VendorBranch =>
  ({
    id: BRANCH_ID,
    vendorId: CALLER_VENDOR_ID,
    name: 'Gulberg showroom',
    isPrimary: false,
    status: VendorBranchStatus.ACTIVE,
    addressLine1: 'Plot 4, Main Boulevard',
    city: 'Lahore',
    state: 'Punjab',
    country: 'Pakistan',
    phone: '+92 300 1234567',
    email: null,
    addressLine2: null,
    postalCode: null,
    operatingHours: null,
    ...overrides,
  }) as VendorBranch;

const setup = (options: { found: VendorBranch | null; activeCount?: number }) => {
  const findOne = vi.fn().mockResolvedValue(options.found);
  const count = vi.fn().mockResolvedValue(options.activeCount ?? 2);
  const save = vi.fn((value: VendorBranch) => Promise.resolve(value));
  const branchesRepository = { findOne, count, save };
  const vendorsService = {
    getApprovedVendorIdForUser: vi.fn().mockResolvedValue(CALLER_VENDOR_ID),
  };
  const auditLogService = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new VendorBranchesService(
    branchesRepository as never,
    {} as never,
    vendorsService as never,
    auditLogService as never,
    {} as never,
  );
  return { service, findOne, count, save, auditLogService };
};

describe('VendorBranchesService ownership', () => {
  it('looks up the branch only within the calling vendor', async () => {
    const { service, findOne } = setup({ found: branch() });
    await service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.INACTIVE);
    expect(findOne).toHaveBeenCalledWith({
      where: { id: BRANCH_ID, vendorId: CALLER_VENDOR_ID },
    });
  });

  it('reports another vendor’s branch as not found, without revealing it exists', async () => {
    const { service, findOne } = setup({ found: null });
    await expect(
      service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.INACTIVE),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledWith({
      where: { id: BRANCH_ID, vendorId: CALLER_VENDOR_ID },
    });
    expect(findOne).not.toHaveBeenCalledWith({
      where: { id: BRANCH_ID, vendorId: OTHER_VENDOR_ID },
    });
  });
});

describe('VendorBranchesService status rules', () => {
  it('refuses to deactivate the main branch', async () => {
    const { service, save } = setup({ found: branch({ isPrimary: true }) });
    await expect(
      service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.INACTIVE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses to deactivate a branch when it is the last active one', async () => {
    const { service, save } = setup({ found: branch(), activeCount: 1 });
    await expect(
      service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.INACTIVE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(save).not.toHaveBeenCalled();
  });

  it('deactivates a non-main branch and writes an audit entry', async () => {
    const { service, save, auditLogService } = setup({ found: branch(), activeCount: 2 });
    const result = await service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.INACTIVE);
    expect(result.status).toBe(VendorBranchStatus.INACTIVE);
    expect(save).toHaveBeenCalledOnce();
    expect(auditLogService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: USER_ID,
        action: 'vendor_branch.status_changed',
        previousValue: { status: VendorBranchStatus.ACTIVE },
        newValue: { status: VendorBranchStatus.INACTIVE },
      }),
    );
  });

  it('does nothing when the branch already has the requested status', async () => {
    const { service, save, count } = setup({ found: branch() });
    await service.setStatusForUser(USER_ID, BRANCH_ID, VendorBranchStatus.ACTIVE);
    expect(save).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });
});
