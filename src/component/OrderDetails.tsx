import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, CreditCard, MapPin, Package } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useOrder } from '../context/useOrder'
import { mapOrderResponse, type OrderResponseRow } from '../services/orderService'
import { api } from '../services/api'
import { useAuth } from '../context/useAuth'
import type { Order } from '../types'
import { formatMoney } from '../lib/money'
import './styles/orderSuccess.css'

export default function OrderDetails() {
  const location = useLocation()
  const isAdminDetail = location.pathname.startsWith('/admin/orders/')
  const ordersPath = location.pathname.startsWith('/account') ? '/account/orders' : isAdminDetail ? '/admin/orders' : '/orders'
  const { orderId } = useParams<{ orderId: string }>()
  const { getOrder, isLoading, error } = useOrder()
  const { user } = useAuth()
  const [adminResult, setAdminResult] = useState<{ id: string; order?: Order; error?: string; loading: boolean } | null>(null)
  const [customerResult, setCustomerResult] = useState<{ id: string; order?: Order; error?: string; loading: boolean } | null>(null)

  useEffect(() => {
    if (!isAdminDetail || !orderId) return
    let active = true
    setAdminResult({ id: orderId, loading: true })
    void api<{ order: OrderResponseRow }>(`/admin/orders/${encodeURIComponent(orderId)}`)
      .then(({ order: row }) => { if (active) setAdminResult({ id: orderId, order: mapOrderResponse(row), loading: false }) })
      .catch((cause) => { if (active) setAdminResult({ id: orderId, error: cause instanceof Error ? cause.message : 'This order could not be loaded.', loading: false }) })
    return () => { active = false }
  }, [isAdminDetail, orderId])

  const cachedOrder = orderId ? getOrder(orderId) : undefined
  useEffect(() => {
    if (isAdminDetail || isLoading || !user || !orderId || cachedOrder) return
    let active = true
    setCustomerResult({ id: orderId, loading: true })
    void api<{ order: OrderResponseRow }>(`/orders/${encodeURIComponent(orderId)}`)
      .then(({ order: row }) => { if (active) setCustomerResult({ id: orderId, order: mapOrderResponse(row), loading: false }) })
      .catch((cause) => { if (active) setCustomerResult({ id: orderId, error: cause instanceof Error ? cause.message : 'This order could not be loaded.', loading: false }) })
    return () => { active = false }
  }, [cachedOrder, isAdminDetail, isLoading, orderId, user])

  const adminMatches = adminResult?.id === orderId ? adminResult : null
  const customerMatches = customerResult?.id === orderId ? customerResult : null
  const order = isAdminDetail ? adminMatches?.order : cachedOrder ?? customerMatches?.order
  const loading = isAdminDetail
    ? !adminMatches || adminMatches.loading
    : isLoading || Boolean(user && orderId && !cachedOrder && (!customerMatches || customerMatches.loading))
  const detailError = isAdminDetail ? adminMatches?.error : error ?? customerMatches?.error

  if (loading) return <div className="order-success-page" role="status">Loading order…</div>

  if (detailError || !order) {
    return (
      <div className="order-success-page">
        <div className="order-not-found-card">
          <h1>Order not found</h1>
          <p>{detailError ?? 'This order is unavailable for the signed-in account.'}</p>
          <Link to={ordersPath} className="btn-primary">View Order History</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="order-success-page">
      <div className="order-success-container">
        <header className="order-success-header">
          <div className="order-success-icon"><Package size={36} /></div>
          <h1 className="order-success-title">Order Details</h1>
          <p className="order-success-subtitle">Order #{order.id}</p>
          <div className="order-id-badge">
            <span>Created:</span>
            <strong>{new Date(order.createdAt).toLocaleString()}</strong>
          </div>
        </header>

        <div className="order-details-grid">
          <div className="order-info-cards">
            <section className="order-card">
              <div className="order-card__header"><MapPin size={18} /><h2>{order.orderType === 'pickup' ? 'Pickup details' : 'Shipping Address'}</h2></div>
              {order.orderType === 'pickup' ? (
                <>
                  <p className="order-card__name">Store pickup</p>
                  <p>We will call {order.shippingAddress.fullName} at {order.shippingAddress.phone} when your order is ready.</p>
                </>
              ) : (
                <>
                  <p className="order-card__name">{order.shippingAddress.fullName}</p>
                  {order.shippingAddress.phone && <p>Phone: <a href={`tel:${order.shippingAddress.phone.replace(/[^\d+]/g, '')}`}>{order.shippingAddress.phone}</a></p>}
                  {order.shippingAddress.deliveryType && <p>Delivery type: {order.shippingAddress.deliveryType === 'rifan' ? 'Rifan' : order.shippingAddress.deliveryType === 'bus' ? 'Bus' : 'Motorcycle'}</p>}
                  {order.shippingAddress.deliveryArea && <p>Delivery area: {order.shippingAddress.deliveryArea}</p>}
                  <p>{order.shippingAddress.street}</p>
                  {order.shippingAddress.latitude !== undefined && order.shippingAddress.longitude !== undefined && <p><a href={`https://www.openstreetmap.org/?mlat=${order.shippingAddress.latitude}&mlon=${order.shippingAddress.longitude}#map=18/${order.shippingAddress.latitude}/${order.shippingAddress.longitude}`} target="_blank" rel="noreferrer">Open delivery pin on map</a></p>}
                  {order.deliveryInstructions && <p><strong>Delivery instructions:</strong> {order.deliveryInstructions}</p>}
                  {[order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.zipCode].filter(Boolean).join(', ') && <p>{[order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.zipCode].filter(Boolean).join(', ')}</p>}
                  {order.shippingAddress.country && <p>{order.shippingAddress.country}</p>}
                </>
              )}
            </section>

            <section className="order-card">
              <div className="order-card__header"><CreditCard size={18} /><h2>Order Status</h2></div>
              <p>Payment: <strong>{order.paymentStatus.replaceAll('_', ' ')}</strong></p>
              <p>Fulfillment: <strong>{order.fulfillmentStatus.replaceAll('_', ' ')}</strong></p>
              {order.shippingMethod && <p>Order type: {order.orderType === 'pickup' ? 'Store pickup' : 'Delivery'}</p>}
            </section>
          </div>

          <section className="order-card order-card--items">
            <div className="order-card__header"><Package size={18} /><h2>Items ({order.items.length})</h2></div>
            <div className="order-items-list">
              {order.items.map((item) => (
                <div className="order-item-row" key={item.id}>
                  <img src={item.productImageUrl ?? '/product-placeholder.svg'} alt="" className="order-item-img" />
                  <div className="order-item-info">
                    <h3>{item.productName}</h3>
                    <span className="order-item-qty">Qty: {item.quantity}</span>
                  </div>
                  <span className="order-item-price">{formatMoney(item.unitPriceMinor * item.quantity, item.currency)}</span>
                </div>
              ))}
            </div>
            <div className="order-totals-breakdown">
              <div className="totals-row"><span>Subtotal</span><span>{formatMoney(order.subtotalMinor, order.currency)}</span></div>
              <div className="totals-row"><span>{order.orderType === 'pickup' ? 'Pickup fee' : 'Shipping'}</span><span>{order.shippingMinor === 0 ? 'Free' : formatMoney(order.shippingMinor, order.currency)}</span></div>
              <div className="totals-row"><span>Tax</span><span>{formatMoney(order.taxMinor, order.currency)}</span></div>
              <div className="totals-divider" />
              <div className="totals-row totals-row--final"><span>Order Total</span><span>{formatMoney(order.totalMinor, order.currency)}</span></div>
            </div>
          </section>
        </div>

        <div className="order-success-actions">
          <Link to={ordersPath} className="btn-secondary"><ArrowLeft size={16} /><span>Order History</span></Link>
          <Link to="/products" className="btn-primary"><span>Browse Products</span></Link>
        </div>
      </div>
    </div>
  )
}
