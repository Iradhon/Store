import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CartItem, Product } from '../types'
import type { ApiProductRow } from '../types/api'
import { api, jsonBody } from '../services/api'
import { mapProduct } from '../services/productService'
import { CartContext } from './useCart'
import { useAuth } from './useAuth'

const CART_STORAGE_KEY = 'store_cart_v2'

function readGuestCart(): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is CartItem =>
      typeof item === 'object' && item !== null &&
      'product' in item && typeof item.product === 'object' && item.product !== null &&
      'id' in item.product && typeof item.product.id === 'string' &&
      'priceMinor' in item.product && typeof item.product.priceMinor === 'number' &&
      'quantity' in item && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99,
    )
  } catch { return [] }
}

interface ServerCartItem { productId: string; quantity: number; product: ApiProductRow }
type ServerCartResult = { items: ServerCartItem[]; adjusted: boolean }

function mapCartItems(items: ServerCartItem[]): CartItem[] {
  return items.map(({ product, quantity }) => ({ product: mapProduct(product), quantity }))
}

function sameCart(first: CartItem[], second: CartItem[]) {
  return first.length === second.length && first.every((item, index) => {
    const other = second[index]
    return item.product.id === other.product.id && item.quantity === other.quantity
      && item.product.updatedAt === other.product.updatedAt && item.product.priceMinor === other.product.priceMinor
  })
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: isAuthLoading } = useAuth()
  const userId = user?.id ?? null
  const [items, setItems] = useState<CartItem[]>(readGuestCart)
  const itemsRef = useRef(items)
  const [cartUserId, setCartUserId] = useState<string | null>(null)
  const cartUserIdRef = useRef<string | null>(null)
  const [isValidating, setIsValidating] = useState(items.length > 0)
  const [cartSyncErrorUserId, setCartSyncErrorUserId] = useState<string | null>(null)
  const [cartNotice, setCartNotice] = useState<string | null>(null)
  const requestSequence = useRef(0)
  const persistQueue = useRef<Promise<void>>(Promise.resolve())
  const sessionSync = useRef<{ userId: string; promise: Promise<ServerCartResult> } | null>(null)

  function replaceItems(nextItems: CartItem[]) {
    itemsRef.current = nextItems
    setItems(nextItems)
  }

  function commitItems(nextItems: CartItem[]) {
    replaceItems(nextItems)
    setIsValidating(nextItems.length > 0)
  }

  useEffect(() => {
    if (isAuthLoading) return
    if (!userId) {
      sessionSync.current = null
      setCartSyncErrorUserId(null)
      if (cartUserIdRef.current) {
        cartUserIdRef.current = null
        setCartUserId(null)
        replaceItems([])
        setIsValidating(false)
      }
      return
    }
    if (cartUserIdRef.current === userId) return

    let active = true
    setCartSyncErrorUserId(null)
    setIsValidating(true)
    const guestItems = cartUserIdRef.current ? [] : itemsRef.current
    const input = { items: guestItems.map(({ product, quantity }) => ({ productId: product.id, quantity })) }
    let pending = sessionSync.current?.userId === userId ? sessionSync.current.promise : null
    if (!pending) {
      pending = api<ServerCartResult>('/account/cart/sync', { method: 'POST', body: jsonBody(input) })
      sessionSync.current = { userId, promise: pending }
    }
    void pending.then((result) => {
      if (!active) return
      const nextItems = mapCartItems(result.items)
      cartUserIdRef.current = userId
      setCartUserId(userId)
      setCartSyncErrorUserId(null)
      replaceItems(nextItems)
      localStorage.removeItem(CART_STORAGE_KEY)
      setIsValidating(false)
      if (result.adjusted) setCartNotice('Your saved cart was updated to match current stock. Unavailable products were removed.')
    }).catch(() => {
      if (!active) return
      sessionSync.current = null
      setCartSyncErrorUserId(userId)
      setIsValidating(false)
      setCartNotice('Your saved cart could not be loaded. Refresh the page to try again.')
    })
    return () => { active = false }
  }, [isAuthLoading, userId])

  useEffect(() => {
    if (isAuthLoading) return
    if (userId && cartUserId !== userId) return
    if (!userId && cartUserId) return
    if (!items.length) {
      setIsValidating(false)
      if (userId) {
        const sequence = ++requestSequence.current
        persistQueue.current = persistQueue.current.catch(() => undefined).then(async () => {
          if (sequence === requestSequence.current) await api('/account/cart', { method: 'PUT', body: jsonBody({ items: [] }) })
        })
      }
      return
    }

    const sequence = ++requestSequence.current
    const requestItems = items
    const payload = { items: requestItems.map(({ product, quantity }) => ({ productId: product.id, quantity })) }
    const synchronize = async () => {
      if (sequence !== requestSequence.current) return
      try {
        const path = userId ? '/account/cart' : '/cart/validate'
        const result = await api<ServerCartResult>(path, { method: userId ? 'PUT' : 'POST', body: jsonBody(payload) })
        if (sequence !== requestSequence.current) return
        const nextItems = mapCartItems(result.items)
        if (!sameCart(requestItems, nextItems)) commitItems(nextItems)
        else setIsValidating(false)
        if (result.adjusted) setCartNotice('Cart quantities were reduced to match current stock. Unavailable products were removed.')
      } catch {
        if (sequence !== requestSequence.current) return
        setIsValidating(false)
        setCartNotice('Current product prices and stock could not be checked. Review your cart again before checkout.')
      }
    }

    const syncTimer = window.setTimeout(() => {
      if (userId) {
        persistQueue.current = persistQueue.current.catch(() => undefined).then(synchronize)
      } else void synchronize()
    }, 250)
    return () => {
      window.clearTimeout(syncTimer)
      requestSequence.current += 1
    }
  }, [cartUserId, isAuthLoading, items, userId])

  useEffect(() => {
    if (isAuthLoading || userId || cartUserId) return
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items)) } catch { /* Guest cart remains available in memory. */ }
  }, [cartUserId, isAuthLoading, items, userId])

  function addToCart(product: Product, quantity = 1) {
    if (!Number.isInteger(quantity) || quantity <= 0) return { addedQuantity: 0, remainingQuantity: 0, inventoryRemainingQuantity: product.inventoryQuantity }
    const currentItems = itemsRef.current
    const existingIndex = currentItems.findIndex((item) => item.product.id === product.id)
    const maxQuantity = Math.min(99, Math.max(0, product.inventoryQuantity))
    const alreadyInCart = existingIndex >= 0 ? currentItems[existingIndex].quantity : 0
    const addedQuantity = Math.min(quantity, Math.max(0, maxQuantity - alreadyInCart))
    if (addedQuantity > 0) {
      if (existingIndex >= 0) {
        const updated = [...currentItems]
        updated[existingIndex] = { product, quantity: alreadyInCart + addedQuantity }
        commitItems(updated)
      } else commitItems([...currentItems, { product, quantity: addedQuantity }])
    }
    const quantityInCart = alreadyInCart + addedQuantity
    return { addedQuantity, remainingQuantity: Math.max(0, maxQuantity - quantityInCart), inventoryRemainingQuantity: Math.max(0, product.inventoryQuantity - quantityInCart) }
  }

  function removeFromCart(productId: string) { commitItems(itemsRef.current.filter((item) => item.product.id !== productId)) }

  function updateQuantity(productId: string, quantity: number) {
    if (!Number.isInteger(quantity) || quantity <= 0) { removeFromCart(productId); return }
    commitItems(itemsRef.current.flatMap((item) => {
      if (item.product.id !== productId) return [item]
      const maxQuantity = Math.min(99, item.product.inventoryQuantity)
      return maxQuantity === 0 ? [] : [{ ...item, quantity: Math.min(quantity, maxQuantity) }]
    }))
  }

  function clearCart() {
    commitItems([])
    setCartNotice(null)
  }

  const totalItemsCount = items.reduce((total, item) => total + item.quantity, 0)
  const distinctProductCount = items.length
  const subtotalMinorByCurrency = items.reduce<Record<string, number>>((totals, item) => {
    totals[item.product.currency] = (totals[item.product.currency] ?? 0) + item.product.priceMinor * item.quantity
    return totals
  }, {})
  const clearCartNotice = () => setCartNotice(null)

  return <CartContext.Provider value={{
    items, totalItemsCount, distinctProductCount, subtotalMinorByCurrency,
    isCatalogLoading: isAuthLoading
      || Boolean(userId && cartUserId !== userId && cartSyncErrorUserId !== userId)
      || Boolean(items.length && isValidating),
    catalogError: null, cartNotice, clearCartNotice, addToCart, removeFromCart, updateQuantity, clearCart,
  }}>{children}</CartContext.Provider>
}
