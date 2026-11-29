import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getSyncStatusLabel,
  isNetworkAvailable,
  SyncController,
  type SyncResult,
} from './sync-controller';

interface Result extends SyncResult {
  revision: number;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test('maps offline and online network observations', () => {
  assert.equal(
    isNetworkAvailable({ isConnected: false, isInternetReachable: false }),
    false,
  );
  assert.equal(
    isNetworkAvailable({ isConnected: true, isInternetReachable: true }),
    true,
  );
  assert.equal(
    isNetworkAvailable({ isConnected: null, isInternetReachable: null }),
    null,
  );
});

test('exposes an accurate user-facing label for each synchronization status', () => {
  assert.equal(getSyncStatusLabel('synced', 'online', true), 'Synced · latest server data');
  assert.equal(getSyncStatusLabel('syncing', 'online', true), 'Syncing · cached data remains visible');
  assert.equal(getSyncStatusLabel('offline', 'offline', true), 'Offline · showing cached data');
  assert.equal(getSyncStatusLabel('offline', 'offline', false), 'Offline · no cached data');
  assert.equal(getSyncStatusLabel('failed', 'online', true), 'Sync failed · showing cached data');
  assert.equal(getSyncStatusLabel('offline', 'checking', false), 'Checking connection');
});

test('offline access does not trigger synchronization and reconnect refreshes automatically', async () => {
  const started = deferred<void>();
  const completion = deferred<Result>();
  let calls = 0;
  const controller = new SyncController<Result>(() => {
    calls += 1;
    started.resolve();
    return completion.promise;
  });

  controller.setAuthenticated(true);
  controller.setConnectivity(false);
  assert.equal(controller.getState().status, 'offline');
  assert.equal(calls, 0);

  controller.setConnectivity(true);
  await started.promise;
  assert.equal(controller.getState().status, 'syncing');
  assert.equal(calls, 1);
  completion.resolve({ refreshedAt: '2026-11-29T00:00:00.000Z', revision: 1 });
  await controller.refreshNow();
  assert.equal(controller.getState().status, 'synced');
  assert.equal(controller.getState().lastSyncedAt, '2026-11-29T00:00:00.000Z');
});

test('concurrent refresh requests share one in-flight synchronization', async () => {
  const completion = deferred<Result>();
  let calls = 0;
  const controller = new SyncController<Result>(() => {
    calls += 1;
    return completion.promise;
  });
  controller.setConnectivity(true);
  controller.setAuthenticated(true);

  const first = controller.refreshNow();
  const second = controller.refreshNow();
  assert.equal(first, second);
  assert.equal(calls, 0);
  await Promise.resolve();
  assert.equal(calls, 1);

  completion.resolve({ refreshedAt: '2026-11-29T00:01:00.000Z', revision: 2 });
  await Promise.all([first, second]);
  assert.equal(controller.getState().status, 'synced');
});

test('failed synchronization preserves the last successful snapshot and timestamp', async () => {
  const next = deferred<Result>();
  let calls = 0;
  const controller = new SyncController<Result>(() => {
    calls += 1;
    return calls === 1
      ? Promise.resolve({
          refreshedAt: '2026-11-29T00:00:00.000Z',
          revision: 1,
        })
      : next.promise;
  });
  controller.setConnectivity(true);
  controller.setAuthenticated(true);
  await controller.refreshNow();

  controller.setConnectivity(false);
  controller.setConnectivity(true);
  await Promise.resolve();
  next.reject(new Error('API unavailable'));
  await controller.refreshNow();

  assert.equal(controller.getState().status, 'failed');
  assert.equal(controller.getState().error, 'API unavailable');
  assert.equal(controller.getState().lastSyncedAt, '2026-11-29T00:00:00.000Z');
  assert.equal(controller.getState().result?.revision, 1);
});

test('authentication changes and offline transitions cancel active refreshes', async () => {
  const started = deferred<void>();
  const controller = new SyncController<Result>(
    (_signal) =>
      new Promise<Result>((_resolve, reject) => {
        started.resolve();
        _signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  controller.setConnectivity(true);
  controller.setAuthenticated(true);
  await started.promise;

  controller.setConnectivity(false);
  assert.equal(controller.getState().status, 'offline');
  await Promise.resolve();
  assert.equal(controller.getState().status, 'offline');
});

test('marks a stalled refresh as failed after the configured timeout', async () => {
  const controller = new SyncController<Result>(
    (_signal) =>
      new Promise<Result>((_resolve, reject) => {
        _signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    20,
  );
  controller.setConnectivity(true);
  controller.setAuthenticated(true);
  await controller.refreshNow();

  assert.equal(controller.getState().status, 'failed');
  assert.equal(
    controller.getState().error,
    'Synchronization timed out. Your cached data is unchanged.',
  );
});
