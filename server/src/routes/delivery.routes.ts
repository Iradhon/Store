import { Router } from 'express'
import { z } from 'zod'
import { asyncHandler } from '../lib/asyncHandler.js'
import { HttpError } from '../lib/errors.js'
import { routeParam } from '../lib/routeParam.js'
import { createPublicClient } from '../lib/supabase.js'
import { authFrom, requireAdmin, requireAuth } from '../middleware/auth.js'

export const deliveryRouter = Router()

const deliveryLocationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  fee_minor: z.number().int().min(0).max(1_000_000_000_000),
  delivery_type: z.enum(['motorcycle', 'rifan', 'bus']),
  is_available: z.boolean(),
}).strict()

deliveryRouter.get('/delivery/locations', asyncHandler(async (_request, response) => {
  const { data, error } = await createPublicClient().from('delivery_locations')
    .select('id, name, fee_minor, delivery_type')
    .eq('is_available', true)
    .order('delivery_type')
    .order('name')
  if (error) throw new HttpError(503, 'DELIVERY_LOCATIONS_UNAVAILABLE', 'Delivery locations could not be loaded.')
  response.json({ locations: data ?? [] })
}))

deliveryRouter.get('/admin/delivery/locations', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const { data, error } = await authFrom(request).supabase.from('delivery_locations')
    .select('*')
    .order('delivery_type')
    .order('name')
  if (error) throw new HttpError(503, 'DELIVERY_LOCATIONS_UNAVAILABLE', 'Delivery locations could not be loaded.')
  response.json({ locations: data ?? [] })
}))

deliveryRouter.post('/admin/delivery/locations', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = deliveryLocationSchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('delivery_locations').insert(input).select('*').single()
  if (error) throw new HttpError(error.code === '23505' ? 409 : 400, error.code === '23505' ? 'DELIVERY_LOCATION_EXISTS' : 'DELIVERY_LOCATION_CREATE_FAILED', error.code === '23505' ? 'A delivery location with that name already exists.' : 'The delivery location could not be saved.')
  response.status(201).json({ location: data })
}))

deliveryRouter.put('/admin/delivery/locations/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const input = deliveryLocationSchema.parse(request.body)
  const { data, error } = await authFrom(request).supabase.from('delivery_locations')
    .update(input)
    .eq('id', routeParam(request.params.id))
    .select('*')
    .maybeSingle()
  if (error) throw new HttpError(error.code === '23505' ? 409 : 400, error.code === '23505' ? 'DELIVERY_LOCATION_EXISTS' : 'DELIVERY_LOCATION_UPDATE_FAILED', error.code === '23505' ? 'A delivery location with that name already exists.' : 'The delivery location could not be updated.')
  if (!data) throw new HttpError(404, 'DELIVERY_LOCATION_NOT_FOUND', 'The delivery location no longer exists.')
  response.json({ location: data })
}))

deliveryRouter.delete('/admin/delivery/locations/:id', requireAuth, requireAdmin, asyncHandler(async (request, response) => {
  const { data, error } = await authFrom(request).supabase.from('delivery_locations')
    .delete()
    .eq('id', routeParam(request.params.id))
    .select('id')
    .maybeSingle()
  if (error) throw new HttpError(400, 'DELIVERY_LOCATION_DELETE_FAILED', 'The delivery location could not be deleted.')
  if (!data) throw new HttpError(404, 'DELIVERY_LOCATION_NOT_FOUND', 'The delivery location no longer exists.')
  response.status(204).end()
}))
