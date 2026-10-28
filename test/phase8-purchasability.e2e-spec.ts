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

const SHIPPING_ADDRESS = {
  fullName: 'Purchasability Buyer',
  phone: '03001234567',
  line1: '1 Test Street',
  city: 'Lahore',
  state: 'Punjab',
};

describe('Phase 8 — Vendor product purchasability (e2e)', () => {
  let adminToken: string;
  let vendorToken: string;
  let vendorId: string;
  let buyerToken: string;
  let productId: string;
  let variantId: string;

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();
    const stamp = Date.now();

    vendorToken = await applyAndVerifyVendor(
      `phase8-vendor-${stamp}@example.com`,
      'P@ssw0rd123',
    );
    const vendorRes = await request(baseUrl)
      .get('/vendors/me')
      .set('Authorization', `Bearer ${vendorToken}`)
      .expect(200);
    vendorId = (vendorRes.body as EntityResponse<{ id: string }>).data.id;
    await request(baseUrl)
      .patch(`/vendors/${vendorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);

    buyerToken = await registerAndVerifyStudent(
      `phase8-buyer-${stamp}@example.com`,
      'P@ssw0rd123',
    );

    const categoryRes = await request(baseUrl)
      .post('/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase8-Category-${stamp}` })
      .expect(201);
    const categoryId = (categoryRes.body as EntityResponse<{ id: string }>).data.id;

    const productRes = await request(baseUrl)
      .post('/catalog/products')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ name: `Phase8 Product ${stamp}`, categoryId })
      .expect(201);
    productId = (productRes.body as EntityResponse<{ id: string }>).data.id;

    const variantRes = await request(baseUrl)
      .post(`/catalog/products/${productId}/variants`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ sku: `PHASE8-${stamp}`, price: 500 })
      .expect(201);
    variantId = (variantRes.body as EntityResponse<{ id: string }>).data.id;

    await request(baseUrl)
      .post(`/inventory/variants/${variantId}/restock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 10 })
      .expect(201);
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('hides a vendor product from the storefront until an admin approves it', async () => {
    // Created by the vendor, so it starts pending.
    await request(baseUrl).get(`/catalog/products/${productId}`).expect(404);

    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ productVariantId: variantId, quantity: 1 })
      .expect(404);

    await request(baseUrl)
      .patch(`/catalog/products/${productId}/approval`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);

    await request(baseUrl).get(`/catalog/products/${productId}`).expect(200);
  });

  it('allows buying while the vendor is approved', async () => {
    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ productVariantId: variantId, quantity: 1 })
      .expect(201);
  });

  it('hides and blocks a vendor product once its vendor is suspended', async () => {
    await request(baseUrl)
      .patch(`/vendors/${vendorId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended', reason: 'Phase 8 e2e suspension' })
      .expect(200);

    await request(baseUrl).get(`/catalog/products/${productId}`).expect(404);

    const listRes = await request(baseUrl).get('/catalog/products').expect(200);
    const listed = (listRes.body as EntityResponse<{ items: { id: string }[] }>).data.items;
    expect(listed.some((product) => product.id === productId)).toBe(false);

    // The item was in the cart before suspension, so checkout must reject it.
    await request(baseUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ shippingAddress: SHIPPING_ADDRESS, paymentMethod: 'cod' })
      .expect(409);
  });
});
