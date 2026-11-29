interface SecureKeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

interface Manifest {
  version: 1;
  generation: string;
  chunks: number;
}

const maxChunkBytes = 1800;

function utf8Length(value: string): number {
  const codePoint = value.codePointAt(0);
  if (codePoint === undefined || codePoint <= 0x7f) {
    return 1;
  }
  if (codePoint <= 0x7ff) {
    return 2;
  }
  return codePoint <= 0xffff ? 3 : 4;
}

function splitIntoChunks(value: string): string[] {
  const chunks: string[] = [];
  let chunk = '';
  let chunkBytes = 0;

  for (const character of value) {
    const characterBytes = utf8Length(character);
    if (chunkBytes + characterBytes > maxChunkBytes) {
      chunks.push(chunk);
      chunk = '';
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += characterBytes;
  }

  if (chunk || chunks.length === 0) {
    chunks.push(chunk);
  }
  return chunks;
}

function parseManifest(value: string | null): Manifest | null {
  if (!value) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      parsed.version === 1 &&
      'generation' in parsed &&
      typeof parsed.generation === 'string' &&
      'chunks' in parsed &&
      typeof parsed.chunks === 'number' &&
      Number.isInteger(parsed.chunks) &&
      parsed.chunks > 0
    ) {
      return {
        version: 1,
        generation: parsed.generation,
        chunks: parsed.chunks,
      };
    }
    return null;
  } catch (error) {
    throw new Error('Secure session storage metadata is invalid.', {
      cause: error,
    });
  }
}

function chunkKey(key: string, generation: string, index: number): string {
  return `${key}__${generation}__${index}`;
}

async function removeChunks(
  store: SecureKeyValueStore,
  key: string,
  manifest: Manifest,
): Promise<void> {
  for (let index = 0; index < manifest.chunks; index += 1) {
    await store.deleteItemAsync(chunkKey(key, manifest.generation, index));
  }
}

export function createChunkedSecureStorage(store: SecureKeyValueStore) {
  return {
    async getItem(key: string): Promise<string | null> {
      const stored = await store.getItemAsync(key);
      const manifest = parseManifest(stored);
      if (!manifest) {
        return stored;
      }

      const chunks: string[] = [];
      for (let index = 0; index < manifest.chunks; index += 1) {
        const chunk = await store.getItemAsync(
          chunkKey(key, manifest.generation, index),
        );
        if (chunk === null) {
          throw new Error('Secure session storage is incomplete.');
        }
        chunks.push(chunk);
      }
      return chunks.join('');
    },

    async setItem(key: string, value: string): Promise<void> {
      const previous = parseManifest(await store.getItemAsync(key));
      const generation = `${Date.now().toString(36)}_${Math.random()
        .toString(36)
        .slice(2)}`;
      const chunks = splitIntoChunks(value);

      for (let index = 0; index < chunks.length; index += 1) {
        await store.setItemAsync(
          chunkKey(key, generation, index),
          chunks[index],
        );
      }

      const manifest: Manifest = {
        version: 1,
        generation,
        chunks: chunks.length,
      };
      await store.setItemAsync(key, JSON.stringify(manifest));

      if (previous) {
        await removeChunks(store, key, previous);
      }
    },

    async removeItem(key: string): Promise<void> {
      const manifest = parseManifest(await store.getItemAsync(key));
      await store.deleteItemAsync(key);
      if (manifest) {
        await removeChunks(store, key, manifest);
      }
    },
  };
}
