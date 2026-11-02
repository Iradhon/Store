import { useEffect, useState } from 'react'
import { ArrowLeft, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../services/api'
import './styles/admin.css'

interface Customer { id: string; display_name: string | null; phone: string | null; created_at: string }

export default function AdminCustomers() {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [search, setSearch] = useState('')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setIsLoading(true)
    const params = new URLSearchParams({ page: String(page), limit: '25' })
    if (search.trim()) params.set('search', search.trim())
    void api<{ customers: Customer[]; total: number }>(`/admin/customers?${params}`)
      .then((result) => { if (active) { setCustomers(result.customers); setTotal(result.total); setError(null) } })
      .catch(() => { if (active) setError('Could not load customer profiles. Check your administrator access and try again.') })
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [page, search])

  return (
    <section className="admin-section">
      <header className="admin-page-heading">
        <div className="admin-page-heading__title"><Link className="admin-back" to="/admin" aria-label="Back to overview"><ArrowLeft size={21} /></Link><h1>Customers</h1></div>
      </header>
      {error && <p className="admin-alert" role="alert">{error}</p>}
      <div className="admin-toolbar">
        <label className="admin-search"><Search size={18} /><input type="search" placeholder="Search customers..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} aria-label="Search customers" /></label>
        <span className="admin-muted">{total} {total === 1 ? 'customer' : 'customers'}</span>
      </div>
      <div className="admin-panel admin-table-wrap">
        {isLoading ? <p className="admin-table-message" role="status">Loading customers...</p> : customers.length === 0 ? (
          <div className="admin-table-message"><h2>{search ? 'No matching customers' : 'No customer accounts yet'}</h2><p>{search ? 'Try another search.' : 'Customer accounts will appear here after sign-up.'}</p></div>
        ) : (
          <table className="admin-table">
            <thead><tr><th>Customer</th><th>Phone</th><th>Customer ID</th><th>Joined</th></tr></thead>
            <tbody>{customers.map((customer) => (
              <tr key={customer.id}>
                <td><strong>{customer.display_name || 'Unnamed customer'}</strong></td>
                <td>{customer.phone || '—'}</td>
                <td>{customer.id.slice(0, 8).toUpperCase()}</td>
                <td>{new Date(customer.created_at).toLocaleDateString()}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {total > 25 && <div className="admin-toolbar"><button className="admin-button" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span className="admin-muted">Page {page} of {Math.ceil(total / 25)}</span><button className="admin-button" type="button" disabled={page >= Math.ceil(total / 25)} onClick={() => setPage((current) => current + 1)}>Next</button></div>}
    </section>
  )
}
