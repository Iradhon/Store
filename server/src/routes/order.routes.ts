import { Router } from 'express'
import { asyncHandler } from '../lib/asyncHandler.js'
import { HttpError } from '../lib/errors.js'
import { authFrom, requireAdmin, requireAuth } from '../middleware/auth.js'
import { fulfillmentSchema, pageSchema } from '../validators/catalog.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/database.js'
import { routeParam } from '../lib/routeParam.js'

export const orderRouter = Router()
export const adminRouter = Router()

async function getOrders(client: SupabaseClient<Database>, query: { page: number; limit: number }, customerId?: string) {
  let orderQuery = client.from('orders').select('*', { count: 'exact' })
  if (customerId) orderQuery = orderQuery.eq('user_id', customerId)
  const { data: orders, error, count } = await orderQuery.order('created_at', { ascending: false }).range((query.page - 1) * query.limit, query.page * query.limit - 1)
  if (error) throw new HttpError(503, 'ORDERS_UNAVAILABLE', 'Order history could not be loaded.')
  const ids = (orders ?? []).map((order) => order.id)
  const { data: items, error: itemError } = ids.length
    ? await client.from('order_items').select('*').in('order_id', ids)
    : { data: [], error: null }
  if (itemError) throw new HttpError(503, 'ORDER_ITEMS_UNAVAILABLE', 'Order items could not be loaded.')
  const byOrder = new Map<string, typeof items>()
  for (const item of items ?? []) byOrder.set(item.order_id, [...(byOrder.get(item.order_id) ?? []), item])
  return { orders: (orders ?? []).map((order) => ({ ...order, order_items: byOrder.get(order.id) ?? [] })), total: count ?? 0 }
}

orderRouter.get('/', requireAuth, asyncHandler(async (request, response) => {
  const query = pageSchema.pick({ page: true, limit: true }).parse(request.query)
  const auth = authFrom(request)
  response.json(await getOrders(auth.supabase, query, auth.user.id))
}))

orderRouter.get('/:id', requireAuth, asyncHandler(async (request, response) => {
  const auth = authFrom(request)
  const { data: order, error } = await auth.supabase.from('orders').select('*').eq('id', routeParam(request.params.id)).eq('user_id', auth.user.id).maybeSingle()
  if (error) throw new HttpError(503, 'ORDER_UNAVAILABLE', 'This order could not be loaded.')
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'This order is unavailable for this account.')
  const { data: items, error: itemError } = await auth.supabase.from('order_items').select('*').eq('order_id', order.id)
  if (itemError) throw new HttpError(503, 'ORDER_ITEMS_UNAVAILABLE', 'Order items could not be loaded.')
  response.json({ order: { ...order, order_items: items ?? [] } })
}))

adminRouter.use(requireAuth, requireAdmin)
adminRouter.get('/dashboard', asyncHandler(async (request, response) => {
  const client = authFrom(request).supabase
  const [products, orders, pending, categories] = await Promise.all([
    client.from('products').select('id', { count: 'exact', head: true }),
    client.from('orders').select('id', { count: 'exact', head: true }),
    client.from('orders').select('id', { count: 'exact', head: true }).eq('fulfillment_status', 'unfulfilled'),
    client.from('categories').select('id', { count: 'exact', head: true }),
  ])
  if ([products, orders, pending, categories].some((result) => result.error)) throw new HttpError(503, 'DASHBOARD_UNAVAILABLE', 'Dashboard totals could not be loaded.')
  response.json({ products: products.count ?? 0, orders: orders.count ?? 0, pendingOrders: pending.count ?? 0, categories: categories.count ?? 0 })
}))

adminRouter.get('/orders', asyncHandler(async (request, response) => {
  const query = pageSchema.pick({ page: true, limit: true }).parse(request.query)
  response.json(await getOrders(authFrom(request).supabase, query))
}))

adminRouter.get('/orders/:id', asyncHandler(async (request, response) => {
  const client = authFrom(request).supabase
  const { data: order, error } = await client.from('orders').select('*').eq('id', routeParam(request.params.id)).maybeSingle()
  if (error) throw new HttpError(503, 'ORDER_UNAVAILABLE', 'The order could not be loaded.')
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'The order no longer exists.')
  const { data: items, error: itemError } = await client.from('order_items').select('*').eq('order_id', order.id)
  if (itemError) throw new HttpError(503, 'ORDER_ITEMS_UNAVAILABLE', 'Order items could not be loaded.')
  response.json({ order: { ...order, order_items: items ?? [] } })
}))

const allowedTransitions: Record<string, string[]> = {
  unfulfilled: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
}

adminRouter.patch('/orders/:id/fulfillment', asyncHandler(async (request, response) => {
  const { fulfillment_status: nextStatus } = fulfillmentSchema.parse(request.body)
  const client = authFrom(request).supabase
  const orderId = routeParam(request.params.id)
  const { data: current, error: fetchError } = await client.from('orders').select('fulfillment_status').eq('id', orderId).maybeSingle()
  if (fetchError) throw new HttpError(503, 'ORDER_UNAVAILABLE', 'The order could not be loaded.')
  if (!current) throw new HttpError(404, 'ORDER_NOT_FOUND', 'The order no longer exists.')
  if (current.fulfillment_status !== nextStatus && !allowedTransitions[current.fulfillment_status]?.includes(nextStatus)) throw new HttpError(409, 'INVALID_STATUS_TRANSITION', 'That fulfillment status change is not allowed.')
  const { data, error } = await client.from('orders').update({ fulfillment_status: nextStatus }).eq('id', orderId).eq('fulfillment_status', current.fulfillment_status).select('*').maybeSingle()
  if (error) throw new HttpError(400, 'ORDER_UPDATE_FAILED', 'The fulfillment status could not be updated.')
  if (!data) throw new HttpError(409, 'ORDER_CHANGED', 'This order was updated by another administrator. Refresh and try again.')
  response.json({ order: data })
}))

adminRouter.get('/customers', asyncHandler(async (request, response) => {
  const query = pageSchema.parse(request.query)
  let profiles = authFrom(request).supabase.from('profiles').select('id, display_name, phone, created_at', { count: 'exact' }).eq('role', 'customer')
  if (query.search) {
    const term = query.search.replace(/[^a-zA-Z0-9 @.+-]/g, '').trim()
    if (term) {
      const clauses = [`display_name.ilike.%${term}%`, `phone.ilike.%${term}%`]
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(term)) clauses.push(`id.eq.${term}`)
      profiles = profiles.or(clauses.join(','))
    }
  }
  const { data, error, count } = await profiles.order('created_at', { ascending: false }).range((query.page - 1) * query.limit, query.page * query.limit - 1)
  if (error) throw new HttpError(503, 'CUSTOMERS_UNAVAILABLE', 'Customer profiles could not be loaded.')
  response.json({ customers: data ?? [], page: query.page, limit: query.limit, total: count ?? 0 })
}))
