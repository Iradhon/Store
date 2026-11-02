import assert from 'node:assert/strict'
import test from 'node:test'
import { addressSchema, cartItemsSchema } from '../src/validators/account.js'
import { fulfillmentSchema, pageSchema, productSchema } from '../src/validators/catalog.js'

const product = {
  sku: 'ITEM-01', slug: 'studio-lamp', name: 'Studio Lamp', category: 'Home', description: '',
  image_url: null, image_urls: [], price_minor: 4500000, currency: 'ZAR', inventory_quantity: 8,
  is_published: true, featured: false,
}

test('accepts valid server-owned product fields', () => {
  assert.equal(productSchema.parse(product).price_minor, 4500000)
})

test('rejects client supplied IDs and malformed product prices or stock', () => {
  assert.equal(productSchema.safeParse({ ...product, id: 'client-chosen' }).success, false)
  assert.equal(productSchema.safeParse({ ...product, price_minor: 0 }).success, false)
  assert.equal(productSchema.safeParse({ ...product, inventory_quantity: -1 }).success, false)
})

test('rejects client supplied address ownership fields', () => {
  const validAddress = {
    label: 'Home', full_name: 'A Person', phone: '123', address_line_1: '1 Main Street',
    address_line_2: null, city: 'Cape Town', state_region: null, postal_code: '8001', country: 'South Africa',
  }
  assert.equal(addressSchema.safeParse(validAddress).success, true)
  assert.equal(addressSchema.safeParse({ ...validAddress, user_id: 'someone-else' }).success, false)
})

test('fulfillment validation cannot change payment fields', () => {
  assert.equal(fulfillmentSchema.safeParse({ fulfillment_status: 'shipped' }).success, true)
  assert.equal(fulfillmentSchema.safeParse({ payment_status: 'paid' }).success, false)
  assert.equal(fulfillmentSchema.safeParse({ fulfillment_status: 'paid' }).success, false)
})

test('pagination applies bounded defaults and rejects oversized pages', () => {
  assert.deepEqual(pageSchema.parse({}), { page: 1, limit: 24, search: '', category: '', sort: 'newest' })
  assert.equal(pageSchema.safeParse({ limit: 10000 }).success, false)
})

test('cart requests accept product IDs and bounded quantities only', () => {
  const productId = '550e8400-e29b-41d4-a716-446655440000'
  assert.equal(cartItemsSchema.safeParse({ items: [{ productId, quantity: 2 }] }).success, true)
  assert.equal(cartItemsSchema.safeParse({ items: [{ productId, quantity: 100 }] }).success, false)
  assert.equal(cartItemsSchema.safeParse({ items: [{ productId, quantity: 1, price_minor: 1 }] }).success, false)
})
