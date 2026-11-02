import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, jsonBody } from '../services/api'
import { useAuth } from './useAuth'
import { WishlistContext } from './useWishlist'

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: isAuthLoading } = useAuth()
  const userId = user?.id ?? null
  const requestSequence = useRef(0)
  const [state, setState] = useState<{ userId: string | null; productIds: string[]; isLoading: boolean; error: string | null }>({ userId: null, productIds: [], isLoading: false, error: null })
  const [pendingProductIds, setPendingProductIds] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [noticeTone, setNoticeTone] = useState<'success' | 'error'>('success')

  useEffect(() => {
    if (isAuthLoading) return
    const requestId = ++requestSequence.current
    if (!userId) {
      setState({ userId: null, productIds: [], isLoading: false, error: null })
      setPendingProductIds([])
      return
    }
    setState({ userId, productIds: [], isLoading: true, error: null })
    let active = true
    void api<{ items: Array<{ product_id: string }> }>('/account/wishlist')
      .then(({ items }) => {
        if (active && requestSequence.current === requestId) setState({ userId, productIds: items.map(({ product_id }) => product_id), isLoading: false, error: null })
      })
      .catch(() => {
        if (active && requestSequence.current === requestId) setState({ userId, productIds: [], isLoading: false, error: 'Your wishlist could not be loaded. Check your connection and try again.' })
      })
    return () => { active = false; requestSequence.current += 1 }
  }, [isAuthLoading, userId])

  function showNotice(message: string, tone: 'success' | 'error') {
    setNotice(message)
    setNoticeTone(tone)
    window.setTimeout(() => setNotice((current) => current === message ? null : current), 3500)
  }

  async function toggleProduct(productId: string) {
    if (!userId) {
      const error = 'Sign in to save products to your wishlist.'
      showNotice(error, 'error')
      return { success: false, error }
    }
    if (state.userId !== userId || state.isLoading) {
      const error = state.error ?? 'Your wishlist is still loading. Please try again.'
      showNotice(error, 'error')
      return { success: false, error }
    }
    if (pendingProductIds.includes(productId)) return { success: false, error: 'This wishlist update is already in progress.' }
    const removing = state.productIds.includes(productId)
    setPendingProductIds((current) => [...current, productId])
    try {
      if (removing) await api(`/account/wishlist/${encodeURIComponent(productId)}`, { method: 'DELETE' })
      else await api('/account/wishlist', { method: 'POST', body: jsonBody({ product_id: productId }) })
      setState((current) => current.userId !== userId ? current : {
        ...current,
        productIds: removing ? current.productIds.filter((id) => id !== productId) : [productId, ...current.productIds.filter((id) => id !== productId)],
      })
      showNotice(removing ? 'Removed from your wishlist.' : 'Saved to your wishlist.', 'success')
      return { success: true }
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : 'Your wishlist could not be updated. Please try again.'
      showNotice(error, 'error')
      return { success: false, error }
    } finally {
      setPendingProductIds((current) => current.filter((id) => id !== productId))
    }
  }

  const stateMatchesUser = state.userId === userId
  const value = {
    productIds: stateMatchesUser ? state.productIds : [],
    isLoading: isAuthLoading || Boolean(userId && (!stateMatchesUser || state.isLoading)),
    error: stateMatchesUser ? state.error : null,
    notice,
    noticeTone,
    pendingProductIds,
    isWishlisted: (productId: string) => stateMatchesUser && state.productIds.includes(productId),
    toggleProduct,
  }
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>
}
