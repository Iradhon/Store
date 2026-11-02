import { useId, useRef, useState, useEffect, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowRight, ChevronDown, Filter, RotateCcw, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import type { Product } from '../types'
import { useCart } from '../context/useCart'
import { api } from '../services/api'
import { searchPublishedProducts } from '../services/productService'
import ProductCard from './ProductCard'
import { getAddToCartFeedback } from '../lib/cartFeedback'
import './styles/product.css'

type ProductSort = 'newest' | 'price-ascending' | 'price-descending'

function isProductSort(value: string): value is ProductSort {
  return value === 'newest' || value === 'price-ascending' || value === 'price-descending'
}

interface FilterOption {
  value: string
  label: string
}

interface FilterDropdownProps {
  label: string
  value: string
  options: FilterOption[]
  onChange: (value: string) => void
  icon?: LucideIcon
}

function FilterDropdown({ label, value, options, onChange, icon: Icon }: FilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((option) => option.value === value)),
  )
  const dropdownId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedOption = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    if (!isOpen) return

    function handleOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('pointerdown', handleOutsidePointer)
    return () => document.removeEventListener('pointerdown', handleOutsidePointer)
  }, [isOpen])

  function openDropdown(direction: 1 | -1 = 1) {
    const selectedIndex = options.findIndex((option) => option.value === value)
    const initialIndex = selectedIndex < 0 ? 0 : selectedIndex
    setActiveIndex(
      direction === 1
        ? Math.min(initialIndex, options.length - 1)
        : Math.max(initialIndex, 0),
    )
    setIsOpen(true)
  }

  function chooseOption(index: number) {
    const option = options[index]
    if (!option) return

    onChange(option.value)
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      if (!isOpen) {
        openDropdown(direction)
        return
      }
      setActiveIndex((index) => (index + direction + options.length) % options.length)
      return
    }

    if (event.key === 'Home' && isOpen) {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End' && isOpen) {
      event.preventDefault()
      setActiveIndex(options.length - 1)
    } else if ((event.key === 'Enter' || event.key === ' ') && isOpen) {
      event.preventDefault()
      chooseOption(activeIndex)
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault()
      setIsOpen(false)
    } else if (event.key === 'Tab' && isOpen) {
      setIsOpen(false)
    }
  }

  return (
    <div className="product-filter" ref={containerRef}>
      <button
        ref={triggerRef}
        className="product-filter__trigger"
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={`${dropdownId}-listbox`}
        aria-activedescendant={isOpen ? `${dropdownId}-option-${activeIndex}` : undefined}
        onClick={() => {
          if (isOpen) setIsOpen(false)
          else openDropdown()
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {Icon && <Icon className="product-filter__icon" size={16} aria-hidden="true" />}
        <span className="product-filter__value">{selectedOption?.label ?? label}</span>
        <ChevronDown className="product-filter__chevron" size={16} aria-hidden="true" />
      </button>

      {isOpen && (
        <div
          className="product-filter__menu"
          id={`${dropdownId}-listbox`}
          role="listbox"
          aria-label={label}
        >
          {options.map((option, index) => (
            <div
              className={`product-filter__option${index === activeIndex ? ' is-active' : ''}`}
              id={`${dropdownId}-option-${index}`}
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => chooseOption(index)}
            >
              <span>{option.label}</span>
              {option.value === value && <span aria-hidden="true">✓</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const PAGE_SIZE = 8

export default function Products() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialSearchParam = searchParams.get('search') ?? ''

  const [search, setSearch] = useState(initialSearchParam)
  const [prevSearchParam, setPrevSearchParam] = useState(initialSearchParam)
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState<ProductSort>('newest')
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [categories, setCategories] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [addedNotification, setAddedNotification] = useState<string | null>(null)
  const [notificationTone, setNotificationTone] = useState<'success' | 'alert'>('success')

  // Sync search state if URL search query changes
  if (prevSearchParam !== initialSearchParam) {
    setPrevSearchParam(initialSearchParam)
    setSearch(initialSearchParam)
    setPage(1)
    setProducts([])
  }

  useEffect(() => {
    let active = true
    void api<{ categories: Array<{ name: string }> }>('/categories')
      .then(({ categories: rows }) => { if (active) setCategories(rows.map((row) => row.name)) })
      .catch(() => { if (active) setCategories([]) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    setIsLoading(true)
    setError(null)
    const timer = window.setTimeout(() => {
      void searchPublishedProducts({ page, limit: PAGE_SIZE, search, category, sort })
        .then((result) => {
          if (!active) return
          setProducts((current) => page === 1 ? result.products : [...current, ...result.products])
          setTotal(result.total)
        })
        .catch(() => {
          if (active) setError('Products could not be loaded. Check your connection and try again.')
        })
        .finally(() => { if (active) setIsLoading(false) })
    }, search.trim() ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [page, search, category, sort])

  const { addToCart } = useCart()

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
  }

  function handleClearSearch() {
    setSearch('')
    setPage(1)
    setProducts([])
    if (searchParams.has('search')) {
      const next = new URLSearchParams(searchParams)
      next.delete('search')
      setSearchParams(next)
    }
  }

  function handleAddToCart(product: Product) {
    const feedback = getAddToCartFeedback(product, 1, addToCart(product, 1))
    setNotificationTone(feedback.tone)
    setAddedNotification(feedback.message)
    setTimeout(() => {
      setAddedNotification(null)
    }, 2500)
  }

  function handleLoadMore() {
    if (!isLoading && products.length < total) setPage((current) => current + 1)
  }

  const hasMore = products.length < total

  return (
    <section className="product-directory">
      <div className="product-directory__container">
        {addedNotification && (
          <div className={`product-toast product-toast--${notificationTone}`} role={notificationTone === 'alert' ? 'alert' : 'status'}>
            <span>{addedNotification}</span>
          </div>
        )}

        <header className="product-directory__header">
          <div>
            <h1 className="product-directory__title">All Products</h1>
            <p className="product-directory__description">
              Browse products in the current published catalog.
            </p>
          </div>
        </header>

        <div className="product-toolbar">
          <form className="product-search" role="search" onSubmit={handleSearch}>
            <label className="product-search__field">
              <Search className="product-search__icon" size={18} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); setProducts([]) }}
                placeholder="Search products..."
                aria-label="Search products"
              />
            </label>
            {search && (
              <button
                type="button"
                className="product-search__clear"
                onClick={handleClearSearch}
                aria-label="Clear search"
              >
                Clear
              </button>
            )}
          </form>

          <div className="product-filters">
            <FilterDropdown
              label="Filter by category"
              value={category}
              onChange={(value) => { setCategory(value); setPage(1); setProducts([]) }}
              icon={Filter}
              options={[
                { value: '', label: 'All Categories' },
                ...categories.map((productCategory) => ({
                  value: productCategory,
                  label: productCategory,
                })),
              ]}
            />
            <FilterDropdown
              label="Sort products"
              value={sort}
              onChange={(value) => {
                if (isProductSort(value)) { setSort(value); setPage(1); setProducts([]) }
              }}
              options={[
                { value: 'newest', label: 'Newest' },
                { value: 'price-ascending', label: 'Price: Low to High' },
                { value: 'price-descending', label: 'Price: High to Low' },
              ]}
            />
          </div>
        </div>

        {isLoading && products.length === 0 ? (
          <p role="status">Loading products…</p>
        ) : error && products.length === 0 ? (
          <p role="alert">{error}</p>
        ) : products.length > 0 ? (
          <>
            <div className="product-directory__grid">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onAddToCart={handleAddToCart}
                />
              ))}
            </div>

            {hasMore && (
              <div className="product-load-more">
                <button
                  type="button"
                  className="product-load-more__btn"
                  onClick={handleLoadMore}
                  disabled={isLoading}
                >
                  <span>Load More Products</span>
                  <RotateCcw size={16} className="product-load-more__icon" />
                </button>
                <p className="product-load-more__count">
                  Showing {products.length} of {total} products{isLoading ? ' · Loading more…' : ''}
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="product-empty-state" role="status">
            <h2>
              {search || category ? 'No matching products found' : 'No products currently published'}
            </h2>
            <p>
              {search || category
                ? 'Try changing your search or category filter.'
                : 'The catalog currently has no published products.'}
            </p>
            {(search || category) && (
              <button
                className="product-empty-state__reset"
                type="button"
                onClick={() => {
                  handleClearSearch()
                  setCategory('')
                }}
              >
                Clear filters
              </button>
            )}
          {!search && !category && (
              <Link className="product-empty-state__link" to="/">
                Return to Home
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
