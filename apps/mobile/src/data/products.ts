import type { SQLiteDatabase } from 'expo-sqlite';

import { getAccessToken, requestApi } from './api';
import { fetchAndCommitSnapshot } from './snapshot-sync';

export type Availability = 'in_stock' | 'low_stock' | 'out_of_stock';
export type StockMovementType = 'in' | 'out';

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  location: string | null;
  unit: string;
  quantity: number;
  lowStockThreshold: number;
  updatedAt: string;
  availability: Availability;
  version: number;
  active?: boolean;
}

export interface MemberProfile {
  id: string;
  organizationId: string;
  role: 'admin' | 'member';
}

export interface ProductDraft {
  name: string;
  sku: string | null;
  description: string | null;
  location: string | null;
  unit: string;
  lowStockThreshold: number;
}

export interface StockHistoryEntry {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  actorId: string;
  actorName: string;
  type: 'in' | 'out' | 'adjustment';
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  note: string | null;
  effectiveAt: string;
}

interface InventoryResponse {
  items: Product[];
  page: {
    limit: number;
    offset: number;
    total: number;
  };
}

export async function fetchCurrentMember(
  signal?: AbortSignal,
): Promise<MemberProfile> {
  const response = await requestApi('/me', { signal });
  if (
    typeof response !== 'object' ||
    response === null ||
    !('id' in response) ||
    typeof response.id !== 'string' ||
    !('organizationId' in response) ||
    typeof response.organizationId !== 'string' ||
    !('role' in response) ||
    (response.role !== 'admin' && response.role !== 'member')
  ) {
    throw new Error('The API returned invalid membership information.');
  }
  return {
    id: response.id,
    organizationId: response.organizationId,
    role: response.role,
  };
}

function isProduct(value: unknown): value is Product {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return (
    'id' in value &&
    typeof value.id === 'string' &&
    'name' in value &&
    typeof value.name === 'string' &&
    'sku' in value &&
    (typeof value.sku === 'string' || value.sku === null) &&
    'description' in value &&
    (typeof value.description === 'string' || value.description === null) &&
    'location' in value &&
    (typeof value.location === 'string' || value.location === null) &&
    'unit' in value &&
    typeof value.unit === 'string' &&
    'quantity' in value &&
    typeof value.quantity === 'number' &&
    Number.isSafeInteger(value.quantity) &&
    value.quantity >= 0 &&
    'lowStockThreshold' in value &&
    typeof value.lowStockThreshold === 'number' &&
    Number.isSafeInteger(value.lowStockThreshold) &&
    value.lowStockThreshold >= 0 &&
    'updatedAt' in value &&
    typeof value.updatedAt === 'string' &&
    'version' in value &&
    typeof value.version === 'number' &&
    Number.isSafeInteger(value.version) &&
    value.version >= 0 &&
    'availability' in value &&
    (value.availability === 'in_stock' ||
      value.availability === 'low_stock' ||
      value.availability === 'out_of_stock')
  );
}

export async function fetchProduct(
  productId: string,
  signal?: AbortSignal,
): Promise<Product> {
  const response = await requestApi(
    `/products/${encodeURIComponent(productId)}`,
    { signal },
  );
  if (!isProduct(response)) {
    throw new Error('The API returned invalid product information.');
  }
  return response;
}

export async function createProduct(
  input: ProductDraft,
): Promise<Product> {
  const response = await requestApi('/products', {
    method: 'POST',
    body: input,
  });
  if (!isProduct(response)) {
    throw new Error('The API returned invalid product information.');
  }
  return response;
}

export async function updateProduct(
  productId: string,
  input: ProductDraft & { version: number },
): Promise<Product> {
  const response = await requestApi(
    `/products/${encodeURIComponent(productId)}`,
    { method: 'PATCH', body: input },
  );
  if (!isProduct(response)) {
    throw new Error('The API returned invalid product information.');
  }
  return response;
}

export async function deleteProduct(
  productId: string,
  version: number,
): Promise<void> {
  await requestApi(`/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    body: { version },
  });
}

export async function changeStock(
  productId: string,
  type: StockMovementType,
  quantity: number,
  note?: string,
): Promise<{ quantityBefore: number; quantityAfter: number }> {
  const idempotencyKey = `stock-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2)}`;
  const response = await requestApi('/stock-transactions', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: { productId, type, quantity, note },
  });
  if (
    typeof response !== 'object' ||
    response === null ||
    !('movement' in response) ||
    typeof response.movement !== 'object' ||
    response.movement === null ||
    !('id' in response.movement) ||
    typeof response.movement.id !== 'string' ||
    !('quantityBefore' in response.movement) ||
    typeof response.movement.quantityBefore !== 'number' ||
    !('quantityAfter' in response.movement) ||
    typeof response.movement.quantityAfter !== 'number'
  ) {
    throw new Error('The API returned an invalid stock confirmation.');
  }
  return {
    quantityBefore: response.movement.quantityBefore,
    quantityAfter: response.movement.quantityAfter,
  };
}

function isHistoryEntry(value: unknown): value is StockHistoryEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'productId' in value &&
    typeof value.productId === 'string' &&
    'productName' in value &&
    typeof value.productName === 'string' &&
    'sku' in value &&
    (typeof value.sku === 'string' || value.sku === null) &&
    'actorId' in value &&
    typeof value.actorId === 'string' &&
    'actorName' in value &&
    typeof value.actorName === 'string' &&
    'type' in value &&
    (value.type === 'in' || value.type === 'out' || value.type === 'adjustment') &&
    'quantityDelta' in value &&
    typeof value.quantityDelta === 'number' &&
    Number.isSafeInteger(value.quantityDelta) &&
    'quantityBefore' in value &&
    typeof value.quantityBefore === 'number' &&
    Number.isSafeInteger(value.quantityBefore) &&
    value.quantityBefore >= 0 &&
    'quantityAfter' in value &&
    typeof value.quantityAfter === 'number' &&
    Number.isSafeInteger(value.quantityAfter) &&
    value.quantityAfter >= 0 &&
    value.quantityBefore + value.quantityDelta === value.quantityAfter &&
    'note' in value &&
    (typeof value.note === 'string' || value.note === null) &&
    'effectiveAt' in value &&
    typeof value.effectiveAt === 'string'
  );
}

function isHistoryPage(
  value: unknown,
): value is {
  items: StockHistoryEntry[];
  page: { total: number; limit: number; offset: number };
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    Array.isArray(value.items) &&
    value.items.every(isHistoryEntry) &&
    'page' in value &&
    typeof value.page === 'object' &&
    value.page !== null &&
    'total' in value.page &&
    typeof value.page.total === 'number' &&
    Number.isSafeInteger(value.page.total) &&
    value.page.total >= 0 &&
    'limit' in value.page &&
    typeof value.page.limit === 'number' &&
    Number.isSafeInteger(value.page.limit) &&
    'offset' in value.page &&
    typeof value.page.offset === 'number' &&
    Number.isSafeInteger(value.page.offset)
  );
}

export async function fetchStockHistory(
  productId?: string,
  signal?: AbortSignal,
): Promise<StockHistoryEntry[]> {
  const query = new URLSearchParams({ limit: '100', offset: '0' });
  if (productId) {
    query.set('productId', productId);
  }
  const response = await requestApi(`/history?${query.toString()}`, { signal });
  if (
    !isHistoryPage(response) ||
    response.page.limit !== 100 ||
    response.page.offset !== 0 ||
    response.items.length > 100 ||
    (response.items.length === 0 && response.page.total > 0)
  ) {
    throw new Error('The API returned an invalid stock history response.');
  }
  return response.items;
}

export async function getCachedStockHistory(
  database: SQLiteDatabase,
  productId?: string,
): Promise<StockHistoryEntry[]> {
  const rows = productId
    ? await database.getAllAsync<StockHistoryEntry>(
        `SELECT id, product_id AS productId, product_name AS productName,
                sku, actor_id AS actorId, actor_name AS actorName, type,
                quantity_delta AS quantityDelta,
                quantity_before AS quantityBefore,
                quantity_after AS quantityAfter, note, effective_at AS effectiveAt
         FROM cached_stock_history WHERE product_id = ?
         ORDER BY effective_at DESC, id DESC`,
        productId,
      )
    : await database.getAllAsync<StockHistoryEntry>(
        `SELECT id, product_id AS productId, product_name AS productName,
                sku, actor_id AS actorId, actor_name AS actorName, type,
                quantity_delta AS quantityDelta,
                quantity_before AS quantityBefore,
                quantity_after AS quantityAfter, note, effective_at AS effectiveAt
         FROM cached_stock_history
         ORDER BY effective_at DESC, id DESC`,
      );
  return rows;
}

export async function replaceCachedStockHistory(
  database: SQLiteDatabase,
  entries: StockHistoryEntry[],
  productId?: string,
): Promise<void> {
  await database.withTransactionAsync(async () => {
    if (productId) {
      await database.runAsync(
        'DELETE FROM cached_stock_history WHERE product_id = ?',
        productId,
      );
    } else {
      await database.runAsync('DELETE FROM cached_stock_history');
    }
    for (const entry of entries) {
      await database.runAsync(
        `INSERT INTO cached_stock_history (
          id, product_id, product_name, sku, actor_id, actor_name, type,
          quantity_delta, quantity_before, quantity_after, note, effective_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id,
        entry.productId,
        entry.productName,
        entry.sku,
        entry.actorId,
        entry.actorName,
        entry.type,
        entry.quantityDelta,
        entry.quantityBefore,
        entry.quantityAfter,
        entry.note,
        entry.effectiveAt,
      );
    }
  });
}

function isInventoryResponse(value: unknown): value is InventoryResponse {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('items' in value) ||
    !Array.isArray(value.items) ||
    !('page' in value) ||
    typeof value.page !== 'object' ||
    value.page === null ||
    !('total' in value.page) ||
    typeof value.page.total !== 'number' ||
    !Number.isSafeInteger(value.page.total) ||
    value.page.total < 0 ||
    !('limit' in value.page) ||
    typeof value.page.limit !== 'number' ||
    !Number.isSafeInteger(value.page.limit) ||
    !('offset' in value.page) ||
    typeof value.page.offset !== 'number' ||
    !Number.isSafeInteger(value.page.offset)
  ) {
    return false;
  }

  return value.items.every(isProduct);
}

export interface CachedInventory {
  items: Product[];
  cachedAt: string | null;
}

export async function initializeInventoryCache(
  database: SQLiteDatabase,
): Promise<void> {
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS cached_products (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      sku TEXT,
      description TEXT,
      location TEXT,
      unit TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      low_stock_threshold INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      availability TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS cache_metadata (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cached_stock_history (
      id TEXT PRIMARY KEY NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      quantity_before INTEGER NOT NULL,
      quantity_after INTEGER NOT NULL,
      note TEXT,
      effective_at TEXT NOT NULL
    );
  `);
  const productColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(cached_products)',
  );
  if (!productColumns.some((column) => column.name === 'version')) {
    await database.execAsync(
      'ALTER TABLE cached_products ADD COLUMN version INTEGER NOT NULL DEFAULT 0',
    );
  }
}

export async function getCachedInventory(
  database: SQLiteDatabase,
  userId: string,
): Promise<CachedInventory> {
  const owner = await database.getFirstAsync<{ value: string }>(
    `SELECT value FROM cache_metadata WHERE key = 'owner_user_id'`,
  );
  if (owner?.value !== userId) {
    await clearInventoryCache(database);
    await database.runAsync(
      `INSERT INTO cache_metadata (key, value) VALUES ('owner_user_id', ?)`,
      userId,
    );
  }

  const [rows, metadata] = await Promise.all([
    database.getAllAsync<{
      id: string;
      name: string;
      sku: string | null;
      description: string | null;
      location: string | null;
      unit: string;
      quantity: number;
      low_stock_threshold: number;
      updated_at: string;
      availability: Availability;
      version: number;
    }>(
      `SELECT id, name, sku, description, location, unit, quantity,
              low_stock_threshold, updated_at, availability, version
       FROM cached_products ORDER BY name COLLATE NOCASE, id`,
    ),
    database.getFirstAsync<{ value: string }>(
      `SELECT value FROM cache_metadata WHERE key = 'inventory_refreshed_at'`,
    ),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      sku: row.sku,
      description: row.description,
      location: row.location,
      unit: row.unit,
      quantity: row.quantity,
      lowStockThreshold: row.low_stock_threshold,
      updatedAt: row.updated_at,
      availability: row.availability,
      version: row.version,
    })),
    cachedAt: metadata?.value ?? null,
  };
}

export async function replaceInventoryCache(
  database: SQLiteDatabase,
  userId: string,
  products: Product[],
): Promise<string> {
  const refreshedAt = new Date().toISOString();
  await database.withTransactionAsync(async () => {
    await database.runAsync('DELETE FROM cached_products');
    await database.runAsync(
      `INSERT INTO cache_metadata (key, value)
       VALUES ('owner_user_id', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      userId,
    );
    for (const product of products) {
      await database.runAsync(
        `INSERT INTO cached_products (
          id, name, sku, description, location, unit, quantity,
          low_stock_threshold, updated_at, availability, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        product.id,
        product.name,
        product.sku,
        product.description,
        product.location,
        product.unit,
        product.quantity,
        product.lowStockThreshold,
        product.updatedAt,
        product.availability,
        product.version,
      );
    }

    await database.runAsync(
      `INSERT INTO cache_metadata (key, value)
       VALUES ('inventory_refreshed_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      refreshedAt,
    );
  });

  return refreshedAt;
}

export async function replaceInventorySnapshot(
  database: SQLiteDatabase,
  userId: string,
  products: Product[],
  history: StockHistoryEntry[],
): Promise<string> {
  const refreshedAt = new Date().toISOString();
  await database.withTransactionAsync(async () => {
    await database.runAsync('DELETE FROM cached_products');
    await database.runAsync('DELETE FROM cached_stock_history');
    await database.runAsync(
      `INSERT INTO cache_metadata (key, value)
       VALUES ('owner_user_id', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      userId,
    );

    for (const product of products) {
      await database.runAsync(
        `INSERT INTO cached_products (
          id, name, sku, description, location, unit, quantity,
          low_stock_threshold, updated_at, availability, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        product.id,
        product.name,
        product.sku,
        product.description,
        product.location,
        product.unit,
        product.quantity,
        product.lowStockThreshold,
        product.updatedAt,
        product.availability,
        product.version,
      );
    }

    for (const entry of history) {
      await database.runAsync(
        `INSERT INTO cached_stock_history (
          id, product_id, product_name, sku, actor_id, actor_name, type,
          quantity_delta, quantity_before, quantity_after, note, effective_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entry.id,
        entry.productId,
        entry.productName,
        entry.sku,
        entry.actorId,
        entry.actorName,
        entry.type,
        entry.quantityDelta,
        entry.quantityBefore,
        entry.quantityAfter,
        entry.note,
        entry.effectiveAt,
      );
    }

    for (const key of [
      'inventory_refreshed_at',
      'history_refreshed_at',
      'last_successful_sync_at',
    ]) {
      await database.runAsync(
        `INSERT INTO cache_metadata (key, value)
         VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        key,
        refreshedAt,
      );
    }
  });
  return refreshedAt;
}

export async function getLastSuccessfulSyncAt(
  database: SQLiteDatabase,
): Promise<string | null> {
  const row = await database.getFirstAsync<{ value: string }>(
    `SELECT value FROM cache_metadata
     WHERE key IN ('last_successful_sync_at', 'inventory_refreshed_at')
     ORDER BY CASE key
       WHEN 'last_successful_sync_at' THEN 0
       ELSE 1
     END
     LIMIT 1`,
  );
  return row?.value ?? null;
}

export async function clearInventoryCache(
  database: SQLiteDatabase,
): Promise<void> {
  await database.withTransactionAsync(async () => {
    await database.runAsync('DELETE FROM cached_products');
    await database.runAsync('DELETE FROM cached_stock_history');
    await database.runAsync('DELETE FROM cache_metadata');
  });
}

export async function fetchInventory(
  apiUrl: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<Product[]> {
  const baseUrl = apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`;
  const limit = 100;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  let expectedTotal: number | null = null;
  const products: Product[] = [];

  while (offset < total) {
    const url = new URL('inventory', baseUrl);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('offset', String(offset));

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
    const body: unknown = await response.json();

    if (!response.ok) {
      const message =
        typeof body === 'object' &&
        body !== null &&
        'message' in body &&
        typeof body.message === 'string'
          ? body.message
          : `Inventory request failed (${response.status}).`;
      throw new Error(message);
    }

    if (!isInventoryResponse(body)) {
      throw new Error('The inventory service returned an invalid response.');
    }

    const page = body;
    if (
      page.page.limit !== limit ||
      page.page.offset !== offset ||
      page.items.length > limit ||
      (expectedTotal !== null && page.page.total !== expectedTotal)
    ) {
      throw new Error('The inventory service returned inconsistent pagination.');
    }
    if (page.items.length === 0 && offset < page.page.total) {
      throw new Error('The inventory service returned an incomplete page.');
    }

    products.push(...page.items);
    total = page.page.total;
    expectedTotal = page.page.total;
    offset += page.items.length;
  }

  return products;
}

export async function syncInventoryCache(
  database: SQLiteDatabase,
  signal?: AbortSignal,
): Promise<{
  items: Product[];
  history: StockHistoryEntry[];
  refreshedAt: string;
  member: MemberProfile;
}> {
  const member = await fetchCurrentMember(signal);
  const apiUrl = process.env.EXPO_PUBLIC_API_URL;
  if (!apiUrl) {
    throw new Error('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.');
  }
  const productsPromise = getAccessToken().then((accessToken) =>
    fetchInventory(apiUrl, accessToken, signal),
  );
  const snapshot = await fetchAndCommitSnapshot(
    () => productsPromise,
    () => fetchStockHistory(undefined, signal),
    async (products, history) => {
      if (signal?.aborted) {
        const error = new Error('Inventory refresh was cancelled.');
        error.name = 'AbortError';
        throw error;
      }
      const refreshedAt = await replaceInventorySnapshot(
        database,
        member.id,
        products,
        history,
      );
      return { items: products, history, refreshedAt, member };
    },
  );
  return snapshot;
}
