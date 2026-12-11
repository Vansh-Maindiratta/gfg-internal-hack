import AuthPanel from './AuthPanel.jsx'
import coinsArtwork from '../assets/coins.png'
import graphArtwork from '../assets/graph.png'
import lockerArtwork from '../assets/locker.png'
import notesArtwork from '../assets/notes.png'
import piggyArtwork from '../assets/piggy.png'
import welcomeAnimation from '../assets/web-gif.mp4'
import brandLogo from '../assets/logo.png'
import authBrandLogo from '../assets/logo 2.jpeg'
import { authApi, getApiRequestSnapshot, profileApi, subscribeToApiRequests } from './api.js'
import { GlobalLoader } from './Loading.jsx'
import Dashboard from './Dashboard.jsx'
import Transactions from './Transactions.jsx'
import CashFlow from './CashFlow.jsx'
import MicroSavings from './MicroSavings.jsx'
import SmartInvest from './SmartInvest.jsx'
import Guardrails from './Guardrails.jsx'
import { useEffect, useState, useSyncExternalStore } from 'react'

const TOKEN_STORAGE_KEY = 'sprout_auth_token'

const initialForm = { name: '', email: '', allowance: '', stipend: '', fixedBills: '', savingsGoal: '', openingBalance: '' }
const initialAuthForm = { name: '', email: '', password: '' }
const pageForPath = path => ({ '/transactions': 'transactions', '/cash-flow': 'cash-flow', '/micro-savings': 'micro-savings', '/smart-invest': 'smart-invest', '/guardrails': 'guardrails' }[path] || 'dashboard')

const fields = [
  { name: 'allowance', label: 'Monthly allowance', hint: 'Pocket money from home', icon: '↗' },
  { name: 'stipend', label: 'Monthly stipend', hint: 'Part-time work or scholarship', icon: '₹' },
  { name: 'fixedBills', label: 'Fixed monthly bills', hint: 'Hostel, mess, subscriptions', icon: '⌂' },
  { name: 'savingsGoal', label: 'Monthly savings goal', hint: 'A little goes a long way', icon: '◎' },
  { name: 'openingBalance', label: 'Opening balance', hint: 'Money already available', icon: '₹' }
]

function App() {
  const apiRequestState = useSyncExternalStore(subscribeToApiRequests, getApiRequestSnapshot, getApiRequestSnapshot)
  const [showGlobalLoader, setShowGlobalLoader] = useState(false)
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '')
  const [user, setUser] = useState(null)
  const [checkingSession, setCheckingSession] = useState(() => Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)))
  const [showProfileEditor, setShowProfileEditor] = useState(false)
  const [hasProfile, setHasProfile] = useState(false)
  const [currentPage, setCurrentPage] = useState(() => pageForPath(window.location.pathname))

  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState(initialAuthForm)
  const [authStatus, setAuthStatus] = useState('')
  const [authLoading, setAuthLoading] = useState(false)

  const [form, setForm] = useState(initialForm)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setShowGlobalLoader(apiRequestState.count > 0), apiRequestState.count > 0 ? 220 : 240)
    return () => clearTimeout(timer)
  }, [apiRequestState.count])

  useEffect(() => {
    const syncPage = () => setCurrentPage(pageForPath(window.location.pathname))
    window.addEventListener('popstate', syncPage)
    return () => window.removeEventListener('popstate', syncPage)
  }, [])

  function navigate(page) {
    const path = page === 'transactions' ? '/transactions' : page === 'cash-flow' ? '/cash-flow' : page === 'micro-savings' ? '/micro-savings' : page === 'smart-invest' ? '/smart-invest' : page === 'guardrails' ? '/guardrails' : '/'
    if (window.location.pathname !== path) window.history.pushState({}, '', path)
    setCurrentPage(page)
    setShowProfileEditor(false)
    window.scrollTo(0, 0)
  }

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
        const meResponse = await authApi.me(token)
        const meResult = await meResponse.json()

        if (!meResponse.ok) {
          throw new Error(meResult.message || 'Session expired. Please sign in again.')
        }

        if (cancelled) return
        setUser(meResult.user)

        const profileResponse = await profileApi.get(token)

        if (profileResponse.ok) {
          const profileResult = await profileResponse.json()
          if (cancelled) return
          if (profileResult.profile) {
            setHasProfile(true)
            setForm({
              name: profileResult.profile.name || meResult.user.name || '',
              email: profileResult.profile.email || meResult.user.email || '',
              allowance: String(profileResult.profile.allowance ?? ''),
              stipend: String(profileResult.profile.stipend ?? ''),
              fixedBills: String(profileResult.profile.fixedBills ?? ''),
              savingsGoal: String(profileResult.profile.savingsGoal ?? ''),
              openingBalance: String(profileResult.profile.openingBalance ?? '0')
            })
          } else {
            setHasProfile(false)
            setForm({
              ...initialForm,
              name: meResult.user.name || '',
              email: meResult.user.email || ''
            })
          }
        } else {
          setHasProfile(false)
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
      const payload = authMode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : { name: authForm.name, email: authForm.email, password: authForm.password }
      const response = authMode === 'login'
        ? await authApi.login(payload)
        : await authApi.register(payload)
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Authentication failed.')

      localStorage.setItem(TOKEN_STORAGE_KEY, result.token)
      setToken(result.token)
      setUser(result.user)
      setHasProfile(false)
      setShowProfileEditor(false)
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
    window.location.href = authApi.googleUrl()
  }

  async function signOut() {
    try {
      await authApi.logout(token)
    } catch {
      // Clear local session even if server is unreachable
    }
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    setToken('')
    setUser(null)
    setHasProfile(false)
    setShowProfileEditor(false)
    setForm(initialForm)
    setStatus('')
    setAuthStatus('')
    navigate('dashboard')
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
      const response = await profileApi.save(token, {
        ...form,
        allowance: Number(form.allowance),
        stipend: Number(form.stipend || 0),
        fixedBills: Number(form.fixedBills),
        savingsGoal: Number(form.savingsGoal),
        openingBalance: Number(form.openingBalance || 0)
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
      setHasProfile(true)
      setShowProfileEditor(false)
      setStatus('Your profile is ready. Let’s make your money go further.')
    } catch (error) {
      setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setLoading(false)
    }
  }

  return <><main className={`page ${user ? '' : 'auth-page'}`}>
    <header className={`app-header ${user ? 'authenticated-header' : ''}`}>
      <div className="topbar">
        <a className="brand" href="#home"><img className="brand-logo" src={user ? brandLogo : authBrandLogo} alt="" aria-hidden="true" /><span>Sprout</span></a>
        <span className="top-note">A little more in control.</span>
        {!user && (
          <span className="step-tag"><span className="step-dot" /> {checkingSession ? 'CHECKING SESSION' : 'SIGN IN TO CONTINUE'}</span>
        )}
      </div>
      {user && <nav className="account-nav" aria-label="Account navigation">
        <span className="account-name"><span className="step-dot" /> {user.name}</span>
        <div className="account-nav-links">
          <button type="button" className={`account-nav-link ${currentPage === 'dashboard' ? 'active' : ''}`} onClick={() => navigate('dashboard')}>Overview</button>
          <button type="button" className={`account-nav-link ${currentPage === 'transactions' ? 'active' : ''}`} onClick={() => navigate('transactions')}>Transactions</button>
          <button type="button" className={`account-nav-link ${currentPage === 'cash-flow' ? 'active' : ''}`} onClick={() => navigate('cash-flow')}>Cash flow</button>
          <button type="button" className={`account-nav-link ${currentPage === 'micro-savings' ? 'active' : ''}`} onClick={() => navigate('micro-savings')}>Micro-savings</button>
          <button type="button" className={`account-nav-link ${currentPage === 'smart-invest' ? 'active' : ''}`} onClick={() => navigate('smart-invest')}>Smart Invest</button>
          <button type="button" className={`account-nav-link ${currentPage === 'guardrails' ? 'active' : ''}`} onClick={() => navigate('guardrails')}>Guardrails</button>
        </div>
        <button type="button" className="logout-btn" onClick={signOut}>Sign out</button>
      </nav>}
    </header>
    {user && currentPage === 'transactions' ? (
      <Transactions token={token} onBack={() => navigate('dashboard')} onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }} />
    ) : user && currentPage === 'smart-invest' ? (
      <SmartInvest token={token} onTransactions={() => navigate('transactions')} onGuardrails={() => navigate('guardrails')} onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }} />
    ) : user && currentPage === 'guardrails' ? (
      <Guardrails token={token} onTransactions={() => navigate('transactions')} onSmartInvest={() => navigate('smart-invest')} onMicroSavings={() => navigate('micro-savings')} onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }} />
    ) : user && currentPage === 'cash-flow' ? (
      <CashFlow token={token} onTransactions={() => navigate('transactions')} onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }} />
    ) : user && currentPage === 'micro-savings' ? (
      <MicroSavings token={token} onBack={() => navigate('dashboard')} onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }} />
    ) : user && !showProfileEditor ? (
      <Dashboard
        user={user}
        form={form}
        hasProfile={hasProfile}
        onEditProfile={() => setShowProfileEditor(true)}
        token={token}
        onSessionExpired={message => { localStorage.removeItem(TOKEN_STORAGE_KEY); setToken(''); setUser(null); setAuthStatus(message) }}
        onTransactions={() => navigate('transactions')}
        onGuardrails={() => navigate('guardrails')}
      />
    ) : (
    <section className={`layout ${user ? 'profile-setup-layout' : ''}`} id="home">
      <aside className="intro auth-visual" aria-label="Sprout welcome animation">
        <div className="auth-artwork-stage">
          <img className="auth-art auth-art-graph" src={graphArtwork} alt="" aria-hidden="true" />
          <img className="auth-art auth-art-plant" src={graphArtwork} alt="" aria-hidden="true" />
          <img className="auth-art auth-art-locker" src={lockerArtwork} alt="" aria-hidden="true" />
          <img className="auth-art auth-art-coins" src={coinsArtwork} alt="" aria-hidden="true" />
          <img className="auth-art auth-art-notes" src={notesArtwork} alt="" aria-hidden="true" />
          <img className="auth-art auth-art-piggy" src={piggyArtwork} alt="" aria-hidden="true" />
          <div className="auth-visual-frame">
            <video className="auth-visual-video" src={welcomeAnimation} autoPlay loop muted playsInline aria-label="A calming looping animation" />
          </div>
        </div>
      </aside>

      {checkingSession ? (
        <section className="form-panel">
          <div className="form-heading">
            <div>
              <div className="eyebrow form-eyebrow">01 <span className="mini-line" /> RESTORING SESSION</div>
              <h2>Signing you in…</h2>
              <p>Checking your Sprout session and loading your plan.</p>
            </div>
            <div className="form-illustration"><span>₹</span><i>₹</i><b>↗</b></div>
          </div>
        </section>
      ) : user ? (
        <section className="form-panel">
          <div className="form-heading"><div><div className="eyebrow form-eyebrow"><span className="mini-line" /> GETTING STARTED</div><h2>Let’s get to know<br />your money.</h2><p>A few basics help us make a plan that fits your real life.</p></div><div className="form-illustration"><span>₹</span><i>₹</i><b>↗</b></div></div>
          <form onSubmit={submit}>
            <div className="field-row"><label className="field"><span>Your name</span><input name="name" value={form.name} onChange={update} placeholder="e.g. Aanya Sharma" required minLength="2" maxLength="60" /></label><label className="field"><span>Email address</span><input type="email" name="email" value={form.email} readOnly required maxLength="120" /></label></div>
            <div className="section-label"><span>THE MONTHLY NUMBERS</span><span>IN INDIAN RUPEES <b>₹</b></span></div>
            <div className="money-grid">{fields.map((field, index) => <label className="field money-field" key={field.name}><span><i>{field.icon}</i>{field.label}</span><div className="amount-wrap"><span>₹</span><input type="number" name={field.name} value={form[field.name]} onChange={update} placeholder={index === 1 ? '0' : '5,000'} min="0" max="10000000" step="1" required /></div><small>{field.hint}</small></label>)}</div>
            <div className="plan-strip"><span className="plan-icon">₹</span><span><strong>Your plan starts with clarity.</strong><small>We’ll use these numbers to help you set a comfortable daily budget.</small></span><span className="plan-arrow">↗</span></div>
            <div className="form-footer"><button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Build my starting plan'} <span>↗</span></button></div>
            {status && <p className={`status ${status.startsWith('Your profile') ? 'success' : ''}`} role="status">{status}</p>}
          </form>
          <div className="form-footnote">NO PERFECT NUMBERS NEEDED. JUST A PLACE TO BEGIN.</div>
        </section>
      ) : (
        <AuthPanel
          mode={authMode}
          setMode={setAuthMode}
          form={authForm}
          onFormChange={updateAuth}
          onSubmit={submitAuth}
          onGoogle={continueWithGoogle}
          loading={authLoading}
          status={authStatus}
          setStatus={setAuthStatus}
        />
      )}
    </section>
    )}
    <footer className="page-footer"><span>SPROUT FINANCE <span>·</span> MADE FOR YOUR NEXT CHAPTER</span><span>YOUR MONEY, AT YOUR PACE <b>₹</b></span></footer>
  </main>
  {showGlobalLoader && <GlobalLoader detail={apiRequestState.detail} />}
  </>
}

export default App
