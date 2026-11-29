import * as Network from 'expo-network';
import { useSQLiteContext } from 'expo-sqlite';
import { AppState } from 'react-native';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import {
  getCachedInventory,
  getLastSuccessfulSyncAt,
  syncInventoryCache,
} from './products';
import type { MemberProfile, Product, StockHistoryEntry } from './products';
import {
  isNetworkAvailable,
  SyncController,
} from './sync-controller';
import type { SyncState } from './sync-controller';
import { supabase } from '../lib/supabase';

export interface InventorySyncResult {
  items: Product[];
  history: StockHistoryEntry[];
  member: MemberProfile;
  refreshedAt: string;
}

interface InventorySyncContextValue {
  state: SyncState<InventorySyncResult>;
  refresh(): Promise<void>;
}

const InventorySyncContext =
  createContext<InventorySyncContextValue | null>(null);

export function InventorySyncProvider({ children }: { children: ReactNode }) {
  const database = useSQLiteContext();
  const [controller] = useState(
    () =>
      new SyncController<InventorySyncResult>((signal) =>
        syncInventoryCache(database, signal),
      ),
  );
  const [state, setState] = useState(() => controller.getState());

  useEffect(() => controller.subscribe(setState), [controller]);

  useEffect(() => {
    let active = true;
    let userId: string | null = null;
    let sessionVersion = 0;

    async function setSession(nextUserId: string | null) {
      if (userId === nextUserId) {
        return;
      }
      userId = nextUserId;
      const currentVersion = ++sessionVersion;
      controller.setAuthenticated(false);
      if (!nextUserId) {
        return;
      }

      try {
        await getCachedInventory(database, nextUserId);
        const lastSyncedAt = await getLastSuccessfulSyncAt(database);
        if (!active || currentVersion !== sessionVersion) {
          return;
        }
        controller.setCachedTimestamp(lastSyncedAt);
        controller.setAuthenticated(true);
      } catch (error) {
        if (active && currentVersion === sessionVersion) {
          controller.setInitializationError(error);
        }
      }
    }

    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      void setSession(session?.user.id ?? null);
    });

    if (supabase) {
      void supabase.auth
        .getSession()
        .then(({ data, error }) => {
          if (error) {
            throw error;
          }
          return setSession(data.session?.user.id ?? null);
        })
        .catch((error: unknown) => {
          if (active) {
            controller.setInitializationError(error);
          }
        });
    } else {
      controller.setAuthenticated(false);
    }

    return () => {
      active = false;
      sessionVersion += 1;
      subscription?.data.subscription.unsubscribe();
    };
  }, [controller, database]);

  useEffect(() => {
    let active = true;
    const updateConnectivity = (network: Network.NetworkState) =>
      controller.setConnectivity(isNetworkAvailable(network));
    const subscription = Network.addNetworkStateListener(updateConnectivity);
    void Network.getNetworkStateAsync()
      .then((network) => {
        if (active) {
          updateConnectivity(network);
        }
      })
      .catch(() => {
        if (active) {
          controller.setConnectivity(null);
        }
      });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [controller]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        controller.getState().connectivity === 'online'
      ) {
        void controller.refreshNow();
      }
    });
    return () => subscription.remove();
  }, [controller]);

  const refresh = useCallback(() => controller.refreshNow(), [controller]);

  return (
    <InventorySyncContext.Provider value={{ state, refresh }}>
      {children}
    </InventorySyncContext.Provider>
  );
}

export function useInventorySync(): InventorySyncContextValue {
  const context = useContext(InventorySyncContext);
  if (!context) {
    throw new Error(
      'useInventorySync must be used within InventorySyncProvider.',
    );
  }
  return context;
}
