import { describe, expect, it } from 'vitest';
import { toLoginView } from '@/modules/courier/services/courier-accounts.service';
import { User } from '@/modules/users/entities/user.entity';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

describe('courier login view', () => {
  it('never includes the password hash', () => {
    const user = {
      id: 'u-1',
      fullName: 'Bilal Ahmed',
      email: 'dispatch@tcs.example',
      phone: null,
      passwordHash: '$2b$10$secret-hash',
      status: UserStatus.PENDING_VERIFICATION,
      isEmailVerified: false,
      isPasswordSet: false,
      createdAt: new Date('2026-11-20T10:00:00Z'),
    } as unknown as User;

    const view = toLoginView(user);

    expect(JSON.stringify(view)).not.toContain('secret-hash');
    expect(view).not.toHaveProperty('passwordHash');
    expect(view).toMatchObject({ id: 'u-1', email: 'dispatch@tcs.example', isPasswordSet: false });
  });
});
