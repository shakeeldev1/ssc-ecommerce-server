import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from '@/modules/catalog/products.service';
import { Permission } from '@/modules/team/enums/permission.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.interface';

// Regression test: the admin product list must never return a vendor's bank account
// to a caller without the VENDORS permission (found in the scale audit).

const vendor = {
  id: 'v1',
  businessName: 'Acme Stationers',
  taxId: 'NTN-123',
  contactPhone: '03001234567',
  bankAccountName: 'Acme Stationers',
  bankAccountNumber: '0011223344',
  bankName: 'Test Bank',
};

const buildService = (items: unknown[]) => {
  const productsRepository = {
    findAndCount: vi.fn(async () => [items, items.length]),
  };
  const service = new ProductsService(
    productsRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  // Rating enrichment is not under test; pass items through.
  vi.spyOn(service as unknown as { attachRatingStats: (x: unknown[]) => Promise<unknown[]> }, 'attachRatingStats').mockImplementation(
    async (x: unknown[]) => x,
  );
  return service;
};

const actor = (permissions: Permission[]): AuthenticatedUser =>
  ({
    id: 'u1',
    // Staff need an explicit permission; super admins pass every check and are not the leak.
    role: UserRole.STAFF,
    permissions,
  }) as unknown as AuthenticatedUser;

describe('admin product list vendor masking', () => {
  it('hides bank and tax details for a PRODUCTS-only caller', async () => {
    const service = buildService([{ id: 'p1', vendor: { ...vendor } }]);
    const result = await service.listAll({ page: 1, limit: 20 } as never, actor([Permission.PRODUCTS]));
    const shown = (result.items[0] as { vendor: typeof vendor }).vendor;
    expect(shown.bankAccountNumber).toBe('');
    expect(shown.bankAccountName).toBe('');
    expect(shown.bankName).toBe('');
    expect(shown.taxId).toBeNull();
    expect(shown.contactPhone).toBe('');
    expect(shown.businessName).toBe('Acme Stationers');
  });

  it('keeps bank details for a caller with the VENDORS permission', async () => {
    const service = buildService([{ id: 'p1', vendor: { ...vendor } }]);
    const result = await service.listAll(
      { page: 1, limit: 20 } as never,
      actor([Permission.PRODUCTS, Permission.VENDORS]),
    );
    const shown = (result.items[0] as { vendor: typeof vendor }).vendor;
    expect(shown.bankAccountNumber).toBe('0011223344');
  });
});
