import type { Product } from '../types'
import type { ApiProductRow } from '../types/api'
import { api } from './api'

type ProductRow = ApiProductRow

export function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    name: row.name,
    category: row.category,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    description: row.description,
    imageUrl: row.image_url,
    imageUrls: row.image_urls?.length ? row.image_urls : row.image_url ? [row.image_url] : [],
    inventoryQuantity: row.inventory_quantity,
    isPublished: row.is_published,
    featured: row.featured,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getPublishedProducts(): Promise<Product[]> {
  const result = await api<{ products: ProductRow[] }>('/products?limit=100&page=1')
  return result.products.map(mapProduct)
}

export async function getFeaturedProducts(): Promise<Product[]> {
  const result = await api<{ products: ProductRow[] }>('/products/featured')
  return result.products.map(mapProduct)
}

export async function searchPublishedProducts(input: { page: number; limit: number; search: string; category: string; sort: string }) {
  const params = new URLSearchParams({ page: String(input.page), limit: String(input.limit), sort: input.sort })
  if (input.search.trim()) params.set('search', input.search.trim())
  if (input.category) params.set('category', input.category)
  const result = await api<{ products: ProductRow[]; total: number }>(`/products?${params}`)
  return { products: result.products.map(mapProduct), total: result.total }
}
