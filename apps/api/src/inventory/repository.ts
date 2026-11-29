import { and, asc, count, desc, eq, ilike, or, sql } from 'drizzle-orm';

import { ApiError } from '../errors.js';
import { db } from '../db/client.js';
import { products, stockTransactions, users } from '../db/schema.js';
import type {
  HistoryEntry,
  HistoryQuery,
  InventoryQuery,
  ProductInput,
  ProductRecord,
  ProductUpdate,
  StockChangeResult,
  StockMovementInput,
} from './types.js';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}

function normalizeProduct(input: ProductInput) {
  const name = input.name.trim();
  if (!name) {
    throw new ApiError(400, 'invalid_product', 'Product name is required.');
  }

  return {
    name,
    sku: input.sku?.trim() || null,
    description: input.description?.trim() || null,
    location: input.location?.trim() || null,
    unit: input.unit?.trim() || 'unit',
    lowStockThreshold: input.lowStockThreshold ?? 0,
  };
}

export async function findActiveMember(authUserId: string) {
  const [member] = await db
    .select({
      id: users.id,
      organizationId: users.organizationId,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.id, authUserId), eq(users.active, true)))
    .limit(1);

  return member ?? null;
}

export async function listInventory(
  organizationId: string,
  query: InventoryQuery,
) {
  const search = query.q?.trim();
  const searchFilter = search
    ? or(
        ilike(products.name, `%${search}%`),
        ilike(products.sku, `%${search}%`),
      )
    : undefined;
  const filters = searchFilter
    ? and(
        eq(products.organizationId, organizationId),
        eq(products.active, true),
        searchFilter,
      )
    : and(
        eq(products.organizationId, organizationId),
        eq(products.active, true),
      );

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        description: products.description,
        location: products.location,
        unit: products.unit,
        quantity: products.quantity,
        lowStockThreshold: products.lowStockThreshold,
        updatedAt: products.updatedAt,
        version: products.version,
      })
      .from(products)
      .where(filters)
      .orderBy(asc(products.name), asc(products.id))
      .limit(query.limit)
      .offset(query.offset),
    db.select({ total: count() }).from(products).where(filters),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}

export async function findProduct(
  organizationId: string,
  productId: string,
  includeInactive = false,
): Promise<ProductRecord | null> {
  const [product] = await db
    .select({
      id: products.id,
      organizationId: products.organizationId,
      name: products.name,
      sku: products.sku,
      description: products.description,
      location: products.location,
      unit: products.unit,
      quantity: products.quantity,
      lowStockThreshold: products.lowStockThreshold,
      active: products.active,
      version: products.version,
      updatedAt: products.updatedAt,
    })
    .from(products)
    .where(
      and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId),
        includeInactive ? undefined : eq(products.active, true),
      ),
    )
    .limit(1);

  return product ?? null;
}

export async function createProduct(
  organizationId: string,
  input: ProductInput,
): Promise<ProductRecord> {
  const values = normalizeProduct(input);
  try {
    const [product] = await db
      .insert(products)
      .values({ ...values, organizationId })
      .returning();
    return product;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(
        409,
        'duplicate_sku',
        'A product with this SKU already exists in your organization.',
      );
    }
    throw error;
  }
}

export async function updateProduct(
  organizationId: string,
  productId: string,
  input: ProductUpdate,
): Promise<ProductRecord | null> {
  const { version, ...changes } = input;
  const values = normalizeProductUpdate(changes);
  if (Object.keys(values).length === 0) {
    throw new ApiError(
      400,
      'empty_update',
      'At least one product field must be provided.',
    );
  }

  try {
    const [product] = await db
      .update(products)
      .set({
        ...values,
        version: sql`${products.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(products.id, productId),
          eq(products.organizationId, organizationId),
          eq(products.active, true),
          eq(products.version, version),
        ),
      )
      .returning();

    if (product) {
      return product;
    }

    const current = await findProduct(organizationId, productId);
    if (!current) {
      return null;
    }
    throw new ApiError(
      409,
      'stale_product',
      'This product changed since it was loaded. Refresh and try again.',
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(
        409,
        'duplicate_sku',
        'A product with this SKU already exists in your organization.',
      );
    }
    throw error;
  }
}

function normalizeProductUpdate(input: ProductInput) {
  const values: Partial<ReturnType<typeof normalizeProduct>> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw new ApiError(400, 'invalid_product', 'Product name is required.');
    }
    values.name = name;
  }
  if (input.sku !== undefined) {
    values.sku = input.sku?.trim() || null;
  }
  if (input.description !== undefined) {
    values.description = input.description?.trim() || null;
  }
  if (input.location !== undefined) {
    values.location = input.location?.trim() || null;
  }
  if (input.unit !== undefined) {
    const unit = input.unit.trim();
    if (!unit) {
      throw new ApiError(400, 'invalid_product', 'Product unit is required.');
    }
    values.unit = unit;
  }
  if (input.lowStockThreshold !== undefined) {
    values.lowStockThreshold = input.lowStockThreshold;
  }
  return values;
}

export async function archiveProduct(
  organizationId: string,
  productId: string,
  version: number,
) {
  const [product] = await db
    .update(products)
    .set({
      active: false,
      version: sql`${products.version} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId),
        eq(products.active, true),
        eq(products.version, version),
      ),
    )
    .returning({ id: products.id });

  if (product) {
    return true;
  }

  const current = await findProduct(organizationId, productId);
  if (!current) {
    return false;
  }
  throw new ApiError(
    409,
    'stale_product',
    'This product changed since it was loaded. Refresh and try again.',
  );
}

export async function changeStock(
  organizationId: string,
  actorId: string,
  idempotencyKey: string,
  input: StockMovementInput,
): Promise<StockChangeResult> {
  return db.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`,
    );

    const [previousRequest] = await transaction
      .select()
      .from(stockTransactions)
      .where(eq(stockTransactions.idempotencyKey, idempotencyKey))
      .limit(1);

    const quantityDelta = input.type === 'in' ? input.quantity : -input.quantity;
    if (previousRequest) {
      const matches =
        previousRequest.organizationId === organizationId &&
        previousRequest.actorId === actorId &&
        previousRequest.productId === input.productId &&
        previousRequest.type === input.type &&
        previousRequest.quantityDelta === quantityDelta &&
        previousRequest.note === (input.note?.trim() || null);
      if (!matches) {
        throw new ApiError(
          409,
          'idempotency_key_reused',
          'This idempotency key was already used for a different stock request.',
        );
      }
      return { movement: previousRequest, replayed: true };
    }

    const [product] = await transaction
      .select({
        id: products.id,
        quantity: products.quantity,
        version: products.version,
      })
      .from(products)
      .where(
        and(
          eq(products.id, input.productId),
          eq(products.organizationId, organizationId),
          eq(products.active, true),
        ),
      )
      .for('update')
      .limit(1);

    if (!product) {
      throw new ApiError(404, 'product_not_found', 'Product was not found.');
    }

    const quantityAfter = product.quantity + quantityDelta;
    if (quantityAfter < 0) {
      throw new ApiError(
        409,
        'insufficient_stock',
        'Stock cannot be reduced below zero.',
      );
    }

    const [updated] = await transaction
      .update(products)
      .set({
        quantity: quantityAfter,
        version: sql`${products.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(products.id, product.id),
          eq(products.organizationId, organizationId),
          eq(products.version, product.version),
        ),
      )
      .returning({ quantity: products.quantity });

    if (!updated) {
      throw new ApiError(
        409,
        'concurrent_stock_update',
        'Stock changed concurrently. Refresh and retry the operation.',
      );
    }

    const [movement] = await transaction
      .insert(stockTransactions)
      .values({
        organizationId,
        productId: product.id,
        actorId,
        type: input.type,
        quantityDelta,
        quantityBefore: product.quantity,
        quantityAfter: updated.quantity,
        note: input.note?.trim() || null,
        idempotencyKey,
      })
      .returning();

    return { movement, replayed: false };
  });
}

export async function listHistory(
  organizationId: string,
  query: HistoryQuery,
): Promise<{ items: HistoryEntry[]; total: number }> {
  const filters = query.productId
    ? and(
        eq(stockTransactions.organizationId, organizationId),
        eq(stockTransactions.productId, query.productId),
      )
    : eq(stockTransactions.organizationId, organizationId);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: stockTransactions.id,
        productId: stockTransactions.productId,
        productName: products.name,
        sku: products.sku,
        actorId: stockTransactions.actorId,
        actorName: users.name,
        type: stockTransactions.type,
        quantityDelta: stockTransactions.quantityDelta,
        quantityBefore: stockTransactions.quantityBefore,
        quantityAfter: stockTransactions.quantityAfter,
        note: stockTransactions.note,
        effectiveAt: stockTransactions.effectiveAt,
      })
      .from(stockTransactions)
      .innerJoin(
        products,
        and(
          eq(products.id, stockTransactions.productId),
          eq(products.organizationId, stockTransactions.organizationId),
        ),
      )
      .innerJoin(
        users,
        and(
          eq(users.id, stockTransactions.actorId),
          eq(users.organizationId, stockTransactions.organizationId),
        ),
      )
      .where(filters)
      .orderBy(desc(stockTransactions.effectiveAt), desc(stockTransactions.id))
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ total: count() })
      .from(stockTransactions)
      .where(filters),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}
