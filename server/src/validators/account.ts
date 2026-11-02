import { z } from 'zod'

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(40).default('Home'),
  full_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(1).max(32),
  address_line_1: z.string().trim().min(1).max(200),
  address_line_2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state_region: z.string().trim().max(100).nullable().optional(),
  postal_code: z.string().trim().min(1).max(24),
  country: z.string().trim().min(2).max(100),
  is_default: z.boolean().optional(),
}).strict()

export const wishlistSchema = z.object({ product_id: z.string().uuid() }).strict()
export const cartItemsSchema = z.object({
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(99) }).strict()).max(100),
}).strict()
