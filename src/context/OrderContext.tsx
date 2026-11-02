import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Order } from '../types'
import { api } from '../services/api'
import { mapOrderResponse, type OrderResponseRow } from '../services/orderService'
import { useAuth } from './useAuth'
import { OrderContext } from './useOrder'

async function fetchOrdersForUser(page = 1): Promise<{ orders: Order[]; total: number; error: string | null }> {
  try {
    const { orders, total } = await api<{ orders: OrderResponseRow[]; total: number }>(`/orders?limit=25&page=${page}`)
    return { orders: orders.map(mapOrderResponse), total, error: null }
  } catch {
    return { orders: [], total: 0, error: 'Order history could not be loaded.' }
  }
}

export function OrderProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: isAuthLoading } = useAuth()
  const userId = user?.id ?? null
  const requestSequence = useRef(0)
  const [state, setState] = useState<{ userId: string | null; orders: Order[]; total: number; page: number; isLoading: boolean; error: string | null }>({ userId: null, orders: [], total: 0, page: 0, isLoading: false, error: null })

  const refresh = useCallback(async () => {
    if (isAuthLoading) return
    if (!userId) {
      setState({ userId: null, orders: [], total: 0, page: 0, isLoading: false, error: null })
      return
    }
    const requestId = ++requestSequence.current
    setState((current) => ({ ...current, userId, isLoading: true, error: null }))
    const result = await fetchOrdersForUser(1)
    if (requestSequence.current === requestId) setState({ userId, ...result, page: 1, isLoading: false })
  }, [isAuthLoading, userId])

  const loadMore = useCallback(async () => {
    if (isAuthLoading || !userId || state.isLoading || state.orders.length >= state.total) return
    const requestId = ++requestSequence.current
    const nextPage = state.page + 1
    setState((current) => ({ ...current, isLoading: true, error: null }))
    const result = await fetchOrdersForUser(nextPage)
    if (requestSequence.current === requestId) setState((current) => current.userId !== userId ? current : {
      ...current, orders: [...current.orders, ...result.orders], total: result.total, page: nextPage, isLoading: false, error: result.error,
    })
  }, [isAuthLoading, state.isLoading, state.orders.length, state.page, state.total, userId])

  useEffect(() => {
    if (isAuthLoading) return
    if (!userId) {
      setState({ userId: null, orders: [], total: 0, page: 0, isLoading: false, error: null })
      return
    }
    let active = true
    const requestId = ++requestSequence.current
    setState({ userId, orders: [], total: 0, page: 0, isLoading: true, error: null })
    void fetchOrdersForUser(1).then((result) => {
      if (active && requestSequence.current === requestId) setState({ userId, ...result, page: 1, isLoading: false })
    })
    return () => { active = false; requestSequence.current += 1 }
  }, [isAuthLoading, userId])

  const stateMatchesUser = state.userId === userId
  const orders = stateMatchesUser ? state.orders : []
  function getOrder(orderId: string) { return orders.find((order) => order.id === orderId) }

  return <OrderContext.Provider value={{
    orders,
    total: stateMatchesUser ? state.total : 0,
    isLoading: isAuthLoading || Boolean(userId && (!stateMatchesUser || state.isLoading)),
    error: stateMatchesUser ? state.error : null,
    refresh,
    loadMore,
    getOrder,
  }}>{children}</OrderContext.Provider>
}
