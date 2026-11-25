import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { VendorsService } from '@/modules/vendors/vendors.service';

const USER_ID = '55555555-5555-4555-8555-555555555555';

const applyDto = {
  email: 'owner@example.com',
  phone: '03001234567',
  password: 'Test@1234',
  fullName: 'Test Owner',
  businessName: 'Acme Stationers',
  contactPhone: '03001234567',
  bankAccountName: 'Acme Stationers',
  bankAccountNumber: '0011223344',
  bankName: 'Test Bank',
};

const buildService = (otpError: Error | null) => {
  const usersService = {
    create: vi.fn(async () => ({ id: USER_ID, email: applyDto.email })),
    removeById: vi.fn(async () => undefined),
  };
  const vendorsRepository = {
    create: vi.fn((row: unknown) => row),
    save: vi.fn(async (row: unknown) => row),
    delete: vi.fn(async () => undefined),
  };
  const otpService = {
    requestOtp: vi.fn(async () => {
      if (otpError) throw otpError;
    }),
  };
  const auditLogService = { record: vi.fn(async () => undefined) };
  const service = new VendorsService(
    vendorsRepository as never,
    {} as never,
    usersService as never,
    otpService as never,
    auditLogService as never,
    {} as never,
    {} as never,
  );
  return { service, usersService, vendorsRepository, auditLogService };
};

describe('vendor application rollback', () => {
  it('removes the vendor and user rows when the verification email cannot be sent', async () => {
    const { service, usersService, vendorsRepository, auditLogService } = buildService(
      new ServiceUnavailableException('We could not send the verification email.'),
    );

    await expect(service.apply(applyDto as never)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    expect(vendorsRepository.delete).toHaveBeenCalledWith({ userId: USER_ID });
    expect(usersService.removeById).toHaveBeenCalledWith(USER_ID);
    expect(auditLogService.record).not.toHaveBeenCalled();
  });

  it('keeps the rows and records the audit entry when the email is sent', async () => {
    const { service, usersService, vendorsRepository, auditLogService } = buildService(null);

    const result = await service.apply(applyDto as never);

    expect(result.email).toBe(applyDto.email);
    expect(vendorsRepository.delete).not.toHaveBeenCalled();
    expect(usersService.removeById).not.toHaveBeenCalled();
    expect(auditLogService.record).toHaveBeenCalledTimes(1);
  });
});
