import type { Json } from './json.js'

type Table<Row, Insert = Partial<Row>, Update = Partial<Insert>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export interface Database {
  public: {
    Tables: {
      profiles: Table<{
        id: string; display_name: string | null; avatar_url: string | null; phone: string | null
        role: 'customer' | 'admin'; created_at: string; updated_at: string
      }>
      products: Table<{
        id: string; sku: string | null; slug: string; name: string; category: string; description: string
        image_url: string | null; image_urls: string[]; price_minor: number; currency: string
        inventory_quantity: number; is_published: boolean; featured: boolean; created_at: string; updated_at: string
      }>
      categories: Table<{ id: string; name: string; created_at: string }>
      delivery_locations: Table<{
        id: string; name: string; fee_minor: number; delivery_type: 'motorcycle' | 'rifan' | 'bus'; is_available: boolean
        created_at: string; updated_at: string
      }>
      orders: Table<{
        id: string; user_id: string; shipping_address: Json; shipping_method: string | null; currency: string
        subtotal_minor: number; shipping_minor: number; discount_minor: number; tax_minor: number; total_minor: number
        order_type: 'delivery' | 'pickup'; customer_name: string; customer_phone: string; delivery_instructions: string | null
        payment_status: 'not_configured' | 'pending' | 'authorized' | 'paid' | 'failed' | 'cancelled' | 'refunded'
        fulfillment_status: 'unfulfilled' | 'processing' | 'shipped' | 'delivered' | 'cancelled'
        payment_provider: string | null; provider_reference: string | null; created_at: string; updated_at: string
      }>
      payment_attempts: Table<{
        id: string; order_id: string; user_id: string; provider: 'mtn' | 'airtel'; provider_reference: string
        idempotency_key: string; request_fingerprint: string; amount_minor: number; currency: string
        status: 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled'
        provider_transaction_id: string | null; created_at: string; updated_at: string; completed_at: string | null
      }>
      order_items: Table<{
        id: string; order_id: string; product_id: string | null; product_name: string; product_sku: string | null
        product_image_url: string | null; quantity: number; unit_price_minor: number; currency: string; created_at: string
      }>
      wishlist_items: Table<{ user_id: string; product_id: string; created_at: string }>
      cart_items: Table<{ user_id: string; product_id: string; quantity: number; updated_at: string }>
      addresses: Table<{
        id: string; user_id: string; label: string; full_name: string; phone: string; address_line_1: string
        address_line_2: string | null; city: string; state_region: string | null; postal_code: string; country: string
        is_default: boolean; created_at: string; updated_at: string
      }>
    }
    Views: Record<string, never>
    Functions: {
      set_default_address: { Args: { target_address_id: string | null }; Returns: undefined }
      create_checkout_order: {
        Args: {
          p_user_id: string; p_idempotency_key: string; p_request_fingerprint: string
          p_provider_reference: string; p_payment_provider: 'mtn' | 'airtel'; p_currency: string
          p_order_type: 'delivery' | 'pickup'; p_customer_name: string; p_customer_phone: string
          p_shipping_address: Json; p_delivery_instructions: string | null
          p_shipping_minor: number; p_items: Json
        }
        Returns: Json
      }
      set_payment_attempt_status: {
        Args: { p_provider_reference: string; p_status: 'pending' | 'succeeded' | 'failed' | 'cancelled'; p_provider_transaction_id: string | null }
        Returns: undefined
      }
    }
    Enums: { app_role: 'customer' | 'admin' }
    CompositeTypes: Record<string, never>
  }
}
