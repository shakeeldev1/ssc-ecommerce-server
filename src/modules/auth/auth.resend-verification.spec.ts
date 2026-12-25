import { HttpException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@/modules/auth/auth.service';
import { OtpPurpose } from '@/modules/otp/enums/otp-purpose.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

const UNVERIFIED = {
  id: 'user-1',
  email: 'student@example.com',
  status: UserStatus.PENDING_VERIFICATION,
  isEmailVerified: false,
};

const build = (user: Record<string, unknown> | null) => {
  const mocks = {
    usersService: { findByEmail: vi.fn(() => Promise.resolve(user)) },
    otpService: { requestOtp: vi.fn(() => Promise.resolve()) },
    auditLogService: { record: vi.fn(() => Promise.resolve()) },
  };
  const service = new AuthService(
    mocks.usersService as never,
    {} as never,
    {} as never,
    mocks.auditLogService as never,
    mocks.otpService as never,
    {} as never,
  );
  return { service, mocks };
};

describe('resend email verification', () => {
  it('sends a verification code for a real unverified account and audits it', async () => {
    const { service, mocks } = build(UNVERIFIED);
    await service.resendEmailVerification(UNVERIFIED.email);
    expect(mocks.otpService.requestOtp).toHaveBeenCalledWith(
      UNVERIFIED.email,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    expect(mocks.auditLogService.record).toHaveBeenCalled();
  });

  it('does not send for an unknown email (no enumeration)', async () => {
    const { service, mocks } = build(null);
    await expect(service.resendEmailVerification('nobody@example.com')).resolves.toBeUndefined();
    expect(mocks.otpService.requestOtp).not.toHaveBeenCalled();
  });

  it('does not send for an already-verified account', async () => {
    const { service, mocks } = build({ ...UNVERIFIED, isEmailVerified: true });
    await service.resendEmailVerification(UNVERIFIED.email);
    expect(mocks.otpService.requestOtp).not.toHaveBeenCalled();
  });

  it('does not send for a suspended or blocked account', async () => {
    const { service, mocks } = build({ ...UNVERIFIED, status: UserStatus.BLOCKED });
    await service.resendEmailVerification(UNVERIFIED.email);
    expect(mocks.otpService.requestOtp).not.toHaveBeenCalled();
  });

  it('surfaces a cooldown/provider error for a real account (honest feedback)', async () => {
    const { service, mocks } = build(UNVERIFIED);
    mocks.otpService.requestOtp.mockRejectedValueOnce(
      new HttpException('Please wait before requesting another code', HttpStatus.TOO_MANY_REQUESTS),
    );
    await expect(service.resendEmailVerification(UNVERIFIED.email)).rejects.toBeInstanceOf(
      HttpException,
    );
  });
});
