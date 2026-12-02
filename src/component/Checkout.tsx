import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, Check, MapPin, Phone, ShieldCheck, Smartphone, Store, Truck, UserRound,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useCart } from '../context/useCart'
import type { ApiAddress, ApiDeliveryLocation, ApiDeliveryType } from '../types/api'
import { ApiError, api, jsonBody } from '../services/api'
import { formatMoney } from '../lib/money'
import './styles/checkout.css'

type CheckoutStep = 1 | 2 | 3 | 4 | 5
type OrderType = 'delivery' | 'pickup'
type DeliveryTypeSelection = ApiDeliveryType | ''
type PaymentMethod = 'mtn' | 'airtel'
type PaymentStatus = '' | 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled'
type AddressFields = {
  addressLine1: string
}
type DeliveryCoordinates = {
  latitude: number
  longitude: number
}
type PaymentMethodsResponse = {
  currency: string
  providers: { mtn: { enabled: boolean; currency: string }; airtel: { enabled: boolean; currency: string } }
}
type PaymentResponse = {
  orderId: string
  paymentReference: string
  amountMinor: number
  currency: string
  status: PaymentStatus
}

const steps = ['ORDER TYPE', 'CUSTOMER', 'DELIVERY', 'PAYMENT', 'REVIEW']
const deliveryTypeOptions: { id: ApiDeliveryType; label: string; description: string }[] = [
  { id: 'motorcycle', label: 'Motorcycle', description: 'Direct delivery to your address' },
  { id: 'rifan', label: 'Rifan', description: 'Delivery by Rifan' },
  { id: 'bus', label: 'Bus', description: 'Delivery by bus' },
]
const emptyAddress: AddressFields = { addressLine1: '' }
const paymentStorageKey = 'store.checkout.payment'
const idempotencyStorageKey = 'store.checkout.idempotency'

function parseDeliveryCoordinates(value: string): DeliveryCoordinates | null {
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

function addressToFields(address: ApiAddress): AddressFields {
  return {
    addressLine1: [
      address.address_line_1,
      address.address_line_2,
      address.city,
      address.state_region,
      address.postal_code,
      address.country,
    ].filter(Boolean).join(', '),
  }
}

function savedAddressLabel(address: ApiAddress) {
  return [address.label, address.address_line_1, address.city].filter(Boolean).join(' · ')
}

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

function readStoredPayment(): Partial<PaymentResponse> {
  try {
    const stored = sessionStorage.getItem(paymentStorageKey)
    const payment = stored ? JSON.parse(stored) as Partial<PaymentResponse> : {}
    if (payment.status === 'failed' || payment.status === 'cancelled') {
      sessionStorage.removeItem(paymentStorageKey)
      sessionStorage.removeItem(idempotencyStorageKey)
      return {}
    }
    return payment
  } catch {
    return {}
  }
}

function readIdempotencyKey() {
  try {
    const payment = readStoredPayment()
    if (payment.status === 'failed' || payment.status === 'cancelled' || payment.status === 'succeeded') return newIdempotencyKey()
    return sessionStorage.getItem(idempotencyStorageKey) || newIdempotencyKey()
  } catch {
    return newIdempotencyKey()
  }
}

export default function Checkout() {
  const navigate = useNavigate()
  const { user, isLoading: isAuthLoading } = useAuth()
  const { items, subtotalMinorByCurrency, isCatalogLoading, clearCart } = useCart()
  const [step, setStep] = useState<CheckoutStep>(1)
  const [orderType, setOrderType] = useState<OrderType>('pickup')
  const [deliveryType, setDeliveryType] = useState<DeliveryTypeSelection>('')
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [addresses, setAddresses] = useState<ApiAddress[]>([])
  const [deliveryLocations, setDeliveryLocations] = useState<ApiDeliveryLocation[]>([])
  const [selectedDeliveryLocationId, setSelectedDeliveryLocationId] = useState('')
  const [selectedAddressId, setSelectedAddressId] = useState('')
  const [address, setAddress] = useState<AddressFields>(emptyAddress)
  const [deliveryCoordinates, setDeliveryCoordinates] = useState<DeliveryCoordinates | null>(null)
  const [isGettingLocation, setIsGettingLocation] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [deliveryInstructions, setDeliveryInstructions] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('')
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodsResponse | null>(null)
  const [paymentMethodsError, setPaymentMethodsError] = useState('')
  const [deliveryLocationsError, setDeliveryLocationsError] = useState('')
  const [isAddressLoading, setIsAddressLoading] = useState(false)
  const [addressError, setAddressError] = useState('')
  const [paymentError, setPaymentError] = useState('')
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState(readIdempotencyKey)
  const [storedPayment] = useState(readStoredPayment)
  const [paymentReference, setPaymentReference] = useState(storedPayment.paymentReference ?? '')
  const [checkoutOrderId, setCheckoutOrderId] = useState(storedPayment.orderId ?? '')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(storedPayment.status ?? '')

  useEffect(() => {
    void Promise.all([
      api<PaymentMethodsResponse>('/payments/methods'),
      api<{ locations: ApiDeliveryLocation[] }>('/delivery/locations'),
    ])
      .then(([methods, delivery]) => {
        setPaymentMethods(methods)
        setDeliveryLocations(delivery.locations)
        setPaymentMethod(methods.providers.mtn.enabled ? 'mtn' : '')
      })
      .catch(() => {
        setPaymentMethodsError('Payment options could not be loaded. Refresh checkout to try again.')
        setDeliveryLocationsError('Delivery areas could not be loaded. Try refreshing checkout.')
      })
  }, [])

  useEffect(() => {
    if (!user) return
    setFullName((current) => current || user.fullName || '')
    setPhone((current) => current || user.phone || '')
  }, [user?.id, user?.fullName, user?.phone])

  async function loadAddresses() {
    if (!user) return
    setIsAddressLoading(true)
    setAddressError('')
    try {
      const result = await api<{ addresses: ApiAddress[] }>('/account/addresses')
      setAddresses(result.addresses)
      const preferred = result.addresses.find((item) => item.is_default) ?? result.addresses[0]
      if (preferred) {
        setSelectedAddressId(preferred.id)
        setAddress(addressToFields(preferred))
        setFullName((current) => current || preferred.full_name)
        setPhone((current) => current || preferred.phone)
      }
    } catch {
      setAddressError('Saved addresses could not be loaded. You can enter the delivery address manually.')
    } finally {
      setIsAddressLoading(false)
    }
  }

  useEffect(() => {
    if (isAuthLoading) return
    if (!user) {
      setAddresses([])
      setSelectedAddressId('')
      setAddress(emptyAddress)
      setIsAddressLoading(false)
      return
    }
    void loadAddresses()
  }, [isAuthLoading, user?.id])

  const subtotalEntries = Object.entries(subtotalMinorByCurrency)
  const currencyList = subtotalEntries.length ? subtotalEntries : [['RWF', 0] as [string, number]]
  const isEmpty = items.length === 0
  const deliveryEnabled = deliveryLocations.length > 0
  const selectedDeliveryLocation = deliveryLocations.find((location) => location.id === selectedDeliveryLocationId && location.delivery_type === deliveryType)
  const deliveryTypeOptionsWithAvailability = deliveryTypeOptions.map((option) => ({
    ...option,
    areaCount: deliveryLocations.filter((location) => location.delivery_type === option.id).length,
  }))
  const allPricesInRwf = items.every(({ product }) => product.currency === 'RWF')
  const subtotalRwf = items.reduce((total, item) => total + (item.product.currency === 'RWF' ? item.product.priceMinor * item.quantity : 0), 0)
  const shippingMinor = orderType === 'pickup' ? 0 : Number(selectedDeliveryLocation?.fee_minor ?? 0)
  const totalRwf = subtotalRwf + shippingMinor
  const paymentPending = paymentStatus === 'created' || paymentStatus === 'pending'

  function selectAddress(addressId: string) {
    setSelectedAddressId(addressId)
    const selected = addresses.find((item) => item.id === addressId)
    setAddress(selected ? addressToFields(selected) : emptyAddress)
    setDeliveryCoordinates(null)
    setLocationError('')
  }

  function updateAddress(value: string) {
    setAddress({ addressLine1: value })
    setDeliveryCoordinates(parseDeliveryCoordinates(value))
    if (selectedAddressId) setSelectedAddressId('')
  }

  function captureDeliveryLocation() {
    setLocationError('')
    if (!window.isSecureContext) {
      setLocationError('Location access requires a secure HTTPS connection.')
      return
    }
    if (!navigator.geolocation) {
      setLocationError('Location access is not available in this browser.')
      return
    }

    setIsGettingLocation(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const addressValue = `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`
        setAddress({ addressLine1: addressValue })
        setDeliveryCoordinates(parseDeliveryCoordinates(addressValue))
        setSelectedAddressId('')
        setIsGettingLocation(false)
      },
      (error) => {
        setLocationError(error.code === 1
          ? 'Location permission was denied. You can still enter your delivery address manually.'
          : error.code === 3
            ? 'Could not get your location in time. Try again or enter your address manually.'
            : 'Your location could not be determined. You can still enter your address manually.')
        setIsGettingLocation(false)
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    )
  }

  function continueFromCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setStep(3)
  }

  function continueFromDelivery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (orderType === 'delivery' && (!deliveryEnabled || !deliveryType || !selectedDeliveryLocation)) return
    setStep(4)
  }

  function continueToReview() {
    if (!paymentMethod || !allPricesInRwf || !paymentMethods?.providers[paymentMethod].enabled) return
    setPaymentError('')
    setStep(5)
  }

  async function placeOrder() {
    if (!user) {
      setPaymentError('Sign in to place your order.')
      return
    }
    if (!paymentMethod || !allPricesInRwf || !paymentMethods?.providers[paymentMethod].enabled) return
    if (orderType === 'delivery' && (!deliveryEnabled || !deliveryType || !selectedDeliveryLocation)) {
      setPaymentError('Choose a delivery type and an available area before continuing. Store pickup is free.')
      return
    }

    setIsPaymentSubmitting(true)
    setPaymentError('')
    try {
      const result = await api<PaymentResponse>('/payments/initialize', {
        method: 'POST',
        body: jsonBody({
          idempotencyKey,
          provider: paymentMethod,
          orderType,
          customerName: fullName,
          phone,
          address: orderType === 'delivery' ? { ...address, ...(deliveryCoordinates ?? {}) } : undefined,
          deliveryType: orderType === 'delivery' ? deliveryType : undefined,
          deliveryLocationId: orderType === 'delivery' ? selectedDeliveryLocationId : undefined,
          deliveryInstructions,
          items: items.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        }),
      })
      setCheckoutOrderId(result.orderId)
      setPaymentReference(result.paymentReference)
      setPaymentStatus(result.status)
      try { sessionStorage.setItem(paymentStorageKey, JSON.stringify(result)) } catch { /* Current page can still poll. */ }
      setStep(5)
    } catch (error) {
      setPaymentError(error instanceof ApiError ? error.message : 'The payment request could not be started. Try again.')
    } finally {
      setIsPaymentSubmitting(false)
    }
  }

  function retryFailedPayment() {
    const nextKey = newIdempotencyKey()
    setIdempotencyKey(nextKey)
    setPaymentReference('')
    setCheckoutOrderId('')
    setPaymentStatus('')
    setPaymentError('')
    try {
      sessionStorage.setItem(idempotencyStorageKey, nextKey)
      sessionStorage.removeItem(paymentStorageKey)
    } catch { /* A fresh in-memory key is enough for this page. */ }
    setStep(4)
  }

  useEffect(() => {
    try { sessionStorage.setItem(idempotencyStorageKey, idempotencyKey) } catch { /* Checkout remains usable without session storage. */ }
  }, [idempotencyKey])

  useEffect(() => {
    if (!paymentReference || !paymentPending) return
    let active = true
    let timer: number | undefined
    const poll = async () => {
      try {
        const result = await api<PaymentResponse>(`/payments/${encodeURIComponent(paymentReference)}`)
        if (!active) return
        setPaymentStatus(result.status)
        setCheckoutOrderId(result.orderId)
        setPaymentError('')
        try { sessionStorage.setItem(paymentStorageKey, JSON.stringify(result)) } catch { /* Current page can still continue. */ }
        if (result.status === 'succeeded') {
          const nextKey = newIdempotencyKey()
          clearCart()
          try {
            sessionStorage.setItem(idempotencyStorageKey, nextKey)
            sessionStorage.removeItem(paymentStorageKey)
          } catch { /* Current page can still finish navigation. */ }
          navigate(`/orders/${result.orderId}`, { replace: true })
          return
        }
        if (result.status === 'pending' || result.status === 'created') timer = window.setTimeout(poll, 3000)
      } catch {
        if (active) {
          setPaymentError('Still waiting for the payment provider. We will keep checking; do not pay again.')
          timer = window.setTimeout(poll, 5000)
        }
      }
    }
    void poll()
    return () => {
      active = false
      if (timer) window.clearTimeout(timer)
    }
  }, [paymentReference, paymentPending])

  useEffect(() => {
    if (paymentStatus !== 'succeeded' || !checkoutOrderId) return
    clearCart()
    navigate(`/orders/${checkoutOrderId}`, { replace: true })
  }, [paymentStatus, checkoutOrderId])

  function renderStepContent() {
    if (step === 1) {
      return (
        <section className="checkout-panel" aria-labelledby="checkout-step-heading">
          <h2 id="checkout-step-heading" className="checkout-panel__title">Step 1: Select order type</h2>
          <div className="checkout-choice-grid">
            <button
              type="button"
              className={'checkout-choice' + (orderType === 'delivery' ? ' checkout-choice--selected' : '')}
              aria-pressed={orderType === 'delivery'}
              disabled={!deliveryEnabled}
              onClick={() => { setOrderType('delivery'); setDeliveryType(''); setSelectedDeliveryLocationId('') }}
            >
              <Truck size={31} aria-hidden="true" />
              <span className="checkout-choice__title">Delivery</span>
              <span className="checkout-choice__description">{deliveryEnabled ? 'Choose a delivery method and destination' : 'Unavailable until a delivery price is set'}</span>
            </button>
            <button
              type="button"
              className={'checkout-choice' + (orderType === 'pickup' ? ' checkout-choice--selected' : '')}
              aria-pressed={orderType === 'pickup'}
              onClick={() => { setOrderType('pickup'); setDeliveryType(''); setSelectedDeliveryLocationId('') }}
            >
              <Store size={31} aria-hidden="true" />
              <span className="checkout-choice__title">Store pickup</span>
              <span className="checkout-choice__description">Pick up directly at our store (free)</span>
            </button>
          </div>
          {orderType === 'delivery' && (
            <fieldset className="checkout-delivery-type-options" aria-label="Choose a delivery type">
              <legend>Choose delivery type <span aria-hidden="true">*</span></legend>
              <div className="checkout-delivery-type-options__grid">
                {deliveryTypeOptionsWithAvailability.map(({ id, label, description, areaCount }) => (
                  <button
                    key={id}
                    type="button"
                    className={'checkout-delivery-type' + (deliveryType === id ? ' checkout-delivery-type--selected' : '')}
                    aria-pressed={deliveryType === id}
                    disabled={areaCount === 0}
                    onClick={() => { setDeliveryType(id); setSelectedDeliveryLocationId('') }}
                  >
                    <span className="checkout-delivery-type__title">{label}</span>
                    <span className="checkout-delivery-type__description">{areaCount ? description : 'Not available yet'}</span>
                    <span className="checkout-delivery-type__count">{areaCount} {areaCount === 1 ? 'area' : 'areas'}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {paymentMethodsError && <p className="checkout-error" role="alert">{paymentMethodsError}</p>}
          {deliveryLocationsError && orderType === 'delivery' && <p className="checkout-error" role="alert">{deliveryLocationsError}</p>}
          <div className="checkout-panel__actions checkout-panel__actions--end">
            <button type="button" className="checkout-button checkout-button--primary" disabled={!paymentMethods || (orderType === 'delivery' && (!deliveryType || !deliveryLocations.some((location) => location.delivery_type === deliveryType)))} onClick={() => setStep(2)}>
              Continue to Step 2 <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>
        </section>
      )
    }

    if (step === 2) {
      return (
        <form className="checkout-panel" aria-labelledby="checkout-step-heading" onSubmit={continueFromCustomer}>
          <h2 id="checkout-step-heading" className="checkout-panel__title">Step 2: Contact details</h2>
          <div className="checkout-fields">
            <label className="checkout-field checkout-field--full">
              Full name <span aria-hidden="true">*</span>
              <span className="checkout-input-wrap">
                <UserRound size={17} aria-hidden="true" />
                <input autoComplete="name" maxLength={120} required value={fullName} onChange={(event) => setFullName(event.target.value)} />
              </span>
            </label>
            <label className="checkout-field checkout-field--full">
              Rwanda phone number <span aria-hidden="true">*</span>
              <span className="checkout-input-wrap">
                <Phone size={17} aria-hidden="true" />
                <input type="tel" autoComplete="tel" maxLength={30} minLength={7} required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0788 123 456" />
              </span>
              <span className="checkout-field__hint">MTN Mobile Money will send an approval prompt to this number.</span>
            </label>
          </div>
          <div className="checkout-panel__actions">
            <button type="button" className="checkout-button checkout-button--secondary" onClick={() => setStep(1)}>Back</button>
            <button type="submit" className="checkout-button checkout-button--primary">Continue to Step 3 <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
        </form>
      )
    }

    if (step === 3) {
      return (
        <form className="checkout-panel" aria-labelledby="checkout-step-heading" onSubmit={continueFromDelivery}>
          <h2 id="checkout-step-heading" className="checkout-panel__title">
            {orderType === 'delivery' ? 'Step 3: Delivery address' : 'Step 3: Pickup details'}
          </h2>
          {orderType === 'pickup' ? (
            <div className="checkout-pickup-note">
              <span className="checkout-pickup-note__icon"><Store size={21} aria-hidden="true" /></span>
              <div className="checkout-pickup-note__copy">
                <h3>Store pickup selected</h3>
                <p>Your order will be ready for pickup at our store. We will call you at <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone || 'your phone number'}</a> when it is ready.</p>
              </div>
            </div>
          ) : (
            <>
              {deliveryLocationsError && <p className="checkout-error" role="alert">{deliveryLocationsError}</p>}
              {deliveryType && deliveryLocations.some((location) => location.delivery_type === deliveryType) && (
                <label className="checkout-field checkout-field--full checkout-delivery-location">
                  Kigali area / sector <span aria-hidden="true">*</span>
                  <select required value={selectedDeliveryLocationId} onChange={(event) => setSelectedDeliveryLocationId(event.target.value)}>
                    <option value="">Choose a delivery area</option>
                    {deliveryLocations.filter((location) => location.delivery_type === deliveryType).map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name} — {formatMoney(Number(location.fee_minor), 'RWF')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!deliveryType && <p className="checkout-inline-status">Choose a delivery type in Step 1 before selecting your area.</p>}
              {deliveryType && !deliveryLocations.some((location) => location.delivery_type === deliveryType) && <p className="checkout-error" role="alert">This delivery type has no available areas. Go back and choose another type.</p>}
              {user && addresses.length > 0 && (
                <label className="checkout-field checkout-field--full checkout-saved-address">
                  Saved address
                  <select value={selectedAddressId} onChange={(event) => selectAddress(event.target.value)}>
                    <option value="">Enter a different address</option>
                    {addresses.map((item) => <option key={item.id} value={item.id}>{savedAddressLabel(item)}</option>)}
                  </select>
                </label>
              )}
              {isAddressLoading && <p className="checkout-inline-status" role="status">Loading saved addresses...</p>}
              {addressError && <div className="checkout-address-error" role="status"><span>{addressError}</span><button type="button" onClick={() => void loadAddresses()}>Retry</button></div>}
              <div className="checkout-fields">
                <label className="checkout-field checkout-field--full">
                  Specific address / street / house number <span aria-hidden="true">*</span>
                  <input autoComplete="off" maxLength={500} placeholder="e.g. KG 17 Ave House 42, near Military Hospital or -1.944100, 30.061900" required value={address.addressLine1} onChange={(event) => updateAddress(event.target.value)} />
                  <span className="checkout-field__hint">Using your location fills editable coordinates here. Keep them in this field to include a map pin.</span>
                </label>
                <div className="checkout-location-capture checkout-field--full">
                  <button type="button" className="checkout-button checkout-button--secondary" onClick={captureDeliveryLocation} disabled={isGettingLocation}>
                    <MapPin size={16} aria-hidden="true" /> {isGettingLocation ? 'Getting location...' : deliveryCoordinates ? 'Update current location' : 'Use my current location'}
                  </button>
                  <p className="checkout-location-capture__privacy">Optional. Your one-time location is added to the address field and attached to this order only.</p>
                  {locationError && <p className="checkout-error" role="alert">{locationError}</p>}
                  {deliveryCoordinates && (
                    <div className="checkout-location-capture__confirmation" role="status">
                      <span>Delivery pin saved: {deliveryCoordinates.latitude.toFixed(5)}, {deliveryCoordinates.longitude.toFixed(5)}</span>
                      <a href={`https://www.openstreetmap.org/?mlat=${deliveryCoordinates.latitude}&mlon=${deliveryCoordinates.longitude}#map=18/${deliveryCoordinates.latitude}/${deliveryCoordinates.longitude}`} target="_blank" rel="noreferrer">Check pin on map</a>
                      <button type="button" onClick={() => setDeliveryCoordinates(null)}>Remove pin</button>
                    </div>
                  )}
                </div>
                <label className="checkout-field checkout-field--full">Delivery instructions <span className="checkout-field__optional">(optional)</span><textarea rows={3} maxLength={500} placeholder="e.g. Ring gate bell, or call when rider reaches the pharmacy" value={deliveryInstructions} onChange={(event) => setDeliveryInstructions(event.target.value)} /></label>
              </div>
            </>
          )}
          <div className={'checkout-panel__actions' + (orderType === 'pickup' ? ' checkout-panel__actions--pickup' : '')}>
            <button type="button" className="checkout-button checkout-button--secondary" onClick={() => setStep(2)}>Back</button>
            <button type="submit" className="checkout-button checkout-button--primary" disabled={orderType === 'delivery' && (!deliveryEnabled || !deliveryType || !selectedDeliveryLocation)}>Continue to Step 4 <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
        </form>
      )
    }

    if (step === 4) {
      const options: { id: PaymentMethod; title: string; description: string; enabled: boolean }[] = [
        { id: 'mtn', title: 'MTN Mobile Money', description: paymentMethods?.providers.mtn.enabled ? 'Approve the payment prompt on your phone.' : 'MTN merchant setup is not complete yet.', enabled: paymentMethods?.providers.mtn.enabled ?? false },
        { id: 'airtel', title: 'Airtel Money', description: 'Airtel merchant integration is not configured yet.', enabled: false },
      ]
      return (
        <section className="checkout-panel" aria-labelledby="checkout-step-heading">
          <h2 id="checkout-step-heading" className="checkout-panel__title">Step 4: Payment method</h2>
          {!allPricesInRwf && <p className="checkout-error" role="alert">Mobile Money checkout currently requires every product to be priced in RWF.</p>}
          {paymentMethodsError && <p className="checkout-error" role="alert">{paymentMethodsError}</p>}
          <fieldset className="checkout-payment-options" aria-label="Payment method">
            {options.map(({ id, title, description, enabled }) => (
              <label key={id} className={'checkout-payment-option' + (paymentMethod === id ? ' checkout-payment-option--selected' : '') + (!enabled ? ' checkout-payment-option--disabled' : '')}>
                <input type="radio" name="checkout-payment-method" value={id} checked={paymentMethod === id} disabled={!enabled} onChange={() => setPaymentMethod(id)} />
                <span className="checkout-payment-option__radio" aria-hidden="true">{paymentMethod === id && <span />}</span>
                <span className="checkout-payment-option__copy">
                  <span className="checkout-payment-option__title">{title}{!enabled && <span className="checkout-payment-option__badge checkout-payment-option__badge--muted">COMING SOON</span>}</span>
                  <span className="checkout-payment-option__description">{description}</span>
                </span>
                <Smartphone className="checkout-payment-option__icon" size={19} aria-hidden="true" />
              </label>
            ))}
          </fieldset>
          <p className="checkout-payment-note" role="status">After you continue, MTN will send an approval prompt to your phone. Your order is confirmed only after the provider verifies payment.</p>
          <div className="checkout-panel__actions">
            <button type="button" className="checkout-button checkout-button--secondary" onClick={() => setStep(3)}>Back</button>
            <button type="button" className="checkout-button checkout-button--primary" disabled={!paymentMethod || !allPricesInRwf || !paymentMethods?.providers[paymentMethod].enabled} onClick={continueToReview}>Continue to Step 5 <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
        </section>
      )
    }

    return (
      <section className="checkout-panel" aria-labelledby="checkout-step-heading">
        <h2 id="checkout-step-heading" className="checkout-panel__title">Step 5: Review order</h2>
        <div className="checkout-review-grid">
          <div><span>Order type</span><strong>{orderType === 'pickup' ? 'Store pickup · Free' : deliveryTypeOptions.find((option) => option.id === deliveryType)?.label ?? 'Delivery'}</strong></div>
          <div><span>Customer</span><strong>{fullName} · {phone}</strong></div>
          {orderType === 'delivery' && <div><span>Delivery area</span><strong>{selectedDeliveryLocation?.name ?? 'Choose an area'}</strong></div>}
          {orderType === 'delivery' && <div><span>Delivery address</span><strong>{address.addressLine1}</strong></div>}
          {orderType === 'delivery' && deliveryCoordinates && <div><span>Delivery pin</span><strong><a href={`https://www.openstreetmap.org/?mlat=${deliveryCoordinates.latitude}&mlon=${deliveryCoordinates.longitude}#map=18/${deliveryCoordinates.latitude}/${deliveryCoordinates.longitude}`} target="_blank" rel="noreferrer">Captured · check on map</a></strong></div>}
          <div><span>Payment method</span><strong>{paymentMethod === 'mtn' ? 'MTN Mobile Money' : 'Airtel Money'}</strong></div>
        </div>

        {!user && <p className="checkout-error" role="alert">Sign in before placing your order. <Link to="/auth">Sign in</Link></p>}
        {paymentError && <p className="checkout-error" role="alert">{paymentError}</p>}
        {paymentPending && <p className="checkout-payment-pending" role="status"><Smartphone size={18} aria-hidden="true" /> Waiting for you to approve the payment request on your phone. Keep this page open.</p>}
        {paymentStatus === 'failed' && <p className="checkout-error" role="alert">The payment was declined or cancelled. Your cart is unchanged; you can try again.</p>}
        {paymentStatus === 'succeeded' && <p className="checkout-success" role="status">Payment confirmed. Opening your order...</p>}

        {!paymentReference && (
          <div className="checkout-panel__actions">
            <button type="button" className="checkout-button checkout-button--secondary" onClick={() => setStep(4)}>Back</button>
            <button type="button" className="checkout-button checkout-button--primary" disabled={!user || isPaymentSubmitting || !paymentMethod || !allPricesInRwf || !paymentMethods?.providers[paymentMethod].enabled} onClick={() => void placeOrder()}>
              {isPaymentSubmitting ? 'Starting payment...' : `Pay ${formatMoney(totalRwf, 'RWF')} with ${paymentMethod === 'mtn' ? 'MTN' : 'Airtel'}`}
              {!isPaymentSubmitting && <ArrowRight size={17} aria-hidden="true" />}
            </button>
          </div>
        )}
        {paymentStatus === 'failed' && <div className="checkout-panel__actions checkout-panel__actions--end"><button type="button" className="checkout-button checkout-button--primary" onClick={retryFailedPayment}>Try another payment</button></div>}
        {paymentReference && !paymentPending && paymentStatus !== 'failed' && paymentStatus !== 'succeeded' && <p className="checkout-inline-status" role="status">Checking payment status...</p>}
        {checkoutOrderId && paymentPending && <p className="checkout-inline-status">Order reference: {checkoutOrderId}</p>}
      </section>
    )
  }

  if (isCatalogLoading || (isAuthLoading && !user)) {
    return <section className="checkout-page" role="status">Preparing your checkout...</section>
  }

  if (isEmpty) {
    return (
      <section className="checkout-page">
        <div className="checkout-empty__card">
          <h1>Your cart is empty</h1>
          <p>Add products to your cart before starting checkout.</p>
          <Link className="checkout-button checkout-button--primary" to="/products">Continue shopping</Link>
        </div>
      </section>
    )
  }

  return (
    <main className="checkout-page">
      <div className="checkout-container">
        <header className="checkout-header">
          <Link className="checkout-back-link" to="/cart"><ArrowLeft size={16} aria-hidden="true" /> Back to Cart</Link>
          <h1>Checkout</h1>
          <span className="checkout-step-count">Step {step} of 5</span>
        </header>

        <nav className="checkout-stepper" aria-label="Checkout progress">
          {steps.map((stepLabel, index) => {
            const stepNumber = index + 1
            const label = stepNumber === 3 && orderType === 'pickup' ? 'PICKUP' : stepLabel
            const isCurrent = stepNumber === step
            const isComplete = stepNumber < step
            const canGoBack = isComplete && stepNumber <= 4 && !paymentReference
            return (
              <button
                key={stepNumber}
                type="button"
                className={'checkout-stepper__step' + (isCurrent ? ' checkout-stepper__step--current' : '') + (isComplete ? ' checkout-stepper__step--complete' : '')}
                aria-current={isCurrent ? 'step' : undefined}
                disabled={!isCurrent && !canGoBack}
                onClick={() => canGoBack && setStep(stepNumber as CheckoutStep)}
              >
                {isComplete && <Check size={14} aria-hidden="true" />}
                {label}
              </button>
            )
          })}
        </nav>

        <div className="checkout-layout">
          <div className="checkout-main">{renderStepContent()}</div>
          <aside className="checkout-sidebar">
            <section className="checkout-summary-card" aria-labelledby="checkout-summary-heading">
              <h2 id="checkout-summary-heading">Order summary ({items.reduce((count, item) => count + item.quantity, 0)})</h2>
              <div className="checkout-summary-items">
                {items.map(({ product, quantity }) => (
                  <div className="checkout-summary-item" key={product.id}>
                    <span className="checkout-summary-item__name">{quantity} × {product.name}</span>
                    <strong>{formatMoney(product.priceMinor * quantity, product.currency)}</strong>
                  </div>
                ))}
              </div>
              <div className="checkout-summary-totals">
                {currencyList.map(([currency, amountMinor]) => (
                  <div className="checkout-summary-row" key={'subtotal-' + currency}>
                    <span>Subtotal{currencyList.length > 1 ? ` (${currency})` : ''}</span>
                    <span>{formatMoney(amountMinor, currency)}</span>
                  </div>
                ))}
                {orderType === 'delivery' && (
                  <div className="checkout-summary-row">
                    <span>Delivery type</span>
                    <span>{deliveryTypeOptions.find((option) => option.id === deliveryType)?.label ?? 'Choose a type'}</span>
                  </div>
                )}
                {orderType === 'delivery' && (
                  <div className="checkout-summary-row">
                    <span>Delivery area</span>
                    <span>{selectedDeliveryLocation?.name ?? 'Choose an area'}</span>
                  </div>
                )}
                <div className="checkout-summary-row">
                  <span>{orderType === 'pickup' ? 'Pickup fee' : 'Delivery fee'}</span>
                  <span>{orderType === 'pickup' ? 'Free' : selectedDeliveryLocation ? formatMoney(Number(selectedDeliveryLocation.fee_minor), 'RWF') : deliveryEnabled ? 'Choose an area' : 'Not configured'}</span>
                </div>
                <div className="checkout-summary-total">
                  <div className="checkout-summary-row">
                    <strong>Total</strong>
                    <strong>{allPricesInRwf ? formatMoney(totalRwf, 'RWF') : 'RWF pricing required'}</strong>
                  </div>
                </div>
              </div>
              {orderType === 'delivery' && !deliveryEnabled && <p className="checkout-summary-note">Delivery areas are not configured yet. Store pickup is free.</p>}
            </section>
            <section className="checkout-secure-card">
              <ShieldCheck size={18} aria-hidden="true" />
              <div><h2>Secure Mobile Money checkout</h2><p>Payment is confirmed by the provider before an order is marked paid.</p></div>
            </section>
            {step === 3 && orderType === 'delivery' && <p className="checkout-sidebar-hint"><MapPin size={15} aria-hidden="true" /> Delivery details are used for this checkout.</p>}
          </aside>
        </div>
      </div>
    </main>
  )
}
