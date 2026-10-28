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
  items: { id: string; vendorId: string | null }[];
}

interface VendorOrderPage {
  items: { id: string; items: { id: string }[]; vendorItemCount: number }[];
  total: number;
}

const PASSWORD = 'P@ssw0rd123';
const SHIPPING_ADDRESS = {
  fullName: 'Fulfillment Buyer',
  phone: '03001234567',
  line1: '1 Dock Street',
  city: 'Lahore',
  state: 'Punjab',
};

describe('Phase 12 — Vendor order fulfillment (e2e)', () => {
  let adminToken: string;
  let categoryId: string;

  async function approvedVendor(): Promise<string> {
    const token = await applyAndVerifyVendor(
      `phase12-vendor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`,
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
    return token;
  }

  /** An approved vendor product with stock, ready to buy. */
  async function sellableVariant(vendorToken: string): Promise<string> {
    const productRes = await request(baseUrl)
      .post('/catalog/products')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ name: `Fulfil Product ${Date.now()}-${Math.random()}`, categoryId })
      .expect(201);
    const productId = (productRes.body as EntityResponse<{ id: string }>).data.id;
    await request(baseUrl)
      .patch(`/catalog/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true })
      .expect(200);
    await request(baseUrl)
      .patch(`/catalog/products/${productId}/approval`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    const variantRes = await request(baseUrl)
      .post(`/catalog/products/${productId}/variants`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ sku: `F12-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, price: 80 })
      .expect(201);
    const variantId = (variantRes.body as EntityResponse<{ id: string }>).data.id;
    await request(baseUrl)
      .post(`/inventory/variants/${variantId}/restock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 20 })
      .expect(201);
    return variantId;
  }

  /** Places a COD order with one line from the given variant; returns the order. */
  async function placeOrder(variantId: string): Promise<OrderBody> {
    const buyer = await registerAndVerifyStudent(
      `phase12-buyer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`,
      PASSWORD,
    );
    await request(baseUrl)
      .post('/cart/items')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ productVariantId: variantId, quantity: 1 })
      .expect(201);
    const res = await request(baseUrl)
      .post('/orders')
      .set('Authorization', `Bearer ${buyer}`)
      .send({ shippingAddress: SHIPPING_ADDRESS, paymentMethod: 'cod' })
      .expect(201);
    return (res.body as EntityResponse<OrderBody>).data;
  }

  async function setOrderStatus(orderId: string, status: string): Promise<void> {
    await request(baseUrl)
      .patch(`/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status })
      .expect(200);
  }

  async function fulfil(
    token: string,
    orderId: string,
    itemId: string,
    status: string,
  ): Promise<number> {
    const res = await request(baseUrl)
      .patch(`/orders/${orderId}/items/${itemId}/fulfillment`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status });
    return res.status;
  }

  beforeAll(async () => {
    await startTestServer();
    adminToken = await loginAsSeedAdmin();
    const categoryRes = await request(baseUrl)
      .post('/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Phase12-Category-${Date.now()}` })
      .expect(201);
    categoryId = (categoryRes.body as EntityResponse<{ id: string }>).data.id;
  }, 120_000);

  afterAll(() => {
    stopTestServer();
  });

  it('lets only the owning vendor fulfil their line, and only once the order is confirmed', async () => {
    const vendorA = await approvedVendor();
    const vendorB = await approvedVendor();
    const order = await placeOrder(await sellableVariant(vendorA));
    const itemId = order.items[0].id;

    expect(await fulfil(vendorA, order.id, itemId, 'packed')).toBe(400);

    await setOrderStatus(order.id, 'confirmed');
    expect(await fulfil(vendorB, order.id, itemId, 'packed')).toBe(403);

    const packed = await request(baseUrl)
      .patch(`/orders/${order.id}/items/${itemId}/fulfillment`)
      .set('Authorization', `Bearer ${vendorA}`)
      .send({ status: 'packed' })
      .expect(200);
    expect(
      (packed.body as EntityResponse<{ fulfillmentStatus: string }>).data.fulfillmentStatus,
    ).toBe('packed');

    // Fulfillment only moves forward.
    expect(await fulfil(vendorA, order.id, itemId, 'pending')).toBe(400);

    const ownPage = await request(baseUrl)
      .get('/orders/vendor')
      .set('Authorization', `Bearer ${vendorA}`)
      .expect(200);
    const ownOrders = (ownPage.body as EntityResponse<VendorOrderPage>).data.items;
    const mine = ownOrders.find((row) => row.id === order.id);
    expect(mine?.items.map((item) => item.id)).toEqual([itemId]);

    const otherPage = await request(baseUrl)
      .get('/orders/vendor')
      .set('Authorization', `Bearer ${vendorB}`)
      .expect(200);
    const otherOrders = (otherPage.body as EntityResponse<VendorOrderPage>).data.items;
    expect(otherOrders.some((row) => row.id === order.id)).toBe(false);
  });

  it('refuses fulfillment once the order is cancelled', async () => {
    const vendor = await approvedVendor();
    const order = await placeOrder(await sellableVariant(vendor));
    const itemId = order.items[0].id;

    await setOrderStatus(order.id, 'confirmed');
    await setOrderStatus(order.id, 'cancelled');

    expect(await fulfil(vendor, order.id, itemId, 'packed')).toBe(400);
  });
});
