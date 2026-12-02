import { Router } from 'express'
import multer from 'multer'
import { randomUUID } from 'node:crypto'
import { asyncHandler } from '../lib/asyncHandler.js'
import { HttpError } from '../lib/errors.js'
import { createPublicClient } from '../lib/supabase.js'
import { requireAdmin, requireAuth, authFrom } from '../middleware/auth.js'
import { cartValidationSchema, categorySchema, pageSchema, productSchema } from '../validators/catalog.js'
import { routeParam } from '../lib/routeParam.js'

export const catalogRouter = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } })

catalogRouter.get('/products', asyncHandler(async (request, response) => {
  const query = pageSchema.parse(request.query)
  const client = createPublicClient()
  let products = client.from('products').select('*', { count: 'exact' }).eq('is_published', true)
  if (query.search) {
    const term = query.search.replace(/[^a-z0-9 -]/gi, '')
    if (term) products = products.or(`name.ilike.%${term}%,category.ilike.%${term}%`)
  }
  if (query.category) products = products.eq('category', query.category)
  if (query.sort === 'price-ascending') products = products.order('price_minor', { ascending: true })
  else if (query.sort === 'price-descending') products = products.order('price_minor', { ascending: false })
  else products = products.order('created_at', { ascending: false })
  const from = (query.page - 1) * query.limit
  const { data, error, count } = await products.range(from, from + query.limit - 1)
  if (error) throw new HttpError(503, 'CATALOG_UNAVAILABLE', 'The product catalog could not be loaded.')
  response.json({ products: data ?? [], page: query.page, limit: query.limit, total: count ?? 0 })
}))

catalogRouter.get('/products/featured', asyncHandler(async (_request, response) => {
  const client = createPublicClient()
  const { data: featured, error: featuredError } = await client.from('products')
    .select('*')
    .eq('is_published', true)
    .eq('featured', true)
    .order('created_at', { ascending: false })
    .limit(4)

  if (featuredError) throw new HttpError(503, 'CATALOG_UNAVAILABLE', 'Featured products could not be loaded.')
  if ((featured ?? []).length === 4) {
    response.json({ products: featured })
    return
  }

  // Keep the home page useful before products have been explicitly featured,
  // and fill any gaps when fewer than four featured products are available.
  const { data: latest, error: latestError } = await client.from('products')
    .select('*')
    .eq('is_published', true)
    .order('created_at', { ascending: false })
    .limit(4)

  if (latestError) throw new HttpError(503, 'CATALOG_UNAVAILABLE', 'Products could not be loaded.')
  const featuredIds = new Set((featured ?? []).map((product) => product.id))
  const products = [...(featured ?? []), ...(latest ?? []).filter((product) => !featuredIds.has(product.id))].slice(0, 4)
  response.json({ products })
}))

catalogRouter.get('/products/:id', asyncHandler(async (request, response) => {
  const { data, error } = await createPublicClient().from('products').select('*').eq('id', routeParam(request.params.id)).eq('is_published', true).maybeSingle()
  if (error) throw new HttpError(503, 'CATALOG_UNAVAILABLE', 'The product could not be loaded.')
  if (!data) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'This product is unavailable.')
  response.json({ product: data })
}))

catalogRouter.get('/categories', asyncHandler(async (_request, response) => {
  const { data, error } = await createPublicClient().from('categories').select('*').order('name')
  if (error) throw new HttpError(503, 'CATEGORIES_UNAVAILABLE', 'Categories could not be loaded.')
  response.json({ categories: data ?? [] })
}))

catalogRouter.post('/cart/validate', asyncHandler(async (request, response) => {
  const parsed = cartValidationSchema.parse(request.body).items
  const quantities = new Map<string, number>()
  for (const item of parsed) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity)
  if ([...quantities.values()].some((quantity) => quantity > 99)) throw new HttpError(400, 'INVALID_CART', 'A product quantity exceeds the allowed limit.')
  const normalized = [...quantities].map(([id, quantity]) => ({ id, quantity }))
  const ids = normalized.map((item) => item.id)
  const { data, error } = ids.length ? await createPublicClient().from('products').select('*').in('id', ids) : { data: [], error: null }
  if (error) throw new HttpError(503, 'CART_CHECK_FAILED', 'Product availability could not be checked.')
  const byId = new Map((data ?? []).map((product) => [product.id, product]))
  let adjusted = false
  const checkedItems = normalized.flatMap((item) => {
    const product = byId.get(item.id)
    const quantity = Math.min(item.quantity, product?.inventory_quantity ?? 0, 99)
    if (!product?.is_published || quantity <= 0) {
      adjusted = true
      return []
    }
    if (quantity !== item.quantity) adjusted = true
    return [{ productId: item.id, quantity, product }]
  })
  response.json({ items: checkedItems, adjusted })
}))

catalogRouter.get('/admin/products', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const query = pageSchema.parse(request.query)
  let q = authFrom(request).supabase.from('products').select('*', { count: 'exact' })
  if (query.search) {
    const term = query.search.replace(/[^a-z0-9 -]/gi, '')
    if (term) q = q.or(`name.ilike.%${term}%,sku.ilike.%${term}%`)
  }
  if (query.category) q = q.eq('category', query.category)
  const { data, error, count } = await q.order('created_at', { ascending: false }).range((query.page - 1) * query.limit, query.page * query.limit - 1)
  if (error) throw new HttpError(503, 'PRODUCTS_UNAVAILABLE', 'Products could not be loaded.')
  response.json({ products: data ?? [], page: query.page, limit: query.limit, total: count ?? 0 })
}))

catalogRouter.post('/admin/products', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = productSchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('products').insert(input).select('*').single()
  if (error) throw new HttpError(error.code === '23505' ? 409 : 400, error.code === '23505' ? 'PRODUCT_EXISTS' : 'PRODUCT_CREATE_FAILED', error.code === '23505' ? 'A product with that SKU or slug already exists.' : 'The product could not be saved. Check the category and fields.')
  response.status(201).json({ product: data })
}))

catalogRouter.put('/admin/products/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = productSchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('products').update(input).eq('id', routeParam(request.params.id)).select('*').maybeSingle()
  if (error) throw new HttpError(error.code === '23505' ? 409 : 400, error.code === '23505' ? 'PRODUCT_EXISTS' : 'PRODUCT_UPDATE_FAILED', 'The product could not be updated.')
  if (!data) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'The product no longer exists.')
  response.json({ product: data })
}))

catalogRouter.delete('/admin/products/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const { error, count } = await authFrom(request).supabase.from('products').delete({ count: 'exact' }).eq('id', routeParam(request.params.id))
  if (error) throw new HttpError(400, 'PRODUCT_DELETE_FAILED', 'The product could not be deleted.')
  if (!count) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'The product no longer exists.')
  response.status(204).end()
}))

catalogRouter.post('/admin/product-images', requireAuth, requireAdmin, upload.single('image'), asyncHandler(async (request, response) => {
  const file = request.file
  if (!file) throw new HttpError(400, 'IMAGE_REQUIRED', 'Choose an image to upload.')
  const signatures: Record<string, number[]> = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] }
  const signature = signatures[file.mimetype]
  const validHeader = Boolean(signature && signature.every((byte, index) => file.buffer[index] === byte))
  const validWebp = file.mimetype !== 'image/webp' || file.buffer.toString('ascii', 8, 12) === 'WEBP'
  if (!validHeader || !validWebp) throw new HttpError(415, 'INVALID_IMAGE', 'Upload a valid JPG, PNG, or WebP image.')
  const extension = file.mimetype === 'image/jpeg' ? 'jpg' : file.mimetype.split('/')[1]
  const path = `${authFrom(request).user.id}/${randomUUID()}.${extension}`
  const { data, error } = await authFrom(request).supabase.storage.from('product-images').upload(path, file.buffer, { contentType: file.mimetype, upsert: false })
  if (error || !data) throw new HttpError(400, 'IMAGE_UPLOAD_FAILED', 'The image could not be uploaded.')
  const { data: publicUrl } = authFrom(request).supabase.storage.from('product-images').getPublicUrl(data.path)
  response.status(201).json({ imageUrl: publicUrl.publicUrl, storagePath: data.path })
}))

catalogRouter.delete('/admin/product-images', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const path = request.body?.path
  if (typeof path !== 'string' || !path.startsWith(`${authFrom(request).user.id}/`) || path.includes('..')) throw new HttpError(400, 'INVALID_IMAGE_PATH', 'The image path is invalid.')
  const { error } = await authFrom(request).supabase.storage.from('product-images').remove([path])
  if (error) throw new HttpError(400, 'IMAGE_DELETE_FAILED', 'The uploaded image could not be removed.')
  response.status(204).end()
}))

catalogRouter.get('/admin/categories', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const { data, error } = await authFrom(request).supabase.from('categories').select('*').order('name')
  if (error) throw new HttpError(503, 'CATEGORIES_UNAVAILABLE', 'Categories could not be loaded.')
  response.json({ categories: data ?? [] })
}))

catalogRouter.post('/admin/categories', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = categorySchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('categories').insert(input).select('*').single()
  if (error) throw new HttpError(error.code === '23505' ? 409 : 400, error.code === '23505' ? 'CATEGORY_EXISTS' : 'CATEGORY_CREATE_FAILED', error.code === '23505' ? 'A category with that name already exists.' : 'The category could not be added.')
  response.status(201).json({ category: data })
}))

catalogRouter.put('/admin/categories/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = categorySchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('categories').update(input).eq('id', routeParam(request.params.id)).select('*').maybeSingle()
  if (error) throw new HttpError(error.code === '23505' ? 409 : error.code === '23503' ? 409 : 400, error.code === '23505' ? 'CATEGORY_EXISTS' : error.code === '23503' ? 'CATEGORY_IN_USE' : 'CATEGORY_UPDATE_FAILED', error.code === '23503' ? 'Move products to another category before renaming this one.' : 'The category could not be updated.')
  if (!data) throw new HttpError(404, 'CATEGORY_NOT_FOUND', 'The category no longer exists.')
  response.json({ category: data })
}))

catalogRouter.delete('/admin/categories/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const { error } = await authFrom(request).supabase.from('categories').delete().eq('id', routeParam(request.params.id))
  if (error) throw new HttpError(error.code === '23503' ? 409 : 400, error.code === '23503' ? 'CATEGORY_IN_USE' : 'CATEGORY_DELETE_FAILED', error.code === '23503' ? 'Move products to another category before deleting this category.' : 'The category could not be deleted.')
  response.status(204).end()
}))
