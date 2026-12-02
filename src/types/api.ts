import type { Json } from './json'
import type { FulfillmentStatus, PaymentStatus } from './index'

export interface ApiProductRow {
  id: string
  sku: string | null
  slug: string
  name: string
  category: string
  description: string
  image_url: string | null
  image_urls: string[]
  price_minor: number | string
  currency: string
  inventory_quantity: number
  is_published: boolean
  featured: boolean
  created_at: string
  updated_at: string
}

export interface ApiCategory { id: string; name: string; created_at: string }

export type ApiDeliveryType = 'motorcycle' | 'rifan' | 'bus'

export interface ApiDeliveryLocation {
  id: string
  name: string
  fee_minor: number | string
  delivery_type: ApiDeliveryType
  is_available?: boolean
  created_at?: string
  updated_at?: string
}

export interface ApiAddress {
  id: string
  user_id: string
  label: string
  full_name: string
  phone: string
  address_line_1: string
  address_line_2: string | null
  city: string
  state_region: string | null
  postal_code: string
  country: string
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface ApiOrderItemRow {
  id: string
  order_id: string
  product_id: string | null
  product_name: string
  product_sku: string | null
  product_image_url: string | null
  quantity: number
  unit_price_minor: number | string
  currency: string
  created_at: string
}

export interface ApiOrderRow {
  id: string
  user_id: string
  shipping_address: Json
  shipping_method: string | null
  order_type?: 'delivery' | 'pickup'
  delivery_instructions?: string | null
  currency: string
  subtotal_minor: number | string
  shipping_minor: number | string
  discount_minor: number | string
  tax_minor: number | string
  total_minor: number | string
  payment_status: PaymentStatus
  fulfillment_status: FulfillmentStatus
  created_at: string
  updated_at: string
  order_items: ApiOrderItemRow[]
}
