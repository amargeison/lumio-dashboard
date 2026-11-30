// Equipment & Kit on live portals: an item's state from its count and minimum.
import test from 'node:test'
import assert from 'node:assert/strict'
import './brackenmoor.mjs'
const { kitState } = await import('../../src/lib/impact/kit.ts')

test('kit: below its minimum is running low, none left is to order, repair stays repair', () => {
  assert.equal(kitState({ quantity: 10, min_quantity: 5, status: 'in-stock' }), 'in-stock')
  assert.equal(kitState({ quantity: 5, min_quantity: 5, status: 'in-stock' }), 'running-low')
  assert.equal(kitState({ quantity: 0, min_quantity: null, status: 'in-stock' }), 'to-order')
  assert.equal(kitState({ quantity: 3, min_quantity: 10, status: 'repair' }), 'repair')
  assert.equal(kitState({ quantity: 3, min_quantity: null, status: 'to-order' }), 'to-order')
})
