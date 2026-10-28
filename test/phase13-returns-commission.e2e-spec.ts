import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, startTestServer, stopTestServer } from './utils/e2e-server';
import {
  applyAndVerifyVendor,
  loginAsSeedAdmin,
  registerAndVerifyStudent,
} from './utils/auth-helpers';

interface EntityResponse<T> {
  data: T;
}

interface OrderBody {
  id: string;
  items: { id: string }[];
}

interface ReturnBody {
  id: string;
  status: string;
  restock: boolean;
}

const PASSWORD = 'P@ssw0rd123';
const SHIPPING_ADDRESS = {
  fullName: 'Returns Buyer',
  phone: '03001234567',
  line1: '1 Return Road',
  city: 'Lahore',
  state: 'Punjab',
};

describe('Phase 13 — Returns and commission hardening (e2e)', () => {
  let adminToken: string;
  let categoryId: string;
  let variantId: string;

  async function deliveredOrder(buyerToken: string): Promise<string> {
    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ productVariantId: variantId, quantity: 1 })
      .expect(201);
    const res = await request(baseUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ shippingAddress: SHIPPING_ADDRESS, paymentMethod: 'cod' })
      .expect(201);
    const orderId = (res.body as EntityResponse<OrderBody>).data.id;
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      await request(baseUrl)
        .patch(`/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status })
        .expect(200);
    }
    return orderId;
  }

  async function newBuyer(): Promise<string> {
    return registerAndVerifyStudent(
      `phase13-buyer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`,
      PASSWORD,
    );
  }

  async function openReturn(buyerToken: string, orderId: string): Promise<string> {
    const res = await request(baseUrl)
      .post('/returns')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ orderId, orderChannel: 'retail', type: 'return', reason: 'Damaged in transit' })
      .expect(201);
    return (res.body as EntityResponse<ReturnBody>).data.id;
  }

  async function decide(returnId: string, body: Record<string, unknown>): Promise<number> {
    const res = await request(baseUrl)
      .patch(`/returns/${returnId}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    return res.status;
  }

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();

    const categoryRes = await request(baseUrl)
      .post('/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase13-Category-${Date.now()}` })
      .expect(201);
    categoryId = (categoryRes.body as EntityResponse<{ id: string }>).data.id;

    const vendorToken = await applyAndVerifyVendor(
      `phase13-vendor-${Date.now()}@example.com`,
      PASSWORD,
    );
    const me = await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${vendorToken}`)
      .expect(200);
    await request(baseUrl)
      .patch(`/vendors/${(me.body as EntityResponse<{ id: string }>).data.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);

    const productRes = await request(baseUrl)
      .post('/catalog/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase13 Product ${Date.now()}`, categoryId })
      .expect(201);
    const productId = (productRes.body as EntityResponse<{ id: string }>).data.id;
    const variantRes = await request(baseUrl)
      .post(`/catalog/products/${productId}/variants`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: `P13-${Date.now()}`, price: 120 })
      .expect(201);
    variantId = (variantRes.body as EntityResponse<{ id: string }>).data.id;
    await request(baseUrl)
      .post(`/inventory/variants/${variantId}/restock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 50 })
      .expect(201);
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('lets the admin, not the buyer, decide whether a returned item is restocked', async () => {
    const buyer = await newBuyer();
    const orderId = await deliveredOrder(buyer);

    // A buyer can no longer choose restocking on the request itself.
    await request(baseUrl)
      .post('/returns')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ orderId, orderChannel: 'retail', type: 'return', reason: 'x', restock: true })
      .expect(400);

    const returnId = await openReturn(buyer, orderId);
    expect(await decide(returnId, { decision: 'approved' })).toBe(400);
    expect(await decide(returnId, { decision: 'approved', restock: false })).toBe(200);

    const after = await request(baseUrl)
      .get(`/returns/${returnId}`)
      .set('Authorization', `Bearer ${buyer}`)
      .expect(200);
    expect((after.body as EntityResponse<ReturnBody>).data.restock).toBe(false);
  });

  it('allows only one open return per order', async () => {
    const buyer = await newBuyer();
    const orderId = await deliveredOrder(buyer);
    await openReturn(buyer, orderId);

    await request(baseUrl)
      .post('/returns')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ orderId, orderChannel: 'retail', type: 'return', reason: 'Second try' })
      .expect(400);
  });

  it('lets exactly one of two simultaneous approvals through', async () => {
    const buyer = await newBuyer();
    const orderId = await deliveredOrder(buyer);
    const returnId = await openReturn(buyer, orderId);

    const [a, b] = await Promise.all([
      decide(returnId, { decision: 'approved', restock: true }),
      decide(returnId, { decision: 'approved', restock: true }),
    ]);
    expect([a, b].sort()).toEqual([200, 400]);
  });

  it('rejects an unknown campaign code at checkout', async () => {
    const buyer = await newBuyer();
    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ productVariantId: variantId, quantity: 1 })
      .expect(201);
    await request(baseUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${buyer}`)
      .send({
        shippingAddress: SHIPPING_ADDRESS,
        paymentMethod: 'cod',
        campaignCode: 'NO-SUCH-CAMPAIGN',
      })
      .expect(400);
  });

  it('stops students from choosing their own school, district or region', async () => {
    const buyer = await newBuyer();
    await request(baseUrl)
      .patch('/students/me')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ institutionId: '00000000-0000-4000-8000-000000000000' })
      .expect(400);
  });
});
