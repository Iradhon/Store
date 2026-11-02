import { z } from 'zod'

const safeImageUrl = z.string().url().max(2048).refine((value) => /^https?:\/\//i.test(value), 'Image URLs must use HTTP or HTTPS.')
const imageUrl = safeImageUrl.nullable()
export const productSchema = z.object({
  sku: z.string().trim().max(80).nullable().optional(),
  slug: z.string().trim().min(1).max(220).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(80),
  description: z.string().max(5000).default(''),
  image_url: imageUrl.optional(),
  image_urls: z.array(safeImageUrl).max(12).default([]),
  price_minor: z.number().int().min(1).max(1_000_000_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  inventory_quantity: z.number().int().min(0).max(1_000_000),
  is_published: z.boolean().default(false),
  featured: z.boolean().default(false),
}).strict()

export const categorySchema = z.object({ name: z.string().trim().min(1).max(80) }).strict()
export const fulfillmentSchema = z.object({
  fulfillment_status: z.enum(['unfulfilled', 'processing', 'shipped', 'delivered', 'cancelled']),
}).strict()
export const cartValidationSchema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(99) }).strict()).max(100),
}).strict()
export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  search: z.string().trim().max(120).default(''),
  category: z.string().trim().max(80).default(''),
  sort: z.enum(['newest', 'price-ascending', 'price-descending']).default('newest'),
})
