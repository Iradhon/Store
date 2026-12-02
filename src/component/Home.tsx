import { useEffect, useState } from 'react'
import { ArrowRight, RefreshCw, Shield, ShoppingBag, Truck } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Product } from '../types'
import { useCart } from '../context/useCart'
import { getAddToCartFeedback } from '../lib/cartFeedback'
import { getFeaturedProducts } from '../services/productService'
import ProductCard from './ProductCard'
import './styles/home.css'
import './styles/product.css'

function Home() {
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastTone, setToastTone] = useState<'success' | 'alert'>('success')
  const { addToCart } = useCart()
  const [featuredProducts, setFeaturedProducts] = useState<Product[]>([])
  const [isLoadingFeatured, setIsLoadingFeatured] = useState(true)
  const [featuredError, setFeaturedError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getFeaturedProducts()
      .then((products) => { if (active) setFeaturedProducts(products) })
      .catch((cause) => {
        if (active) setFeaturedError(cause instanceof Error ? cause.message : 'Featured products could not be loaded.')
      })
      .finally(() => { if (active) setIsLoadingFeatured(false) })
    return () => { active = false }
  }, [])

  function handleAddToCart(product: Product) {
    const feedback = getAddToCartFeedback(product, 1, addToCart(product, 1))
    setToastTone(feedback.tone)
    setToastMessage(feedback.message)
    setTimeout(() => {
      setToastMessage(null)
    }, 2500)
  }

  return (
    <div className="home-page">
      {toastMessage && (
        <div className={`product-toast product-toast--${toastTone}`} role={toastTone === 'alert' ? 'alert' : 'status'}>
          <span>{toastMessage}</span>
        </div>
      )}

      <section className="home-hero">
        <div className="home-container home-hero__inner">
          <div className="home-hero__content">
            <h1 className="home-title">Experience Quality, Redefined</h1>

            <p className="home-subtitle">
              Browse products currently available in our catalog.
            </p>

            <div className="home-cta">
              <Link to="/products" className="h-btn home-button">
                <span>Shop Now</span>
                <ArrowRight strokeWidth={2.5} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="home-features" aria-label="Shopping benefits">
        <ul className="home-container home-features__grid">
          <li className="home-feature">
            <span className="home-feature__icon" aria-hidden="true"><Truck /></span>
            <span className="home-feature__content">
              <span className="home-feature__title">Shipping</span>
              <span className="home-feature__text">On all orders</span>
            </span>
          </li>
          <li className="home-feature">
            <span className="home-feature__icon" aria-hidden="true"><Shield /></span>
            <span className="home-feature__content">
              <span className="home-feature__title">Secure Payments</span>
              <span className="home-feature__text">Protected checkout</span>
            </span>
          </li>
          <li className="home-feature">
            <span className="home-feature__icon" aria-hidden="true"><ShoppingBag /></span>
            <span className="home-feature__content">
              <span className="home-feature__title">Quality Products</span>
              <span className="home-feature__text">Curated selection</span>
            </span>
          </li>
          <li className="home-feature">
            <span className="home-feature__icon" aria-hidden="true"><RefreshCw /></span>
            <span className="home-feature__content">
              <span className="home-feature__title">Easy Returns</span>
              <span className="home-feature__text">15-day guarantee</span>
            </span>
          </li>
        </ul>
      </section>

      <section className="products">
        <div className="featured-header">
          <h2 className="product-title">Featured Products</h2>
          <Link className="view-btn" to="/products">
            <span>View All</span>
            <ArrowRight strokeWidth={2.5} />
          </Link>
        </div>
        {isLoadingFeatured && <p role="status">Loading products…</p>}
        {featuredError && <p role="alert">{featuredError}</p>}
        {!isLoadingFeatured && !featuredError && featuredProducts.length === 0 && (
          <p>No featured products are currently published.</p>
        )}
        <div className="product-grid">
          {!isLoadingFeatured && !featuredError && featuredProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onAddToCart={handleAddToCart}
            />
          ))}
        </div>
      </section>

      <section className="create-account">
        <div className="create">
          <h2 className="create-title">Ready to get started?</h2>
          <p className="create-text">Create an account to manage your profile and view account orders.</p>
          <Link to="/auth" className="create-btn">
            Join the Community
          </Link>
        </div>
      </section>
    </div>
  )
}

export default Home
