import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, MapPin, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { api, jsonBody } from '../services/api'
import type { ApiDeliveryLocation, ApiDeliveryType } from '../types/api'
import { formatMoney } from '../lib/money'
import './styles/admin.css'

type DeliveryLocation = ApiDeliveryLocation & { is_available: boolean }
const deliveryTypes: { id: ApiDeliveryType; label: string }[] = [
  { id: 'motorcycle', label: 'Motorcycle' },
  { id: 'rifan', label: 'Rifan' },
  { id: 'bus', label: 'Bus' },
]

export default function AdminDelivery() {
  const [locations, setLocations] = useState<DeliveryLocation[]>([])
  const [name, setName] = useState('')
  const [fee, setFee] = useState('')
  const [deliveryType, setDeliveryType] = useState<ApiDeliveryType>('motorcycle')
  const [isAvailable, setIsAvailable] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const loadLocations = useCallback(async () => {
    setIsLoading(true)
    try {
      const { locations: rows } = await api<{ locations: DeliveryLocation[] }>('/admin/delivery/locations')
      setLocations(rows)
      setError(null)
    } catch {
      setError('Delivery areas could not be loaded. Check your administrator access and try again.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => { void loadLocations() }, [loadLocations])

  function resetForm() {
    setEditingId(null)
    setName('')
    setFee('')
    setDeliveryType('motorcycle')
    setIsAvailable(true)
  }

  async function submitLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSaving(true)
    setError(null)
    setMessage(null)
    try {
      const body = jsonBody({
        name: name.trim(),
        fee_minor: Number(fee),
        delivery_type: deliveryType,
        is_available: isAvailable,
      })
      if (editingId) {
        await api(`/admin/delivery/locations/${encodeURIComponent(editingId)}`, { method: 'PUT', body })
      } else {
        await api('/admin/delivery/locations', { method: 'POST', body })
      }
      setMessage(editingId ? 'Delivery area updated.' : 'Delivery area added.')
      resetForm()
      await loadLocations()
    } catch (cause) {
      setError(cause instanceof Error && cause.message.toLowerCase().includes('already exists')
        ? 'A delivery area with that name already exists.'
        : 'The delivery area could not be saved. Check its name and price, then try again.')
    } finally {
      setIsSaving(false)
    }
  }

  function editLocation(location: DeliveryLocation) {
    setEditingId(location.id)
    setName(location.name)
    setFee(String(Number(location.fee_minor)))
    setDeliveryType(location.delivery_type)
    setIsAvailable(location.is_available)
    setError(null)
    setMessage(null)
  }

  async function deleteLocation(location: DeliveryLocation) {
    if (!window.confirm(`Delete “${location.name}”? It will no longer appear in checkout.`)) return
    setError(null)
    setMessage(null)
    try {
      await api(`/admin/delivery/locations/${encodeURIComponent(location.id)}`, { method: 'DELETE' })
      setMessage('Delivery area deleted.')
      if (editingId === location.id) resetForm()
      await loadLocations()
    } catch {
      setError('The delivery area could not be deleted. Try again.')
    }
  }

  return (
    <div className="admin-section admin-delivery-page">
      <header className="admin-page-heading">
        <div className="admin-page-heading__title"><Link className="admin-back" to="/admin" aria-label="Back to overview"><ArrowLeft size={21} /></Link><h1>Delivery</h1></div>
      </header>
      <p className="admin-delivery-intro">Set an area, its delivery price, and the delivery type customers choose at checkout. Prices are in Rwandan francs.</p>
      {error && <p className="admin-alert" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}

      <section className="admin-panel admin-delivery-form" aria-labelledby="delivery-form-heading">
        <h2 id="delivery-form-heading">{editingId ? 'Edit delivery area' : 'Add delivery area'}</h2>
        <form onSubmit={(event) => void submitLocation(event)}>
          <label className="admin-delivery-field admin-delivery-field--name">Area or delivery address
            <input required maxLength={100} placeholder="e.g. Kimironko" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="admin-delivery-field">Delivery price (RWF)
            <input required type="number" min="0" max="1000000000000" step="1" inputMode="numeric" placeholder="1500" value={fee} onChange={(event) => setFee(event.target.value)} />
          </label>
          <label className="admin-delivery-field">Delivery type
            <select required value={deliveryType} onChange={(event) => setDeliveryType(event.target.value as ApiDeliveryType)}>
              {deliveryTypes.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
            </select>
          </label>
          <label className="admin-delivery-available"><input type="checkbox" checked={isAvailable} onChange={(event) => setIsAvailable(event.target.checked)} /> Available in checkout</label>
          <div className="admin-delivery-form__actions">
            <button className="admin-button admin-button--primary" type="submit" disabled={isSaving}>{editingId ? <Save size={17} /> : <Plus size={17} />}{isSaving ? 'Saving…' : editingId ? 'Save area' : 'Add area'}</button>
            {editingId && <button className="admin-button" type="button" onClick={resetForm} disabled={isSaving}><X size={17} />Cancel</button>}
          </div>
        </form>
      </section>

      <section className="admin-panel admin-delivery-list" aria-labelledby="delivery-list-heading">
        <div className="admin-delivery-list__heading"><div><h2 id="delivery-list-heading">Delivery areas</h2><p>Only available areas appear in checkout.</p></div><span>{locations.filter((location) => location.is_available).length} available</span></div>
        {isLoading ? <p className="admin-muted" role="status">Loading delivery areas…</p> : locations.length === 0 ? <div className="admin-delivery-empty"><MapPin size={24} /><p>No delivery areas have been added yet.</p></div> : (
          <ul>
            {locations.map((location) => (
              <li key={location.id} className={!location.is_available ? 'is-unavailable' : ''}>
                <div className="admin-delivery-list__name"><MapPin size={17} aria-hidden="true" /><div><strong>{location.name}</strong><span>{deliveryTypes.find((type) => type.id === location.delivery_type)?.label} · {location.is_available ? 'Available' : 'Hidden from checkout'}</span></div></div>
                <strong className="admin-delivery-list__price">{formatMoney(Number(location.fee_minor), 'RWF')}</strong>
                <div className="admin-category-list__actions admin-delivery-list__actions">
                  <button className="admin-icon-button" type="button" onClick={() => editLocation(location)} aria-label={`Edit ${location.name}`}><Pencil size={18} /></button>
                  <button className="admin-icon-button is-danger" type="button" onClick={() => void deleteLocation(location)} aria-label={`Delete ${location.name}`}><Trash2 size={18} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
