import type { ConnectivityStatus } from './sync-controller';

export type InventoryRole = 'admin' | 'member';

export function canWriteInventory(
  role: InventoryRole | null,
  connectivity: ConnectivityStatus,
): boolean {
  return role === 'admin' && connectivity === 'online';
}
