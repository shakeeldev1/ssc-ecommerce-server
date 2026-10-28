import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, startTestServer, stopTestServer } from './utils/e2e-server';
import { applyAndVerifyVendor, loginAsSeedAdmin } from './utils/auth-helpers';

interface EntityResponse<T> {
  data: T;
}

interface ProductBody {
  id: string;
  approvalStatus: string;
  rejectionReason: string | null;
}

interface HistoryRow {
  toStatus: string;
  reason: string | null;
  actorUserId: string | null;
}

const PASSWORD = 'P@ssw0rd123';

describe('Phase 11 — Product approval workflow (e2e)', () => {
  let adminToken: string;
  let categoryId: string;

  async function vendorWithApprovedAccount(): Promise<{ token: string }> {
    const token = await applyAndVerifyVendor(
      `phase11-vendor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`,
      PASSWORD,
    );
    const me = await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const vendorId = (me.body as EntityResponse<{ id: string }>).data.id;
    await request(baseUrl)
      .patch(`/vendors/${vendorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    return { token };
  }

  async function createProduct(
    token: string,
    name: string,
  ): Promise<{ id: string; variantId: string }> {
    const productRes = await request(baseUrl)
      .post('/catalog/products')
      .set('Authorization', `Bearer ${token}`)
      .send({ name, categoryId })
      .expect(201);
    const id = (productRes.body as EntityResponse<{ id: string }>).data.id;
    const variantRes = await request(baseUrl)
      .post(`/catalog/products/${id}/variants`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sku: `P11-${id.slice(0, 8)}`, price: 100 })
      .expect(201);
    return { id, variantId: (variantRes.body as EntityResponse<{ id: string }>).data.id };
  }

  async function decide(id: string, body: { status: string; reason?: string }): Promise<number> {
    const res = await request(baseUrl)
      .patch(`/catalog/products/${id}/approval`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    return res.status;
  }

  async function publicStatus(id: string): Promise<number> {
    const res = await request(baseUrl).get(`/catalog/products/${id}`);
    return res.status;
  }

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();
    const categoryRes = await request(baseUrl)
      .post('/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase11-Category-${Date.now()}` })
      .expect(201);
    categoryId = (categoryRes.body as EntityResponse<{ id: string }>).data.id;
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('requires a reason for changes, and lets the vendor resubmit', async () => {
    const { token } = await vendorWithApprovedAccount();
    const { id } = await createProduct(token, 'Changes Requested Shirt');

    expect(await decide(id, { status: 'changes_requested' })).toBe(400);
    expect(
      await decide(id, { status: 'changes_requested', reason: 'Add a clearer front photo' }),
    ).toBe(200);
    expect(await publicStatus(id)).toBe(404);

    const submitted = await request(baseUrl)
      .post(`/catalog/products/${id}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    const body = (submitted.body as EntityResponse<ProductBody>).data;
    expect(body.approvalStatus).toBe('pending');
    expect(body.rejectionReason).toBeNull();

    await request(baseUrl)
      .post(`/catalog/products/${id}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const history = await request(baseUrl)
      .get(`/catalog/products/${id}/approval-history`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const rows = (history.body as EntityResponse<HistoryRow[]>).data;
    expect(rows.map((row) => row.toStatus)).toEqual(['pending', 'changes_requested']);
    expect(rows[1].reason).toBe('Add a clearer front photo');
    // Vendors see the decision but not which admin made it.
    expect(rows.every((row) => row.actorUserId === null)).toBe(true);
  });

  it('sends an approved product back for review after a material edit, but not after a minor one', async () => {
    const { token } = await vendorWithApprovedAccount();
    const { id, variantId } = await createProduct(token, 'Reapproval Shirt');
    expect(await decide(id, { status: 'approved' })).toBe(200);
    expect(await publicStatus(id)).toBe(200);

    // Minor: same visibility setting, nothing material changes.
    await request(baseUrl)
      .patch(`/catalog/products/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: true })
      .expect(200);
    expect(await publicStatus(id)).toBe(200);

    // Small price move (100 -> 105) stays inside the 20% threshold.
    await request(baseUrl)
      .patch(`/catalog/products/${id}/variants/${variantId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ price: 105 })
      .expect(200);
    expect(await publicStatus(id)).toBe(200);

    // Material: renaming the product.
    const renamed = await request(baseUrl)
      .patch(`/catalog/products/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Reapproval Shirt Renamed' })
      .expect(200);
    expect((renamed.body as EntityResponse<ProductBody>).data.approvalStatus).toBe('pending');
    expect(await publicStatus(id)).toBe(404);

    const history = await request(baseUrl)
      .get(`/catalog/products/${id}/approval-history`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const latest = (history.body as EntityResponse<HistoryRow[]>).data[0];
    expect(latest.toStatus).toBe('pending');
    expect(latest.reason).toContain('name');
  });

  it('does not force reapproval on a large price move by the admin, and rejects a vendor price move beyond the threshold', async () => {
    const { token } = await vendorWithApprovedAccount();
    const { id, variantId } = await createProduct(token, 'Price Move Shirt');
    expect(await decide(id, { status: 'approved' })).toBe(200);

    // The admin is the reviewer, so their own edit stays approved.
    await request(baseUrl)
      .patch(`/catalog/products/${id}/variants/${variantId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 300 })
      .expect(200);
    expect(await publicStatus(id)).toBe(200);

    // The vendor moving the price past the threshold sends it back for review.
    await request(baseUrl)
      .patch(`/catalog/products/${id}/variants/${variantId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ price: 150 })
      .expect(200);
    expect(await publicStatus(id)).toBe(404);
  });

  it('refuses a vendor resubmitting an approved product, and a rejection with no reason', async () => {
    const { token } = await vendorWithApprovedAccount();
    const { id } = await createProduct(token, 'Rejection Shirt');
    expect(await decide(id, { status: 'rejected' })).toBe(400);

    expect(await decide(id, { status: 'rejected', reason: 'Counterfeit brand' })).toBe(200);
    await request(baseUrl)
      .post(`/catalog/products/${id}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    expect(await decide(id, { status: 'approved' })).toBe(200);
    await request(baseUrl)
      .post(`/catalog/products/${id}/submit`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });
});
