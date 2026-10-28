import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, getLastOtpCode, startTestServer, stopTestServer } from './utils/e2e-server';

const PASSWORD = 'P@ssw0rd123';

async function registerStudent(email: string): Promise<void> {
  await request(baseUrl)
    .post('/auth/register')
    .send({ email, password: PASSWORD, fullName: 'OTP Tester', role: 'student' })
    .expect(201);
}

describe('Phase 14 — OTP security (e2e)', () => {
  beforeAll(async () => {
    await startTestServer();
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('refuses a second code request inside the resend cooldown', async () => {
    const email = `phase14-cooldown-${Date.now()}@example.com`;
    await registerStudent(email);

    await request(baseUrl)
      .post('/otp/request')
      .send({ identifier: email, purpose: 'email_verification' })
      .expect(429);
  });

  it('stops guessing after the attempt limit, even when guesses arrive in parallel', async () => {
    const email = `phase14-parallel-${Date.now()}@example.com`;
    await registerStudent(email);
    const correct = getLastOtpCode(email);
    const wrong = correct === '000000' ? '111111' : '000000';

    const burst = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(baseUrl).post('/auth/verify-email').send({ email, code: wrong }),
      ),
    );
    expect(burst.every((res) => res.status === 400)).toBe(true);

    // The burst used up the attempts, so even the correct code is now refused.
    await request(baseUrl).post('/auth/verify-email').send({ email, code: correct }).expect(400);
  });
});
