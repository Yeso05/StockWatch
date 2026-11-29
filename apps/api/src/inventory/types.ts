export interface InventoryQuery {
  q?: string;
  limit: number;
  offset: number;
}

export interface ProductInput {
  name: string;
  sku?: string | null;
  description?: string | null;
  location?: string | null;
  unit?: string;
  lowStockThreshold?: number;
}

export interface ProductUpdate extends ProductInput {
  version: number;
}

export interface StockMovementInput {
  productId: string;
  type: 'in' | 'out';
  quantity: number;
  note?: string;
}

export interface HistoryQuery {
  productId?: string;
  limit: number;
  offset: number;
}

export interface InventoryItem {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  location: string | null;
  unit: string;
  quantity: number;
  lowStockThreshold: number;
  updatedAt: Date;
  version: number;
}

export interface ProductRecord extends InventoryItem {
  organizationId: string;
  active: boolean;
}

export interface StockMovementRecord {
  id: string;
  organizationId: string;
  productId: string;
  actorId: string;
  type: 'in' | 'out' | 'adjustment';
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  note: string | null;
  idempotencyKey: string;
  effectiveAt: Date;
}

export interface HistoryEntry {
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
  effectiveAt: Date;
}

export interface StockChangeResult {
  movement: StockMovementRecord;
  replayed: boolean;
}
