export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'failed';
export type ConnectivityStatus = 'checking' | 'online' | 'offline';

export interface SyncState<T> {
  status: SyncStatus;
  connectivity: ConnectivityStatus;
  lastSyncedAt: string | null;
  error: string | null;
  result: T | null;
}

export interface SyncResult {
  refreshedAt: string;
}

export function getSyncStatusLabel(
  status: SyncStatus,
  connectivity: ConnectivityStatus,
  hasCachedSnapshot: boolean,
): string {
  if (connectivity === 'checking') {
    return 'Checking connection';
  }
  switch (status) {
    case 'syncing':
      return hasCachedSnapshot
        ? 'Syncing · cached data remains visible'
        : 'Syncing · no cached snapshot yet';
    case 'offline':
      return hasCachedSnapshot
        ? 'Offline · showing cached data'
        : 'Offline · no cached data';
    case 'failed':
      return hasCachedSnapshot
        ? 'Sync failed · showing cached data'
        : 'Sync failed · no cached data';
    case 'synced':
      return 'Synced · latest server data';
  }
}

export function isNetworkAvailable(state: {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}): boolean | null {
  const isConnected = state.isConnected ?? null;
  const isInternetReachable = state.isInternetReachable ?? null;
  if (isConnected === false || isInternetReachable === false) {
    return false;
  }
  if (isConnected === true) {
    return true;
  }
  return null;
}

export class SyncController<T extends SyncResult> {
  private readonly listeners = new Set<(state: SyncState<T>) => void>();
  private authenticated = false;
  private connection: ConnectivityStatus = 'checking';
  private inFlight: Promise<void> | null = null;
  private activeRequest: AbortController | null = null;
  private retryAfterFlight = false;
  private state: SyncState<T> = {
    status: 'offline',
    connectivity: 'checking',
    lastSyncedAt: null,
    error: null,
    result: null,
  };

  constructor(
    private readonly refresh: (signal: AbortSignal) => Promise<T>,
    private readonly timeoutMs = 15_000,
  ) {}

  getState(): SyncState<T> {
    return this.state;
  }

  subscribe(listener: (state: SyncState<T>) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setAuthenticated(authenticated: boolean): void {
    this.authenticated = authenticated;
    if (!authenticated) {
      this.activeRequest?.abort();
      this.retryAfterFlight = false;
      this.publish({
        ...this.state,
        status:
          this.connection === 'offline' || !this.state.lastSyncedAt
            ? 'offline'
            : 'synced',
        error: null,
        result: null,
        lastSyncedAt: null,
      });
      return;
    }

    if (this.connection === 'online') {
      if (this.inFlight) {
        this.retryAfterFlight = true;
      } else {
        void this.refreshNow();
      }
    }
  }

  setCachedTimestamp(timestamp: string | null): void {
    if (this.state.result || !timestamp) {
      return;
    }
    this.publish({ ...this.state, lastSyncedAt: timestamp });
  }

  setInitializationError(error: unknown): void {
    this.publish({
      ...this.state,
      status: 'failed',
      error: errorMessage(error),
    });
  }

  setConnectivity(online: boolean | null): void {
    const previous = this.connection;
    this.connection =
      online === null ? 'checking' : online ? 'online' : 'offline';

    if (this.connection === 'offline') {
      this.activeRequest?.abort();
      this.publish({
        ...this.state,
        connectivity: this.connection,
        status: 'offline',
        error: null,
      });
      return;
    }

    this.publish({
      ...this.state,
      connectivity: this.connection,
      ...(this.connection === 'checking'
        ? {}
        : {
            status:
              this.state.status === 'offline' && this.state.lastSyncedAt
                ? 'synced'
                : this.state.status,
          }),
    });

    if (
      this.connection === 'online' &&
      previous !== 'online' &&
      this.authenticated
    ) {
      if (this.inFlight) {
        this.retryAfterFlight = true;
      } else {
        void this.refreshNow();
      }
    }
  }

  refreshNow(): Promise<void> {
    if (!this.authenticated || this.connection === 'offline') {
      return Promise.resolve();
    }
    if (this.inFlight) {
      return this.inFlight;
    }

    const controller = new AbortController();
    this.activeRequest = controller;
    let timedOut = false;
    this.publish({
      ...this.state,
      status: 'syncing',
      connectivity: this.connection,
      error: null,
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
      if (this.authenticated && this.connection !== 'offline') {
        this.publish({
          ...this.state,
          status: 'failed',
          error: 'Synchronization timed out. Your cached data is unchanged.',
        });
      }
    }, this.timeoutMs);

    const request = Promise.resolve()
      .then(() => this.refresh(controller.signal))
      .then((result) => {
        if (controller.signal.aborted) {
          if (timedOut && this.authenticated) {
            this.publish({
              ...this.state,
              status: 'failed',
              connectivity: this.connection,
              error:
                'Synchronization timed out. Your cached data is unchanged.',
            });
          }
          return;
        }
        this.publish({
          status: 'synced',
          connectivity: this.connection,
          lastSyncedAt: result.refreshedAt,
          error: null,
          result,
        });
      })
      .catch((error: unknown) => {
        if (this.connection === 'offline' || !this.authenticated) {
          return;
        }
        this.publish({
          ...this.state,
          status: 'failed',
          connectivity: this.connection,
          error: timedOut
            ? 'Synchronization timed out. Your cached data is unchanged.'
            : errorMessage(error),
        });
      })
      .finally(() => {
        clearTimeout(timeout);
        if (this.activeRequest === controller) {
          this.activeRequest = null;
        }
        this.inFlight = null;
        if (
          this.retryAfterFlight &&
          this.authenticated &&
          this.connection === 'online'
        ) {
          this.retryAfterFlight = false;
          void this.refreshNow();
        }
      });

    this.inFlight = request;
    return request;
  }

  private publish(state: SyncState<T>): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Synchronization failed.';
}
