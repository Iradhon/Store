import { Router, type Request } from 'express'
import { asyncHandler } from '../lib/asyncHandler.js'
import { HttpError } from '../lib/errors.js'
import { authFrom, requireAuth } from '../middleware/auth.js'
import { addressSchema, cartItemsSchema, wishlistSchema } from '../validators/account.js'
import { routeParam } from '../lib/routeParam.js'

export const accountRouter = Router()
accountRouter.use(requireAuth)

async function saveCart(request: Request, suppliedItems: Array<{ productId: string; quantity: number }>, merge: boolean) {
  const auth = authFrom(request)
  const quantities = new Map<string, number>()
  let adjustedInput = false
  if (merge) {
    const { data: existing, error } = await auth.supabase.from('cart_items').select('product_id, quantity').eq('user_id', auth.user.id)
    if (error) throw new HttpError(503, 'CART_UNAVAILABLE', 'Your saved cart could not be loaded.')
    for (const item of existing ?? []) quantities.set(item.product_id, item.quantity)
  }
  for (const item of suppliedItems) {
    const quantity = (quantities.get(item.productId) ?? 0) + item.quantity
    if (!merge && quantity > 99) throw new HttpError(400, 'INVALID_CART', 'A product quantity exceeds the allowed limit.')
    if (merge && quantity > 99) adjustedInput = true
    quantities.set(item.productId, Math.min(quantity, 99))
  }

  const productIds = [...quantities.keys()]
  const { data: products, error: productError } = productIds.length
    ? await auth.supabase.from('products').select('*').in('id', productIds).eq('is_published', true)
    : { data: [], error: null }
  if (productError) throw new HttpError(503, 'CART_CHECK_FAILED', 'Product availability could not be checked.')
  const productById = new Map((products ?? []).map((product) => [product.id, product]))
  const normalized = productIds.flatMap((productId) => {
    const product = productById.get(productId)
    const quantity = Math.min(quantities.get(productId) ?? 0, product?.inventory_quantity ?? 0, 99)
    return product && quantity > 0 ? [{ user_id: auth.user.id, product_id: productId, quantity, product }] : []
  })
  const adjusted = adjustedInput || normalized.length !== quantities.size || normalized.some((item) => item.quantity !== quantities.get(item.product_id))
  const { data: existingRows, error: existingError } = await auth.supabase.from('cart_items').select('product_id').eq('user_id', auth.user.id)
  if (existingError) throw new HttpError(503, 'CART_UNAVAILABLE', 'Your saved cart could not be updated.')
  if (normalized.length) {
    const { error } = await auth.supabase.from('cart_items').upsert(normalized.map((item) => ({ user_id: item.user_id, product_id: item.product_id, quantity: item.quantity, updated_at: new Date().toISOString() })), { onConflict: 'user_id,product_id' })
    if (error) throw new HttpError(400, 'CART_UPDATE_FAILED', 'Your cart could not be saved.')
  }
  const keepIds = new Set(normalized.map((item) => item.product_id))
  const removeIds = (existingRows ?? []).map((item) => item.product_id).filter((id) => !keepIds.has(id))
  if (removeIds.length) {
    const { error } = await auth.supabase.from('cart_items').delete().eq('user_id', auth.user.id).in('product_id', removeIds)
    if (error) throw new HttpError(400, 'CART_UPDATE_FAILED', 'Unavailable items could not be removed from your saved cart.')
  }
  return { items: normalized.map(({ product, quantity, product_id }) => ({ productId: product_id, quantity, product })), adjusted }
}

accountRouter.get('/cart', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { data: rows, error } = await auth.supabase.from('cart_items').select('product_id, quantity').eq('user_id', auth.user.id)
  if (error) throw new HttpError(503, 'CART_UNAVAILABLE', 'Your saved cart could not be loaded.')
  const ids = (rows ?? []).map((item) => item.product_id)
  const { data: products, error: productError } = ids.length
    ? await auth.supabase.from('products').select('*').in('id', ids).eq('is_published', true)
    : { data: [], error: null }
  if (productError) throw new HttpError(503, 'CART_UNAVAILABLE', 'Current cart products could not be loaded.')
  const byId = new Map((products ?? []).map((product) => [product.id, product]))
  let adjusted = false
  const items = (rows ?? []).flatMap((row) => {
    const product = byId.get(row.product_id)
    const quantity = Math.min(row.quantity, product?.inventory_quantity ?? 0, 99)
    if (!product || quantity <= 0) { adjusted = true; return [] }
    if (quantity !== row.quantity) adjusted = true
    return [{ productId: row.product_id, quantity, product }]
  })
  response.json({ items, adjusted })
}))

accountRouter.post('/cart/sync', asyncHandler(async (request, response) => {
  const input = cartItemsSchema.parse(request.body)
  response.json(await saveCart(request, input.items, true))
}))

accountRouter.put('/cart', asyncHandler(async (request, response) => {
  const input = cartItemsSchema.parse(request.body)
  response.json(await saveCart(request, input.items, false))
}))

accountRouter.delete('/cart', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { error } = await auth.supabase.from('cart_items').delete().eq('user_id', auth.user.id)
  if (error) throw new HttpError(400, 'CART_CLEAR_FAILED', 'Your saved cart could not be cleared.')
  response.status(204).end()
}))

accountRouter.delete('/cart/items/:productId', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { error } = await auth.supabase.from('cart_items').delete().eq('user_id', auth.user.id).eq('product_id', routeParam(request.params.productId, 'product ID'))
  if (error) throw new HttpError(400, 'CART_UPDATE_FAILED', 'This product could not be removed from your saved cart.')
  response.status(204).end()
}))

accountRouter.get('/addresses', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { data, error } = await auth.supabase.from('addresses').select('*').eq('user_id', auth.user.id).order('is_default', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw new HttpError(503, 'ADDRESSES_UNAVAILABLE', 'Saved addresses could not be loaded.')
  response.json({ addresses: data ?? [] })
}))

accountRouter.post('/addresses', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const input = addressSchema.parse(request.body)
  const { is_default: wantsDefault, ...values } = input
  const { data, error } = await auth.supabase.from('addresses').insert(values).select('*').single()
  if (error || !data) throw new HttpError(400, 'ADDRESS_CREATE_FAILED', 'This address could not be saved.')
  if (wantsDefault) {
    const { error: defaultError } = await auth.supabase.rpc('set_default_address', { target_address_id: data.id })
    if (defaultError) {
      await auth.supabase.from('addresses').delete().eq('id', data.id).eq('user_id', auth.user.id)
      throw new HttpError(400, 'ADDRESS_DEFAULT_FAILED', 'The address default could not be saved.')
    }
  }
  response.status(201).json({ address: data })
}))

accountRouter.put('/addresses/:id', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const input = addressSchema.parse(request.body)
  const { is_default: wantsDefault, ...values } = input
  const { data, error } = await auth.supabase.from('addresses').update(values).eq('id', routeParam(request.params.id)).eq('user_id', auth.user.id).select('*').maybeSingle()
  if (error) throw new HttpError(400, 'ADDRESS_UPDATE_FAILED', 'This address could not be updated.')
  if (!data) throw new HttpError(404, 'ADDRESS_NOT_FOUND', 'This saved address was not found.')
  if (wantsDefault) {
    const { error: defaultError } = await auth.supabase.rpc('set_default_address', { target_address_id: data.id })
    if (defaultError) throw new HttpError(400, 'ADDRESS_DEFAULT_FAILED', 'The address was saved, but its default status could not be changed.')
  }
  response.json({ address: data })
}))

accountRouter.post('/addresses/default', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const targetAddressId = request.body?.target_address_id
  if (targetAddressId !== null && typeof targetAddressId !== 'string') throw new HttpError(400, 'INVALID_ADDRESS', 'Choose a valid saved address.')
  const { error } = await auth.supabase.rpc('set_default_address', { target_address_id: targetAddressId })
  if (error) throw new HttpError(404, 'ADDRESS_DEFAULT_FAILED', 'The default address could not be changed.')
  response.status(204).end()
}))

accountRouter.delete('/addresses/:id', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { error, count } = await auth.supabase.from('addresses').delete({ count: 'exact' }).eq('id', routeParam(request.params.id)).eq('user_id', auth.user.id)
  if (error) throw new HttpError(400, 'ADDRESS_DELETE_FAILED', 'This address could not be removed.')
  if (!count) throw new HttpError(404, 'ADDRESS_NOT_FOUND', 'This saved address was not found.')
  response.status(204).end()
}))

accountRouter.get('/wishlist', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { data, error } = await auth.supabase.from('wishlist_items').select('product_id, created_at').eq('user_id', auth.user.id).order('created_at', { ascending: false })
  if (error) throw new HttpError(503, 'WISHLIST_UNAVAILABLE', 'Your wishlist could not be loaded.')
  response.json({ items: data ?? [] })
}))

accountRouter.post('/wishlist', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const input = wishlistSchema.parse(request.body)
  const { data: product } = await auth.supabase.from('products').select('id').eq('id', input.product_id).eq('is_published', true).maybeSingle()
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'This product is unavailable.')
  const { data, error } = await auth.supabase.from('wishlist_items').insert({ user_id: auth.user.id, product_id: input.product_id }).select('product_id, created_at').single()
  if (error?.code === '23505') {
    const { data: existing } = await auth.supabase.from('wishlist_items').select('product_id, created_at').eq('user_id', auth.user.id).eq('product_id', input.product_id).single()
    response.json({ item: existing })
    return
  }
  if (error || !data) throw new HttpError(400, 'WISHLIST_UPDATE_FAILED', 'This product could not be added to your wishlist.')
  response.status(201).json({ item: data })
}))

accountRouter.delete('/wishlist/:productId', asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { error } = await auth.supabase.from('wishlist_items').delete().eq('user_id', auth.user.id).eq('product_id', routeParam(request.params.productId, 'product ID'))
  if (error) throw new HttpError(400, 'WISHLIST_UPDATE_FAILED', 'This product could not be removed from your wishlist.')
  response.status(204).end()
}))
