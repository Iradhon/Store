import type { Order, OrderItem, ShippingAddress } from '../types'
import type { ApiOrderItemRow, ApiOrderRow } from '../types/api'
import type { Json } from '../types/json'

export type OrderResponseRow = ApiOrderRow

function stringField(value: Json | undefined): string {
  return typeof value === 'string' ? value : ''
}

function coordinateField(value: Json | undefined, minimum: number, maximum: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum ? value : undefined
}

function mapAddress(value: Json): ShippingAddress {
  const address = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, Json | undefined> : {}
  return {
    fullName: stringField(address.fullName), email: stringField(address.email), phone: stringField(address.phone),
    street: stringField(address.street), city: stringField(address.city), state: stringField(address.state),
    zipCode: stringField(address.zipCode), country: stringField(address.country), deliveryArea: stringField(address.deliveryArea),
    deliveryType: address.deliveryType === 'motorcycle' || address.deliveryType === 'rifan' || address.deliveryType === 'bus' ? address.deliveryType : undefined,
    latitude: coordinateField(address.latitude, -90, 90), longitude: coordinateField(address.longitude, -180, 180),
  }
}

export function mapOrderItemResponse(item: ApiOrderItemRow): OrderItem {
  return {
    id: item.id, productId: item.product_id, productName: item.product_name, productSku: item.product_sku,
    productImageUrl: item.product_image_url, quantity: item.quantity, unitPriceMinor: Number(item.unit_price_minor), currency: item.currency,
  }
}

export function mapOrderResponse(row: OrderResponseRow): Order {
  const items = row.order_items.map(mapOrderItemResponse)
  return {
    id: row.id, userId: row.user_id, createdAt: row.created_at, items, shippingAddress: mapAddress(row.shipping_address),
    shippingMethod: row.shipping_method,
    orderType: row.order_type ?? (row.shipping_method === 'store_pickup' ? 'pickup' : 'delivery'),
    deliveryInstructions: row.delivery_instructions ?? '',
    currency: row.currency, subtotalMinor: Number(row.subtotal_minor),
    shippingMinor: Number(row.shipping_minor), discountMinor: Number(row.discount_minor), taxMinor: Number(row.tax_minor),
    totalMinor: Number(row.total_minor), paymentStatus: row.payment_status, fulfillmentStatus: row.fulfillment_status,
  }
}
