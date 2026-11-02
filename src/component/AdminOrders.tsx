import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { mapOrderResponse, type OrderResponseRow } from '../services/orderService'
import { api, jsonBody } from '../services/api'
import type { FulfillmentStatus, Order } from '../types'
import { formatMoney } from '../lib/money'
import './styles/admin.css'

const statuses: FulfillmentStatus[] = ['unfulfilled', 'processing', 'shipped', 'delivered', 'cancelled']

export default function AdminOrders() {
  const [orders, setOrders] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [workingId, setWorkingId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setIsLoading(true)
    try {
      const { orders: rows, total: count } = await api<{ orders: OrderResponseRow[]; total: number }>(`/admin/orders?limit=25&page=${page}`)
      setOrders(rows.map(mapOrderResponse))
      setTotal(count)
      setError(null)
    } catch {
      setError('Orders could not be loaded. Check your administrator access and try again.')
    } finally { setIsLoading(false) }
  }, [page])

  useEffect(() => { void refresh() }, [refresh])

  async function updateStatus(orderId: string, status: FulfillmentStatus) {
    setWorkingId(orderId)
    setMessage(null)
    try {
      await api(`/admin/orders/${encodeURIComponent(orderId)}/fulfillment`, { method: 'PATCH', body: jsonBody({ fulfillment_status: status }) })
      setMessage('Order status updated.')
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The order status could not be updated.')
    } finally { setWorkingId(null) }
  }

  return (
    <div className="admin-section">
      <header className="admin-page-heading">
        <div className="admin-page-heading__title"><Link className="admin-back" to="/admin" aria-label="Back to overview"><ArrowLeft size={21} /></Link><h1>Orders</h1></div>
        <button className="admin-button" type="button" onClick={() => void refresh()}>Refresh</button>
      </header>
      {error && <p className="admin-alert" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
      {isLoading ? <p className="admin-muted" role="status">Loading orders...</p> : orders.length === 0 ? (
        <div className="admin-panel admin-empty"><h2>No orders yet</h2><p>Orders will appear here after checkout is configured and orders are recorded.</p></div>
      ) : (
        <div className="admin-panel admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>Total</th><th>Payment</th><th>Fulfillment</th><th /></tr></thead>
            <tbody>{orders.map((order) => (
              <tr key={order.id}>
                <td><strong>#{order.id.slice(0, 8).toUpperCase()}</strong></td>
                <td>{order.shippingAddress.fullName || order.shippingAddress.email || 'Customer'}</td>
                <td>{new Date(order.createdAt).toLocaleDateString()}</td>
                <td>{formatMoney(order.totalMinor, order.currency)}</td>
                <td><span className="admin-status">{order.paymentStatus.replaceAll('_', ' ')}</span></td>
                <td><select aria-label={`Update fulfillment for order ${order.id}`} value={order.fulfillmentStatus} disabled={workingId === order.id} onChange={(event) => void updateStatus(order.id, event.target.value as FulfillmentStatus)}>{statuses.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select></td>
                <td><Link className="admin-icon-button" to={`/admin/orders/${order.id}`} aria-label={`View order ${order.id}`}><ExternalLink size={17} /></Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {total > 25 && <div className="admin-toolbar"><button className="admin-button" type="button" disabled={page <= 1 || isLoading} onClick={() => setPage((current) => current - 1)}>Previous</button><span className="admin-muted">Page {page} of {Math.ceil(total / 25)}</span><button className="admin-button" type="button" disabled={page >= Math.ceil(total / 25) || isLoading} onClick={() => setPage((current) => current + 1)}>Next</button></div>}
    </div>
  )
}
