import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import {
  Lock,
  Mail,
  User as UserIcon,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import './styles/auth.css'

function formatCooldown(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return minutes > 0
    ? minutes + 'm ' + String(remainingSeconds).padStart(2, '0') + 's'
    : remainingSeconds + 's'
}

export default function Auth() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [cooldownRemaining, setCooldownRemaining] = useState(0)
  const [resetRequestSent, setResetRequestSent] = useState(false)

  const { user, isLoading: isAuthLoading, isConfigured, passwordRecoveryStatus, passwordRecoveryError, passwordRecoveryCanRetry, clearPasswordRecovery, signIn, signUp, requestPasswordReset, verifyPasswordResetCode, updatePassword, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    if (cooldownRemaining <= 0) return
    const timer = window.setTimeout(() => {
      setCooldownRemaining((remaining) => Math.max(0, remaining - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [cooldownRemaining])

  // Find redirect destination or default to home
  const from = (location.state as { from?: string })?.from || '/'

  const hasResetQuery = new URLSearchParams(location.search).get('reset') === '1'
  const isPasswordRecoveryRequested = hasResetQuery || passwordRecoveryStatus !== 'none'
  const isPasswordRecovery = Boolean(user) && (
    passwordRecoveryStatus === 'active'
    || (passwordRecoveryStatus === 'none' && hasResetQuery)
  )

  async function handlePasswordReset() {
    if (cooldownRemaining > 0) return
    if (!email.trim()) {
      setErrorMessage('Enter your email address first.')
      return
    }

    setErrorMessage(null)
    setSuccessMessage(null)
    setResetRequestSent(false)
    setIsSubmitting(true)
    const result = await requestPasswordReset(email)
    setIsSubmitting(false)
    if (!result.success) {
      if (result.code === 'EMAIL_RATE_LIMITED') {
        setErrorMessage('The email service has reached its sending limit. This affects reset emails to all addresses, so changing the email will not help. Try again later or configure custom SMTP in Supabase.')
      } else if (result.code === 'RATE_LIMITED') {
        setErrorMessage('Too many account requests came from this network recently. The cooldown applies to all email addresses; please wait for it to finish.')
      } else {
        setErrorMessage(result.error || 'Could not send the password reset email.')
      }
      if (result.retryAfterSeconds) setCooldownRemaining(Math.max(1, Math.min(3600, result.retryAfterSeconds)))
      return
    }
    setSuccessMessage('If an account exists for that address, a password reset code has been sent.')
    setResetRequestSent(true)
  }

  async function handleRecoveryCodeSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (cooldownRemaining > 0) return
    setErrorMessage(null)
    setSuccessMessage(null)
    setIsSubmitting(true)
    const result = await verifyPasswordResetCode(email, recoveryCode)
    setIsSubmitting(false)
    if (!result.success) {
      setErrorMessage(result.error || 'The reset code could not be verified.')
      if (result.retryAfterSeconds) setCooldownRemaining(Math.max(1, Math.min(3600, result.retryAfterSeconds)))
      return
    }
    setRecoveryCode('')
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (cooldownRemaining > 0) return
    setErrorMessage(null)
    setSuccessMessage(null)
    setIsSubmitting(true)

    try {
      if (isPasswordRecovery) {
        const result = await updatePassword(password, true)
        if (!result.success) {
          setErrorMessage(result.retryAfterSeconds ? 'Too many account requests. Please wait before trying again.' : result.error || 'Failed to update your password.')
          if (result.retryAfterSeconds) setCooldownRemaining(Math.max(1, Math.min(3600, result.retryAfterSeconds)))
          setIsSubmitting(false)
        } else {
          setPassword('')
          setRecoveryCode('')
          setResetRequestSent(false)
          setMode('signin')
          setIsSubmitting(false)
          setSuccessMessage('Password updated. Sign in with your new password.')
          navigate('/auth', { replace: true })
        }
      } else if (mode === 'reset') {
        await handlePasswordReset()
      } else if (mode === 'signin') {
        const result = await signIn(email, password)
        if (!result.success) {
          setErrorMessage(result.retryAfterSeconds ? 'Too many account requests. Please wait before trying again.' : result.error || 'Failed to sign in. Please verify your credentials.')
          if (result.retryAfterSeconds) setCooldownRemaining(Math.max(1, Math.min(3600, result.retryAfterSeconds)))
          setIsSubmitting(false)
        } else {
          setSuccessMessage('Welcome back! Redirecting...')
          setTimeout(() => {
            navigate(from, { replace: true })
          }, 600)
        }
      } else {
        const result = await signUp(email, password, fullName)
        if (!result.success) {
          setErrorMessage(result.retryAfterSeconds ? 'Too many account requests. Please wait before trying again.' : result.error || 'Failed to create account. Please try again.')
          if (result.retryAfterSeconds) setCooldownRemaining(Math.max(1, Math.min(3600, result.retryAfterSeconds)))
          setIsSubmitting(false)
        } else if (result.needsEmailConfirmation) {
          setSuccessMessage('Check your email to confirm your account before signing in.')
          setIsSubmitting(false)
        } else {
          setSuccessMessage('Account created successfully! Redirecting...')
          setTimeout(() => {
            navigate(from, { replace: true })
          }, 800)
        }
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred.')
      setIsSubmitting(false)
    }
  }

  if (isAuthLoading) {
    return <main className="auth-page"><p role="status">Loading account…</p></main>
  }

  if (isPasswordRecoveryRequested && !isPasswordRecovery) {
    return (
      <main className="auth-page">
        <div className="auth-card auth-card--signed-in">
          <div className="auth-signed-in__icon auth-recovery__icon">
            <AlertCircle size={36} />
          </div>
          <h2>Password reset link unavailable</h2>
          <p className="auth-signed-in__email">{passwordRecoveryError ?? 'This link may have expired or already been used. Request a new link to continue.'}</p>
          <div className="auth-signed-in__actions">
            {passwordRecoveryCanRetry && (
              <button
                type="button"
                className="auth-btn auth-btn--secondary"
                onClick={() => window.location.reload()}
              >
                Retry link verification
              </button>
            )}
            <button
              type="button"
              className="auth-btn auth-btn--primary"
              onClick={() => {
                clearPasswordRecovery()
                setMode('reset')
                setErrorMessage(null)
                setSuccessMessage(null)
                navigate('/auth', { replace: true })
              }}
            >
              Request a new reset link
            </button>
            <Link to="/auth" className="auth-btn auth-btn--secondary" onClick={clearPasswordRecovery}>Return to sign in</Link>
          </div>
        </div>
      </main>
    )
  }

  if (user && !isPasswordRecovery) {
    return (
      <main className="auth-page">
        <div className="auth-card auth-card--signed-in">
          <div className="auth-signed-in__icon">
            <CheckCircle2 size={40} />
          </div>
          <h2>You are signed in</h2>
          <p className="auth-signed-in__email">
            Signed in as <strong>{user.email}</strong>
            {user.fullName && <span> ({user.fullName})</span>}
          </p>
          <div className="auth-signed-in__actions">
            <Link to="/account" className="auth-btn auth-btn--primary">
              Go to My Account
            </Link>
            <button
              type="button"
              className="auth-btn auth-btn--secondary"
              onClick={() => signOut()}
            >
              Sign Out
            </button>
          </div>
        </div>
      </main>
    )
  }

  if (mode === 'reset' && resetRequestSent && !isPasswordRecovery) {
    return (
      <main className="auth-page">
        <div className="auth-card auth-card--signed-in">
          <div className="auth-signed-in__icon">
            <ShieldCheck size={36} />
          </div>
          <h2>Enter your reset code</h2>
          <p className="auth-signed-in__email">
            If an account exists for <strong>{email}</strong>, a numeric reset code will arrive by email. Enter it below. For your security, we can’t confirm whether an address is registered.
          </p>
          {errorMessage && (
            <div className="auth-alert auth-alert--error" role="alert">
              <AlertCircle size={18} />
              <span>{errorMessage}</span>
            </div>
          )}
          <form className="auth-form" onSubmit={handleRecoveryCodeSubmit}>
            <div className="auth-field">
              <label htmlFor="auth-recovery-code">Email verification code</label>
              <div className="auth-input-wrap">
                <ShieldCheck className="auth-input-icon" size={18} />
                <input
                  id="auth-recovery-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6,10}"
                  minLength={6}
                  maxLength={10}
                  required
                  placeholder="Enter the code from your email"
                  value={recoveryCode}
                  onChange={(event) => setRecoveryCode(event.target.value.replace(/\D/g, '').slice(0, 10))}
                  aria-describedby="auth-recovery-code-hint"
                />
              </div>
              <p className="auth-field__hint" id="auth-recovery-code-hint">Enter the numeric code exactly as shown in the email.</p>
            </div>
            <button type="submit" className="auth-submit-btn" disabled={isSubmitting || !isConfigured || cooldownRemaining > 0}>
              {cooldownRemaining > 0
                ? <span>Try again in {formatCooldown(cooldownRemaining)}</span>
                : <span>{isSubmitting ? 'Verifying code...' : 'Verify code'}</span>}
              {!isSubmitting && cooldownRemaining === 0 && <ArrowRight size={16} />}
            </button>
          </form>
          <div className="auth-signed-in__actions">
            <button
              type="button"
              className="auth-btn auth-btn--secondary"
              onClick={() => {
                setResetRequestSent(false)
                setRecoveryCode('')
                setErrorMessage(null)
                setSuccessMessage(null)
              }}
            >
              Change email address
            </button>
            <button
              type="button"
              className="auth-btn auth-btn--secondary"
              onClick={() => {
                setResetRequestSent(false)
                setRecoveryCode('')
                setErrorMessage(null)
                setSuccessMessage(null)
                setMode('signin')
              }}
            >
              Return to sign in
            </button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <div className="auth-container">
        {/* Account service status */}
        <div className="auth-status-pill">
          <UserIcon size={14} />
          <span>{isConfigured ? 'Account access active' : 'Account access unavailable'}</span>
        </div>

        <div className="auth-card">
          {/* Tabs */}
          {!isPasswordRecovery && mode !== 'reset' && <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={`auth-tab ${mode === 'signin' ? 'auth-tab--active' : ''}`}
              onClick={() => {
                setMode('signin')
                setErrorMessage(null)
                setSuccessMessage(null)
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-tab ${mode === 'signup' ? 'auth-tab--active' : ''}`}
              onClick={() => {
                setMode('signup')
                setErrorMessage(null)
                setSuccessMessage(null)
              }}
            >
              Create Account
            </button>
          </div>}

          {mode === 'reset' && !isPasswordRecovery && (
            <button type="button" className="auth-forgot-link" onClick={() => setMode('signin')}>
              Return to sign in
            </button>
          )}

          <div className="auth-header">
            <h1 className="auth-title">
              {isPasswordRecovery ? 'Choose a New Password' : mode === 'signin' ? 'Welcome Back' : mode === 'reset' ? 'Reset Your Password' : 'Create an Account'}
            </h1>
            <p className="auth-subtitle">
              {isPasswordRecovery
                ? 'Enter a new password for your account.'
                : mode === 'reset'
                  ? 'Enter your account email and we will send a password reset code.'
                  : mode === 'signin'
                ? 'Enter your credentials to access your account and orders.'
                : 'Create an account to manage your profile and future orders.'}
            </p>
          </div>

          {/* Feedback messages */}
          {!isConfigured && (
            <div className="auth-alert auth-alert--error" role="alert">
              <AlertCircle size={18} />
              <span>Set the Supabase project URL and publishable key in the environment to enable account access.</span>
            </div>
          )}

          {errorMessage && (
            <div className="auth-alert auth-alert--error" role="alert">
              <AlertCircle size={18} />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="auth-alert auth-alert--success" role="status">
              <CheckCircle2 size={18} />
              <span>{successMessage}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            {mode === 'signup' && !isPasswordRecovery && (
              <div className="auth-field">
                <label htmlFor="auth-fullName">Full Name</label>
                <div className="auth-input-wrap">
                  <UserIcon className="auth-input-icon" size={18} />
                  <input
                    id="auth-fullName"
                    type="text"
                    required
                    placeholder="Jane Doe"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    autoComplete="name"
                  />
                </div>
              </div>
            )}

            {!isPasswordRecovery && <div className="auth-field">
              <label htmlFor="auth-email">Email Address</label>
              <div className="auth-input-wrap">
                <Mail className="auth-input-icon" size={18} />
                <input
                  id="auth-email"
                  type="email"
                  required
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                />
              </div>
            </div>}

            {(mode !== 'reset' || isPasswordRecovery) && <div className="auth-field">
              <div className="auth-field__header">
                <label htmlFor="auth-password">{isPasswordRecovery ? 'New Password' : 'Password'}</label>
                {mode === 'signin' && !isPasswordRecovery && (
                  <button
                    type="button"
                    className="auth-forgot-link"
                    onClick={() => {
                      setMode('reset')
                      setErrorMessage(null)
                      setSuccessMessage(null)
                    }}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="auth-input-wrap">
                <Lock className="auth-input-icon" size={18} />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'signup' || isPasswordRecovery ? 8 : undefined}
                  placeholder={mode === 'signup' || isPasswordRecovery ? 'At least 8 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'signin' && !isPasswordRecovery ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {(mode === 'signup' || isPasswordRecovery) && (
                <p className="auth-field__hint">Use at least 8 characters. A longer passphrase is even stronger.</p>
              )}
            </div>}

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={isSubmitting || !isConfigured || cooldownRemaining > 0}
            >
              {cooldownRemaining > 0 ? (
                <span>Try again in {formatCooldown(cooldownRemaining)}</span>
              ) : isSubmitting ? (
                <span>{isPasswordRecovery ? 'Updating Password...' : mode === 'reset' ? 'Sending Link...' : mode === 'signin' ? 'Signing In...' : 'Creating Account...'}</span>
              ) : (
                <>
                  <span>{isPasswordRecovery ? 'Update Password' : mode === 'reset' ? 'Send Reset Link' : mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          <div className="auth-card__footer">
            <div className="auth-security-badge">
              <ShieldCheck size={16} />
              <span>Passwords are handled by the account service and are never stored by this app.</span>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
