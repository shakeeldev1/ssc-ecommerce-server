import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, startTestServer, stopTestServer } from './utils/e2e-server';
import { loginAsSeedAdmin, registerAndVerifyStudent } from './utils/auth-helpers';

interface EntityResponse<T> {
  data: T;
}

interface OrderSummary {
  id: string;
}

const SHIPPING_ADDRESS = {
  fullName: 'Concurrency Buyer',
  phone: '03001234567',
  line1: '1 Race Street',
  city: 'Lahore',
  state: 'Punjab',
};

const CHECKOUT_BODY = { shippingAddress: SHIPPING_ADDRESS, paymentMethod: 'cod' };

describe('Phase 9 — Stock and checkout under concurrency (e2e)', () => {
  let adminToken: string;
  let variantId: string;

  /** Creates an approved platform product with `stock` units and returns its variant id. */
  async function createVariantWithStock(stock: number): Promise<string> {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const categoryRes = await request(baseUrl)
      .post('/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase9-Category-${stamp}` })
      .expect(201);
    const categoryId = (categoryRes.body as EntityResponse<{ id: string }>).data.id;

    const productRes = await request(baseUrl)
      .post('/catalog/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase9 Product ${stamp}`, categoryId })
      .expect(201);
    const productId = (productRes.body as EntityResponse<{ id: string }>).data.id;

    const variantRes = await request(baseUrl)
      .post(`/catalog/products/${productId}/variants`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: `PHASE9-${stamp}`, price: 250 })
      .expect(201);
    const id = (variantRes.body as EntityResponse<{ id: string }>).data.id;

    await request(baseUrl)
      .post(`/inventory/variants/${id}/restock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: stock })
      .expect(201);
    return id;
  }

  async function addToCart(token: string, variant: string, quantity: number): Promise<void> {
    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ productVariantId: variant, quantity })
      .expect(201);
  }

  async function availableStock(variant: string): Promise<number> {
    const res = await request(baseUrl)
      .get(`/inventory/variants/${variant}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    return (res.body as EntityResponse<{ availableQuantity: number }>).data.availableQuantity;
  }

  async function myOrderCount(token: string): Promise<number> {
    const res = await request(baseUrl)
      .get('/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return (res.body as EntityResponse<{ total: number }>).data.total;
  }

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('lets exactly one of two buyers take the last unit', async () => {
    variantId = await createVariantWithStock(1);
    const stamp = Date.now();
    const buyerA = await registerAndVerifyStudent(`phase9-a-${stamp}@example.com`, 'P@ssw0rd123');
    const buyerB = await registerAndVerifyStudent(`phase9-b-${stamp}@example.com`, 'P@ssw0rd123');
    await addToCart(buyerA, variantId, 1);
    await addToCart(buyerB, variantId, 1);

    const [a, b] = await Promise.all([
      request(baseUrl).post('/orders').set('Authorization', `Bearer ${buyerA}`).send(CHECKOUT_BODY),
      request(baseUrl).post('/orders').set('Authorization', `Bearer ${buyerB}`).send(CHECKOUT_BODY),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 400]);
    expect(await availableStock(variantId)).toBe(0);
  });

  it('never oversells when a larger stock is shared by many buyers', async () => {
    const shared = await createVariantWithStock(3);
    const stamp = Date.now();
    const buyers: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const token = await registerAndVerifyStudent(
        `phase9-many-${i}-${stamp}@example.com`,
        'P@ssw0rd123',
      );
      await addToCart(token, shared, 1);
      buyers.push(token);
    }

    const responses = await Promise.all(
      buyers.map((token) =>
        request(baseUrl).post('/orders').set('Authorization', `Bearer ${token}`).send(CHECKOUT_BODY),
      ),
    );

    const succeeded = responses.filter((res) => res.status === 201).length;
    expect(succeeded).toBe(3);
    expect(await availableStock(shared)).toBe(0);
  });

  it('creates one order when the same cart is submitted twice at once', async () => {
    const roomy = await createVariantWithStock(10);
    const token = await registerAndVerifyStudent(
      `phase9-double-${Date.now()}@example.com`,
      'P@ssw0rd123',
    );
    await addToCart(token, roomy, 1);

    const [first, second] = await Promise.all([
      request(baseUrl).post('/orders').set('Authorization', `Bearer ${token}`).send(CHECKOUT_BODY),
      request(baseUrl).post('/orders').set('Authorization', `Bearer ${token}`).send(CHECKOUT_BODY),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 400]);
    expect(await myOrderCount(token)).toBe(1);
    expect(await availableStock(roomy)).toBe(9);
  });

  it('returns the same order for a repeated Idempotency-Key, even when sent concurrently', async () => {
    const roomy = await createVariantWithStock(10);
    const token = await registerAndVerifyStudent(
      `phase9-idem-${Date.now()}@example.com`,
      'P@ssw0rd123',
    );
    await addToCart(token, roomy, 2);
    const key = `checkout-${Date.now()}`;

    const [first, second] = await Promise.all([
      request(baseUrl)
        .post('/orders')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', key)
        .send(CHECKOUT_BODY),
      request(baseUrl)
        .post('/orders')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', key)
        .send(CHECKOUT_BODY),
    ]);

    const firstId = (first.body as EntityResponse<OrderSummary>).data.id;
    const secondId = (second.body as EntityResponse<OrderSummary>).data.id;
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(secondId).toBe(firstId);
    expect(await myOrderCount(token)).toBe(1);
    expect(await availableStock(roomy)).toBe(8);

    const retry = await request(baseUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(CHECKOUT_BODY)
      .expect(201);
    expect((retry.body as EntityResponse<OrderSummary>).data.id).toBe(firstId);
  });
});
