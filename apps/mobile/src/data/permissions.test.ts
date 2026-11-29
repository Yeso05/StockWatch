import assert from 'node:assert/strict';
import test from 'node:test';

import { canWriteInventory } from './permissions';

test('only online admins can submit inventory changes', () => {
  assert.equal(canWriteInventory('admin', 'online'), true);
  assert.equal(canWriteInventory('admin', 'offline'), false);
  assert.equal(canWriteInventory('admin', 'checking'), false);
  assert.equal(canWriteInventory('member', 'online'), false);
  assert.equal(canWriteInventory(null, 'online'), false);
});
