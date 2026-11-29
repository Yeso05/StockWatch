import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).defaultNow().notNull();

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    email: text('email').notNull(),
    role: text('role').$type<'admin' | 'member'>().notNull().default('member'),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (table) => [
    unique('users_organization_email_unique').on(table.organizationId, table.email),
    unique('users_organization_id_unique').on(table.organizationId, table.id),
    check('users_role_check', sql`${table.role} in ('admin', 'member')`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    sku: text('sku'),
    description: text('description'),
    location: text('location'),
    unit: text('unit').notNull().default('unit'),
    quantity: integer('quantity').notNull().default(0),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(0),
    active: boolean('active').notNull().default(true),
    version: integer('version').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('products_organization_sku_unique').on(table.organizationId, table.sku),
    unique('products_organization_id_unique').on(table.organizationId, table.id),
    check('products_quantity_nonnegative_check', sql`${table.quantity} >= 0`),
    check(
      'products_threshold_nonnegative_check',
      sql`${table.lowStockThreshold} >= 0`,
    ),
  ],
);

export const stockMovementType = pgEnum('stock_movement_type', [
  'in',
  'out',
  'adjustment',
]);

export const stockTransactions = pgTable('stock_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  actorId: uuid('actor_id')
    .notNull()
    .references(() => users.id),
  type: stockMovementType('type').notNull(),
  quantityDelta: integer('quantity_delta').notNull(),
  quantityBefore: integer('quantity_before').notNull(),
  quantityAfter: integer('quantity_after').notNull(),
  reason: text('reason'),
  note: text('note'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  effectiveAt: timestamp('effective_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({
    name: 'stock_transactions_organization_product_fk',
    columns: [table.organizationId, table.productId],
    foreignColumns: [products.organizationId, products.id],
  }),
  foreignKey({
    name: 'stock_transactions_organization_actor_fk',
    columns: [table.organizationId, table.actorId],
    foreignColumns: [users.organizationId, users.id],
  }),
  check(
    'stock_transactions_balance_check',
    sql`${table.quantityBefore} + ${table.quantityDelta} = ${table.quantityAfter} and ${table.quantityAfter} >= 0`,
  ),
  check(
    'stock_transactions_delta_nonzero_check',
    sql`${table.quantityDelta} <> 0`,
  ),
]);
