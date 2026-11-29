import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchAndCommitSnapshot } from './snapshot-sync';

test('does not replace cached products or history when either API result fails', async () => {
  let cached = { products: ['old-product'], history: ['old-movement'] };
  let commitCount = 0;

  await assert.rejects(
    fetchAndCommitSnapshot(
      async () => ['new-product'],
      async () => {
        throw new Error('History API unavailable');
      },
      async (products, history) => {
        commitCount += 1;
        cached = { products, history };
      },
    ),
    /History API unavailable/,
  );

  assert.equal(commitCount, 0);
  assert.deepEqual(cached, {
    products: ['old-product'],
    history: ['old-movement'],
  });
});

test('commits product and history results together after both are available', async () => {
  let cached = { products: ['old-product'], history: ['old-movement'] };

  const result = await fetchAndCommitSnapshot(
    async () => ['new-product'],
    async () => ['new-movement'],
    async (products, history) => {
      cached = { products, history };
      return 'committed';
    },
  );

  assert.equal(result, 'committed');
  assert.deepEqual(cached, {
    products: ['new-product'],
    history: ['new-movement'],
  });
});
