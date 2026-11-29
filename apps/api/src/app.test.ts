import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildApp,
  type AppDependencies,
  type InventoryItem,
  type MemberContext,
} from './app.js';
import type {
  HistoryEntry,
  ProductRecord,
} from './inventory/types.js';

const productId = '729d5191-2db6-4a46-98b7-8cb479b22620';
const organizationId = '3ff2fba3-169e-4200-92a1-6f99a7911465';
const otherOrganizationId = '82b26fb1-5409-4178-9d65-8e08726c257d';
const sampleProduct: InventoryItem = {
  id: productId,
  name: 'Paper',
  sku: 'P-1',
  description: null,
  location: 'Shelf A',
  unit: 'box',
  quantity: 3,
  lowStockThreshold: 5,
  updatedAt: new Date('2026-11-29T00:00:00.000Z'),
  version: 0,
};

function createTestApp(
  role: MemberContext['role'] = 'member',
  memberOrganizationId = organizationId,
) {
  const calls: string[] = [];
  let currentRole = role;
  const products = new Map<string, InventoryItem>([
    [productId, { ...sampleProduct }],
  ]);
  const archived = new Set<string>();
  const history: HistoryEntry[] = [];
  const dependencies: AppDependencies = {
    verifyAccessToken: async (token) =>
      token === 'valid-token' ? 'auth-user-1' : null,
    findActiveMember: async (authUserId) =>
      authUserId === 'auth-user-1'
        ? {
            id: authUserId,
            organizationId: memberOrganizationId,
            role: currentRole,
          }
        : null,
    listInventory: async (orgId, query) => {
      calls.push(`list:${orgId}`);
      const items =
        orgId === organizationId
          ? [...products.values()].filter((item) => !archived.has(item.id))
          : [];
      return {
        items: items.slice(query.offset, query.offset + query.limit),
        total: items.length,
      };
    },
    findProduct: async (orgId, id, includeInactive = false) => {
      calls.push(`find:${orgId}:${id}`);
      const item = products.get(id);
      if (
        orgId !== organizationId ||
        !item ||
        (!includeInactive && archived.has(id))
      ) {
        return null;
      }
      return {
        ...item,
        organizationId: orgId,
        active: !archived.has(id),
      };
    },
    createProduct: async (orgId, input) => {
      calls.push(`create:${orgId}`);
      const created: InventoryItem = {
        ...sampleProduct,
        ...input,
        id: '917493d2-8b2f-4dcb-b00a-a577d2fdd39b',
        quantity: 0,
        sku: input.sku ?? null,
        description: input.description ?? null,
        location: input.location ?? null,
        lowStockThreshold: input.lowStockThreshold ?? 0,
        updatedAt: new Date(),
        version: 0,
      };
      products.set(created.id, created);
      return {
        ...created,
        organizationId: orgId,
        active: true,
      } satisfies ProductRecord;
    },
    updateProduct: async (orgId, id, input) => {
      calls.push(`update:${orgId}:${id}`);
      const current = products.get(id);
      if (
        orgId !== organizationId ||
        !current ||
        archived.has(id) ||
        current.version !== input.version
      ) {
        return null;
      }
      const updated = {
        ...current,
        ...input,
        version: current.version + 1,
        updatedAt: new Date(),
      };
      products.set(id, updated);
      return {
        ...updated,
        organizationId: orgId,
        active: true,
      } satisfies ProductRecord;
    },
    archiveProduct: async (orgId, id, version) => {
      calls.push(`archive:${orgId}:${id}`);
      const current = products.get(id);
      if (
        orgId !== organizationId ||
        !current ||
        current.version !== version ||
        archived.has(id)
      ) {
        return false;
      }
      archived.add(id);
      return true;
    },
    changeStock: async (orgId, actorId, idempotencyKey, input) => {
      calls.push(`stock:${orgId}:${actorId}`);
      const current = products.get(input.productId);
      if (orgId !== organizationId || !current || archived.has(input.productId)) {
        throw new Error('not found');
      }
      const delta = input.type === 'in' ? input.quantity : -input.quantity;
      if (current.quantity + delta < 0) {
        throw new Error('insufficient stock');
      }
      const quantityAfter = current.quantity + delta;
      const movement = {
        id: `movement-${history.length + 1}`,
        organizationId: orgId,
        productId: input.productId,
        actorId,
        type: input.type,
        quantityDelta: delta,
        quantityBefore: current.quantity,
        quantityAfter,
        note: input.note ?? null,
        idempotencyKey,
        effectiveAt: new Date(),
      };
      products.set(input.productId, {
        ...current,
        quantity: quantityAfter,
        version: current.version + 1,
      });
      history.unshift({
        ...movement,
        productName: current.name,
        sku: current.sku,
        actorName: 'Team member',
      });
      return { movement, replayed: false };
    },
    listHistory: async (orgId, query) => {
      calls.push(`history:${orgId}`);
      const entries =
        orgId === organizationId
          ? history.filter(
              (entry) =>
                !query.productId || entry.productId === query.productId,
            )
          : [];
      return {
        items: entries.slice(query.offset, query.offset + query.limit),
        total: entries.length,
      };
    },
  };
  return {
    app: buildApp(dependencies),
    calls,
    setRole(nextRole: MemberContext['role']) {
      currentRole = nextRole;
    },
  };
}

function authHeaders() {
  return { authorization: 'Bearer valid-token' };
}

test('health endpoint is public', async () => {
  const { app } = createTestApp();
  const response = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
  await app.close();
});

test('inventory requires a valid bearer token and active membership', async () => {
  const { app } = createTestApp();
  const missing = await app.inject({ method: 'GET', url: '/inventory' });
  const invalid = await app.inject({
    method: 'GET',
    url: '/inventory',
    headers: { authorization: 'Bearer invalid-token' },
  });
  assert.equal(missing.statusCode, 401);
  assert.equal(invalid.statusCode, 401);
  await app.close();
});

test('members read only products in their own organization', async () => {
  const { app, calls } = createTestApp();
  const response = await app.inject({
    method: 'GET',
    url: '/inventory?q=paper&limit=10&offset=0',
    headers: authHeaders(),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().items[0].availability, 'low_stock');
  assert.deepEqual(calls, [`list:${organizationId}`]);
  await app.close();
});

test('non-admin users cannot add or change products or stock through the API', async () => {
  const { app, calls } = createTestApp();
  const product = await app.inject({
    method: 'POST',
    url: '/products',
    headers: authHeaders(),
    payload: { name: 'New item' },
  });
  const update = await app.inject({
    method: 'PATCH',
    url: `/products/${productId}`,
    headers: authHeaders(),
    payload: { version: 0, name: 'Changed item' },
  });
  const stock = await app.inject({
    method: 'POST',
    url: '/stock-transactions',
    headers: { ...authHeaders(), 'idempotency-key': 'member-stock-key-1' },
    payload: { productId, type: 'in', quantity: 3 },
  });
  const deletion = await app.inject({
    method: 'DELETE',
    url: `/products/${productId}`,
    headers: authHeaders(),
    payload: { version: 0 },
  });

  for (const response of [product, update, stock, deletion]) {
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, 'admin_required');
  }
  assert.deepEqual(calls, []);
  await app.close();
});

test('admins can create, edit, adjust stock and soft-delete products', async () => {
  const { app, calls } = createTestApp('admin');
  const created = await app.inject({
    method: 'POST',
    url: '/products',
    headers: authHeaders(),
    payload: { name: '  Gloves ', sku: 'G-1', unit: 'pair' },
  });
  assert.equal(created.statusCode, 201);

  const updated = await app.inject({
    method: 'PATCH',
    url: `/products/${productId}`,
    headers: authHeaders(),
    payload: { version: 0, name: 'Paper towels' },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().version, 1);

  const movement = await app.inject({
    method: 'POST',
    url: '/stock-transactions',
    headers: { ...authHeaders(), 'idempotency-key': 'admin-stock-key-01' },
    payload: { productId, type: 'in', quantity: 4, note: 'Restock' },
  });
  assert.equal(movement.statusCode, 201);
  assert.equal(movement.json().movement.quantityBefore, 3);
  assert.equal(movement.json().movement.quantityAfter, 7);

  const deletion = await app.inject({
    method: 'DELETE',
    url: `/products/${productId}`,
    headers: authHeaders(),
    payload: { version: 2 },
  });
  assert.equal(deletion.statusCode, 204);
  assert.deepEqual(calls, [
    `create:${organizationId}`,
    `update:${organizationId}:${productId}`,
    `stock:${organizationId}:auth-user-1`,
    `archive:${organizationId}:${productId}`,
  ]);
  await app.close();
});

test('members can view stock history', async () => {
  const { app, setRole } = createTestApp('admin');
  await app.inject({
    method: 'POST',
    url: '/stock-transactions',
    headers: { ...authHeaders(), 'idempotency-key': 'history-seed-key-1' },
    payload: { productId, type: 'in', quantity: 4 },
  });
  setRole('member');

  const response = await app.inject({
    method: 'GET',
    url: `/history?productId=${productId}`,
    headers: authHeaders(),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().items.length, 1);
  assert.equal(response.json().items[0].quantityAfter, 7);
  await app.close();
});

test('inventory and history queries are organization-scoped', async () => {
  const { app, calls } = createTestApp('member', otherOrganizationId);
  const inventory = await app.inject({
    method: 'GET',
    url: '/inventory',
    headers: authHeaders(),
  });
  const history = await app.inject({
    method: 'GET',
    url: '/history',
    headers: authHeaders(),
  });
  const product = await app.inject({
    method: 'GET',
    url: `/products/${productId}`,
    headers: authHeaders(),
  });

  assert.deepEqual(inventory.json().items, []);
  assert.deepEqual(history.json().items, []);
  assert.equal(product.statusCode, 404);
  assert.deepEqual(calls, [
    `list:${otherOrganizationId}`,
    `history:${otherOrganizationId}`,
    `find:${otherOrganizationId}:${productId}`,
  ]);
  await app.close();
});

test('stock requests require idempotency keys and positive quantities', async () => {
  const { app, calls } = createTestApp('admin');
  const missingKey = await app.inject({
    method: 'POST',
    url: '/stock-transactions',
    headers: authHeaders(),
    payload: { productId, type: 'in', quantity: 1 },
  });
  const invalidQuantity = await app.inject({
    method: 'POST',
    url: '/stock-transactions',
    headers: { ...authHeaders(), 'idempotency-key': 'admin-stock-key-02' },
    payload: { productId, type: 'in', quantity: 0 },
  });
  assert.equal(missingKey.statusCode, 400);
  assert.equal(invalidQuantity.statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('inventory validates bounded pagination before reading data', async () => {
  const { app, calls } = createTestApp();
  const response = await app.inject({
    method: 'GET',
    url: '/inventory?limit=101',
    headers: authHeaders(),
  });
  assert.equal(response.statusCode, 400);
  assert.equal(calls.length, 0);
  await app.close();
});
