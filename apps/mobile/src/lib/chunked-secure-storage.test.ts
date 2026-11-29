import assert from 'node:assert/strict';
import test from 'node:test';

import { createChunkedSecureStorage } from './chunked-secure-storage';

function createMemoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    async getItemAsync(key: string) {
      return values.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      if (new TextEncoder().encode(value).length > 1800) {
        throw new Error('SecureStore value exceeded the platform limit.');
      }
      values.set(key, value);
    },
    async deleteItemAsync(key: string) {
      values.delete(key);
    },
  };
}

test('stores large Unicode sessions in bounded chunks and removes old chunks', async () => {
  const backend = createMemoryStore();
  const storage = createChunkedSecureStorage(backend);
  const firstValue = `${'session-token-'.repeat(500)}${'📦'.repeat(800)}`;

  await storage.setItem('auth-session', firstValue);
  assert.equal(await storage.getItem('auth-session'), firstValue);
  assert.ok(
    [...backend.values.values()].every(
      (value) => new TextEncoder().encode(value).length <= 1800,
    ),
  );

  await storage.setItem('auth-session', 'short-lived-session');
  assert.equal(await storage.getItem('auth-session'), 'short-lived-session');
  assert.equal(backend.values.size, 2);
});

test('retains the previous session when writing replacement chunks fails', async () => {
  const backend = createMemoryStore();
  const storage = createChunkedSecureStorage(backend);
  const previous = 'previous-session';
  await storage.setItem('auth-session', previous);

  const originalSetItem = backend.setItemAsync;
  backend.setItemAsync = async (key, value) => {
    if (key !== 'auth-session') {
      throw new Error('SecureStore write failed.');
    }
    await originalSetItem(key, value);
  };

  await assert.rejects(
    storage.setItem('auth-session', 'replacement-session'),
    /SecureStore write failed/,
  );
  assert.equal(await storage.getItem('auth-session'), previous);
});

test('removes the manifest and all session chunks', async () => {
  const backend = createMemoryStore();
  const storage = createChunkedSecureStorage(backend);
  await storage.setItem('auth-session', 'session-value'.repeat(500));

  await storage.removeItem('auth-session');

  assert.equal(await storage.getItem('auth-session'), null);
  assert.equal(backend.values.size, 0);
});
