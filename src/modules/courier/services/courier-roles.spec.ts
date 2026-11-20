import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CourierAccountsService } from '@/modules/courier/services/courier-accounts.service';
import { CourierPortalService } from '@/modules/courier/services/courier-portal.service';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const COURIER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_COURIER_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const LOGIN_ID = '44444444-4444-4444-8444-444444444444';

const userWith = (overrides: Record<string, unknown>) => ({
  id: USER_ID,
  role: UserRole.COURIER,
  courierId: COURIER_ID,
  isCourierAdmin: false,
  ...overrides,
});

const buildPortal = (user: object | null) => {
  const usersRepository = { findOne: vi.fn().mockResolvedValue(user) };
  const service = new CourierPortalService(
    usersRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { listLogins: vi.fn().mockResolvedValue([]) } as never,
  );
  return { service, usersRepository };
};

describe('courier admin rights', () => {
  it('refuses the team to a courier login without the admin flag', async () => {
    const { service } = buildPortal(userWith({ isCourierAdmin: false }));
    await expect(service.courierAdminIdFor(USER_ID)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses the team to a login with no courier company', async () => {
    const { service } = buildPortal(userWith({ courierId: null, isCourierAdmin: true }));
    await expect(service.courierAdminIdFor(USER_ID)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses the team to any non-courier role', async () => {
    const { service } = buildPortal(userWith({ role: UserRole.VENDOR, isCourierAdmin: true }));
    await expect(service.courierAdminIdFor(USER_ID)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('gives a courier admin their own company, and only that', async () => {
    const { service } = buildPortal(userWith({ isCourierAdmin: true }));
    await expect(service.courierAdminIdFor(USER_ID)).resolves.toBe(COURIER_ID);
    expect(COURIER_ID).not.toBe(OTHER_COURIER_ID);
  });
});

describe('courier admin flag set by the platform', () => {
  it('cannot reach a login of another courier company', async () => {
    const usersRepository = { findOne: vi.fn().mockResolvedValue(null) };
    const service = new CourierAccountsService(
      { findOne: vi.fn().mockResolvedValue({ id: OTHER_COURIER_ID }) } as never,
      usersRepository as never,
      {} as never,
      {} as never,
      { record: vi.fn() } as never,
    );

    await expect(
      service.setCourierAdmin(
        { id: 'admin', email: '', role: UserRole.SUPER_ADMIN, permissions: [] },
        OTHER_COURIER_ID,
        LOGIN_ID,
        true,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    const query = usersRepository.findOne.mock.calls[0][0] as {
      where: { courierId: string; role: UserRole };
    };
    expect(query.where).toMatchObject({
      id: LOGIN_ID,
      courierId: OTHER_COURIER_ID,
      role: UserRole.COURIER,
    });
  });
});
