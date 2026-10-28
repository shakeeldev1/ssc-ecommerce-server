import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, startTestServer, stopTestServer } from './utils/e2e-server';
import { applyAndVerifyVendor, loginAsSeedAdmin } from './utils/auth-helpers';

interface EntityResponse<T> {
  data: T;
}

interface TokensResponse {
  data: { accessToken: string; refreshToken: string };
}

const PASSWORD = 'P@ssw0rd123';

describe('Phase 10 — Account status and vendor lifecycle (e2e)', () => {
  let adminToken: string;

  async function login(email: string): Promise<TokensResponse['data']> {
    const res = await request(baseUrl)
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return (res.body as TokensResponse).data;
  }

  async function vendorIdFor(token: string): Promise<string> {
    const res = await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return (res.body as EntityResponse<{ id: string }>).data.id;
  }

  async function setVendorStatus(vendorId: string, status: string, reason?: string): Promise<void> {
    await request(baseUrl)
      .patch(`/vendors/${vendorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(reason ? { status, reason } : { status })
      .expect(200);
  }

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('cuts off a suspended vendor everywhere, and restores access on approval', async () => {
    const email = `phase10-suspend-${Date.now()}@example.com`;
    const accessToken = await applyAndVerifyVendor(email, PASSWORD);
    const vendorId = await vendorIdFor(accessToken);
    await setVendorStatus(vendorId, 'approved');
    const tokens = await login(email);

    await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);

    await setVendorStatus(vendorId, 'suspended', 'Phase 10 suspension');

    // The access token issued before suspension is refused on the next request.
    await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(401);
    // The refresh token can no longer mint new tokens.
    await request(baseUrl)
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);
    // And the account cannot sign in again (login reports a suspended account as 403, as before).
    await request(baseUrl).post('/auth/login').send({ email, password: PASSWORD }).expect(403);

    await setVendorStatus(vendorId, 'approved');
    const restored = await login(email);
    await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${restored.accessToken}`)
      .expect(200);
  });

  it('lets a rejected applicant resubmit once, and keeps the rejection reason until then', async () => {
    const email = `phase10-resubmit-${Date.now()}@example.com`;
    const accessToken = await applyAndVerifyVendor(email, PASSWORD);
    const vendorId = await vendorIdFor(accessToken);
    await setVendorStatus(vendorId, 'rejected', 'Missing tax certificate');

    const rejected = await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect((rejected.body as EntityResponse<{ status: string }>).data.status).toBe('rejected');

    const resubmitted = await request(baseUrl)
      .post('/vendors/me/resubmit')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);
    const after = (resubmitted.body as EntityResponse<{ status: string; rejectionReason: string | null }>)
      .data;
    expect(after.status).toBe('pending');
    expect(after.rejectionReason).toBeNull();

    await request(baseUrl)
      .post('/vendors/me/resubmit')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(400);
  });

  it('does not let a pending vendor resubmit', async () => {
    const accessToken = await applyAndVerifyVendor(
      `phase10-pending-${Date.now()}@example.com`,
      PASSWORD,
    );
    await request(baseUrl)
      .post('/vendors/me/resubmit')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(400);
  });
});
