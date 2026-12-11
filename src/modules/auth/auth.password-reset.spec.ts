import { HttpException, HttpStatus } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@/modules/auth/auth.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

const USER = {
  id: 'user-1',
  email: 'student@example.com',
  status: UserStatus.ACTIVE,
};

interface Mocks {
  usersService: { findByEmail: ReturnType<typeof vi.fn>; setPassword: ReturnType<typeof vi.fn> };
  otpService: { requestOtp: ReturnType<typeof vi.fn>; verifyOtp: ReturnType<typeof vi.fn> };
  auditLogService: { record: ReturnType<typeof vi.fn> };
  refreshTokenRepository: { update: ReturnType<typeof vi.fn> };
}

const buildService = (user: typeof USER | null): { service: AuthService; mocks: Mocks } => {
  const mocks: Mocks = {
    usersService: {
      findByEmail: vi.fn(() => Promise.resolve(user)),
      setPassword: vi.fn(() => Promise.resolve()),
    },
    otpService: {
      requestOtp: vi.fn(() => Promise.resolve()),
      verifyOtp: vi.fn(() => Promise.resolve()),
    },
    auditLogService: { record: vi.fn(() => Promise.resolve()) },
    refreshTokenRepository: { update: vi.fn(() => Promise.resolve({ affected: 1 })) },
  };
  const service = new AuthService(
    mocks.usersService as never,
    {} as never,
    {} as never,
    mocks.auditLogService as never,
    mocks.otpService as never,
    mocks.refreshTokenRepository as never,
  );
  return { service, mocks };
};

describe('forgot password: no account enumeration', () => {
  it('does not send a code for an unknown email, and resolves the same way', async () => {
    const { service, mocks } = buildService(null);
    await expect(service.requestPasswordReset('nobody@example.com')).resolves.toBeUndefined();
    expect(mocks.otpService.requestOtp).not.toHaveBeenCalled();
  });

  it('sends a password reset code for a known email', async () => {
    const { service, mocks } = buildService(USER);
    await service.requestPasswordReset(USER.email);
    expect(mocks.otpService.requestOtp).toHaveBeenCalledWith(USER.email, OtpPurpose.PASSWORD_RESET);
  });

  it('still resolves the same way when the code is in cooldown (no 429 that reveals the account)', async () => {
    const { service, mocks } = buildService(USER);
    mocks.otpService.requestOtp.mockRejectedValueOnce(
      new HttpException('Please wait a minute', HttpStatus.TOO_MANY_REQUESTS),
    );
    await expect(service.requestPasswordReset(USER.email)).resolves.toBeUndefined();
  });

  it('does nothing for a suspended account', async () => {
    const { service, mocks } = buildService({ ...USER, status: UserStatus.SUSPENDED });
    await service.requestPasswordReset(USER.email);
    expect(mocks.otpService.requestOtp).not.toHaveBeenCalled();
  });
});

describe('reset password', () => {
  it('a wrong or expired code is refused and nothing changes', async () => {
    const { service, mocks } = buildService(USER);
    mocks.otpService.verifyOtp.mockRejectedValueOnce(new Error('OTP is invalid or has expired'));

    await expect(
      service.resetPassword(USER.email, '000000', 'NewPass123'),
    ).rejects.toThrow('OTP is invalid or has expired');
    expect(mocks.usersService.setPassword).not.toHaveBeenCalled();
    expect(mocks.refreshTokenRepository.update).not.toHaveBeenCalled();
  });

  it('checks the code for the password reset purpose', async () => {
    const { service, mocks } = buildService(USER);
    await service.resetPassword(USER.email, '123456', 'NewPass123');
    expect(mocks.otpService.verifyOtp).toHaveBeenCalledWith(
      USER.email,
      '123456',
      OtpPurpose.PASSWORD_RESET,
    );
  });

  it('stores a hash of the new password, never the password itself', async () => {
    const { service, mocks } = buildService(USER);
    await service.resetPassword(USER.email, '123456', 'NewPass123');

    const [id, hash] = mocks.usersService.setPassword.mock.calls[0] as [string, string];
    expect(id).toBe(USER.id);
    expect(hash).not.toBe('NewPass123');
    await expect(bcrypt.compare('NewPass123', hash)).resolves.toBe(true);
  });

  it('invalidates every existing refresh token for the account', async () => {
    const { service, mocks } = buildService(USER);
    await service.resetPassword(USER.email, '123456', 'NewPass123');

    expect(mocks.refreshTokenRepository.update).toHaveBeenCalledTimes(1);
    const [where, values] = mocks.refreshTokenRepository.update.mock.calls[0] as [
      { userId: string },
      { revokedAt: Date },
    ];
    expect(where.userId).toBe(USER.id);
    expect(values.revokedAt).toBeInstanceOf(Date);
  });

  it('a suspended account cannot reset its password', async () => {
    const { service, mocks } = buildService({ ...USER, status: UserStatus.BLOCKED });
    await expect(service.resetPassword(USER.email, '123456', 'NewPass123')).rejects.toThrow();
    expect(mocks.usersService.setPassword).not.toHaveBeenCalled();
  });
});
