import { useEffect, useState } from 'react'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const TOKEN_STORAGE_KEY = 'sprout_auth_token'

const initialForm = { name: '', email: '', allowance: '', stipend: '', fixedBills: '', savingsGoal: '' }
const initialAuthForm = { name: '', email: '', password: '' }

const fields = [
  { name: 'allowance', label: 'Monthly allowance', hint: 'Pocket money from home', icon: '↗' },
  { name: 'stipend', label: 'Monthly stipend', hint: 'Part-time work or scholarship', icon: '✳' },
  { name: 'fixedBills', label: 'Fixed monthly bills', hint: 'Hostel, mess, subscriptions', icon: '⌂' },
  { name: 'savingsGoal', label: 'Monthly savings goal', hint: 'A little goes a long way', icon: '◎' }
]

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
    </svg>
  )
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '')
  const [user, setUser] = useState(null)
  const [checkingSession, setCheckingSession] = useState(() => Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)))

  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState(initialAuthForm)
  const [authStatus, setAuthStatus] = useState('')
  const [authLoading, setAuthLoading] = useState(false)

  const [form, setForm] = useState(initialForm)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const oauthToken = hashParams.get('token')
    const searchParams = new URLSearchParams(window.location.search)
    const oauthError = searchParams.get('authError')

    if (oauthToken) {
      localStorage.setItem(TOKEN_STORAGE_KEY, oauthToken)
      setToken(oauthToken)
      setCheckingSession(true)
      window.history.replaceState(null, '', window.location.pathname)
      return
    }

    if (oauthError) {
      setAuthStatus(oauthError)
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    if (!token) {
      setUser(null)
      setCheckingSession(false)
      return
    }

    let cancelled = false

    async function hydrateSession() {
      setCheckingSession(true)
      try {
        const meResponse = await fetch(`${API_URL}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        })
        const meResult = await meResponse.json()

        if (!meResponse.ok) {
          throw new Error(meResult.message || 'Session expired. Please sign in again.')
        }

        if (cancelled) return
        setUser(meResult.user)

        const profileResponse = await fetch(`${API_URL}/api/profile`, {
          headers: { Authorization: `Bearer ${token}` }
        })

        if (profileResponse.ok) {
          const profileResult = await profileResponse.json()
          if (cancelled) return
          if (profileResult.profile) {
            setForm({
              name: profileResult.profile.name || meResult.user.name || '',
              email: profileResult.profile.email || meResult.user.email || '',
              allowance: String(profileResult.profile.allowance ?? ''),
              stipend: String(profileResult.profile.stipend ?? ''),
              fixedBills: String(profileResult.profile.fixedBills ?? ''),
              savingsGoal: String(profileResult.profile.savingsGoal ?? '')
            })
          } else {
            setForm({
              ...initialForm,
              name: meResult.user.name || '',
              email: meResult.user.email || ''
            })
          }
        } else {
          setForm({
            ...initialForm,
            name: meResult.user.name || '',
            email: meResult.user.email || ''
          })
        }
      } catch (error) {
        if (cancelled) return
        localStorage.removeItem(TOKEN_STORAGE_KEY)
        setToken('')
        setUser(null)
        setAuthStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
      } finally {
        if (!cancelled) setCheckingSession(false)
      }
    }

    hydrateSession()
    return () => {
      cancelled = true
    }
  }, [token])

  function updateAuth(event) {
    setAuthForm({ ...authForm, [event.target.name]: event.target.value })
    setAuthStatus('')
  }

  async function submitAuth(event) {
    event.preventDefault()
    setAuthLoading(true)
    setAuthStatus('')

    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const payload = authMode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : { name: authForm.name, email: authForm.email, password: authForm.password }

      const response = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Authentication failed.')

      localStorage.setItem(TOKEN_STORAGE_KEY, result.token)
      setToken(result.token)
      setUser(result.user)
      setAuthForm(initialAuthForm)
      setForm({
        ...initialForm,
        name: result.user.name || '',
        email: result.user.email || ''
      })
    } catch (error) {
      setAuthStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setAuthLoading(false)
    }
  }

  function continueWithGoogle() {
    setAuthStatus('')
    window.location.href = `${API_URL}/api/auth/google`
  }

  async function signOut() {
    try {
      await fetch(`${API_URL}/api/auth/logout`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })
    } catch {
      // Clear local session even if server is unreachable
    }
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    setToken('')
    setUser(null)
    setForm(initialForm)
    setStatus('')
    setAuthStatus('')
  }

  function update(event) {
    setForm({ ...form, [event.target.name]: event.target.value })
    setStatus('')
  }

  async function submit(event) {
    event.preventDefault()
    setLoading(true)
    setStatus('')
    try {
      const response = await fetch(`${API_URL}/api/profile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...form,
          allowance: Number(form.allowance),
          stipend: Number(form.stipend || 0),
          fixedBills: Number(form.fixedBills),
          savingsGoal: Number(form.savingsGoal)
        })
      })
      const result = await response.json()
      if (response.status === 401) {
        localStorage.removeItem(TOKEN_STORAGE_KEY)
        setToken('')
        setUser(null)
        setAuthStatus(result.message || 'Session expired. Please sign in again.')
        return
      }
      if (!response.ok) throw new Error(result.message || 'Could not save your profile.')
      setStatus('Your profile is ready. Let’s make your money go further.')
    } catch (error) {
      setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setLoading(false)
    }
  }

  return <main className="page">
    <header className="topbar">
      <a className="brand" href="#home"><span className="brand-mark">s</span> sprout</a>
      <span className="top-note">A little more in control.</span>
      {user ? (
        <div className="topbar-actions">
          <span className="step-tag"><span className="step-dot" /> {user.name.toUpperCase()}</span>
          <button type="button" className="logout-btn" onClick={signOut}>Sign out</button>
        </div>
      ) : (
        <span className="step-tag"><span className="step-dot" /> {checkingSession ? 'CHECKING SESSION' : 'SIGN IN TO CONTINUE'}</span>
      )}
    </header>
    <section className="layout" id="home">
      <aside className="intro">
        <div className="eyebrow"><span /> MONEY, MADE MINDFUL</div>
        <h1>Small steps.<br /><span>Brighter</span> money<br />habits.</h1>
        <p className="intro-copy">Your student life has enough surprises. Your money doesn’t have to be one of them.</p>
        <div className="preview-card">
          <div className="preview-top"><span>YOUR MONTHLY SNAPSHOT</span><span className="sparkle">✳</span></div>
          <div className="preview-title">A plan that feels like yours.</div>
          <div className="bar-label"><span>Ready to plan</span><span>01 / 03</span></div>
          <div className="progress"><span /></div>
          <div className="preview-bottom"><span className="avatar">✿</span><span>Start with the basics<br /><strong>Your money, your pace.</strong></span><span className="arrow">↗</span></div>
        </div>
        <div className="trust-note"><span>✦</span> No judgement. Just a better starting point.</div>
      </aside>

      {checkingSession ? (
        <section className="form-panel">
          <div className="form-heading">
            <div>
              <div className="eyebrow form-eyebrow">01 <span className="mini-line" /> RESTORING SESSION</div>
              <h2>Signing you in…</h2>
              <p>Checking your Sprout session and loading your plan.</p>
            </div>
            <div className="form-illustration"><span>₹</span><i>✳</i><b>↗</b></div>
          </div>
        </section>
      ) : user ? (
        <section className="form-panel">
          <div className="form-heading"><div><div className="eyebrow form-eyebrow">01 <span className="mini-line" /> GETTING STARTED</div><h2>Let’s get to know<br />your money.</h2><p>A few basics help us make a plan that fits your real life.</p></div><div className="form-illustration"><span>₹</span><i>✳</i><b>↗</b></div></div>
          <form onSubmit={submit}>
            <div className="field-row"><label className="field"><span>Your name</span><input name="name" value={form.name} onChange={update} placeholder="e.g. Aanya Sharma" required minLength="2" maxLength="60" /></label><label className="field"><span>Email address</span><input type="email" name="email" value={form.email} readOnly required maxLength="120" /></label></div>
            <div className="section-label"><span>THE MONTHLY NUMBERS</span><span>IN INDIAN RUPEES <b>₹</b></span></div>
            <div className="money-grid">{fields.map((field, index) => <label className="field money-field" key={field.name}><span><i>{field.icon}</i>{field.label}</span><div className="amount-wrap"><span>₹</span><input type="number" name={field.name} value={form[field.name]} onChange={update} placeholder={index === 1 ? '0' : '5,000'} min="0" max="10000000" step="1" required /></div><small>{field.hint}</small></label>)}</div>
            <div className="plan-strip"><span className="plan-icon">✳</span><span><strong>Your plan starts with clarity.</strong><small>We’ll use these numbers to help you set a comfortable daily budget.</small></span><span className="plan-arrow">↗</span></div>
            <div className="form-footer"><span className="secure"><span>⌑</span> Your details stay yours</span><button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Build my starting plan'} <span>↗</span></button></div>
            {status && <p className={`status ${status.startsWith('Your profile') ? 'success' : ''}`} role="status">{status}</p>}
          </form>
          <div className="form-footnote">NO PERFECT NUMBERS NEEDED. JUST A PLACE TO BEGIN.</div>
        </section>
      ) : (
        <section className="form-panel">
          <div className="form-heading">
            <div>
              <div className="eyebrow form-eyebrow">01 <span className="mini-line" /> {authMode === 'login' ? 'WELCOME BACK' : 'CREATE ACCOUNT'}</div>
              <h2>{authMode === 'login' ? <>Sign in to<br />your Sprout space.</> : <>Create your<br />Sprout account.</>}</h2>
              <p>{authMode === 'login' ? 'Sign in with your email and password, or continue with Google.' : 'Start with your email or Google to save your monthly plan.'}</p>
            </div>
            <div className="form-illustration"><span>₹</span><i>✳</i><b>↗</b></div>
          </div>

          <form onSubmit={submitAuth}>
            <div className="auth-fields">
              {authMode === 'register' && (
                <label className="field">
                  <span>Your name</span>
                  <input name="name" value={authForm.name} onChange={updateAuth} placeholder="e.g. Aanya Sharma" required minLength="2" maxLength="60" />
                </label>
              )}
              <label className="field">
                <span>Email address</span>
                <input type="email" name="email" value={authForm.email} onChange={updateAuth} placeholder="you@college.edu" required maxLength="120" />
              </label>
              <label className="field">
                <span>Password</span>
                <input type="password" name="password" value={authForm.password} onChange={updateAuth} placeholder={authMode === 'register' ? 'At least 6 characters' : 'Enter your password'} required minLength="6" maxLength="128" />
              </label>
            </div>

            <div className="form-footer">
              <span className="secure"><span>⌑</span> Your details stay yours</span>
              <button type="submit" disabled={authLoading}>
                {authLoading ? 'Please wait…' : authMode === 'login' ? 'Login' : 'Create account'} <span>↗</span>
              </button>
            </div>
          </form>

          <div className="auth-divider"><span>OR</span></div>

          <button type="button" className="google-btn" onClick={continueWithGoogle} disabled={authLoading}>
            <GoogleIcon />
            <span>Continue with Google</span>
          </button>

          {authStatus && <p className="status" role="status">{authStatus}</p>}

          <div className="auth-switch">
            {authMode === 'login' ? (
              <>New to Sprout? <button type="button" className="link-btn" onClick={() => { setAuthMode('register'); setAuthStatus('') }}>Create an account</button></>
            ) : (
              <>Already have an account? <button type="button" className="link-btn" onClick={() => { setAuthMode('login'); setAuthStatus('') }}>Sign in</button></>
            )}
          </div>

          <div className="form-footnote">NO PERFECT NUMBERS NEEDED. JUST A PLACE TO BEGIN.</div>
        </section>
      )}
    </section>
    <footer className="page-footer"><span>SPROUT FINANCE <span>·</span> MADE FOR YOUR NEXT CHAPTER</span><span>YOUR MONEY, AT YOUR PACE <b>✳</b></span></footer>
  </main>
}

export default App
