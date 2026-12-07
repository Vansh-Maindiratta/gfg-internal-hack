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

function AuthPanel({ mode, setMode, form, onFormChange, onSubmit, onGoogle, loading, status, setStatus }) {
  return (
    <section className="form-panel">
      <div className="form-heading">
        <div>
          <div className="eyebrow form-eyebrow">01 <span className="mini-line" /> {mode === 'login' ? 'WELCOME BACK' : 'CREATE ACCOUNT'}</div>
          <h2>{mode === 'login' ? <>Sign in to<br />your Sprout space.</> : <>Create your<br />Sprout account.</>}</h2>
          <p>{mode === 'login' ? 'Sign in with your email and password, or continue with Google.' : 'Start with your email or Google to save your monthly plan.'}</p>
        </div>
        <div className="form-illustration"><span>₹</span><i>✳</i><b>↗</b></div>
      </div>
      <form onSubmit={onSubmit}>
        <div className="auth-fields">
          {mode === 'register' && <label className="field"><span>Your name</span><input name="name" value={form.name} onChange={onFormChange} placeholder="e.g. Aanya Sharma" required minLength="2" maxLength="60" /></label>}
          <label className="field"><span>Email address</span><input type="email" name="email" value={form.email} onChange={onFormChange} placeholder="you@college.edu" required maxLength="120" /></label>
          <label className="field"><span>Password</span><input type="password" name="password" value={form.password} onChange={onFormChange} placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'} required minLength="6" maxLength="128" /></label>
        </div>
        <div className="form-footer">
          <span className="secure"><span>⌑</span> Your details stay yours</span>
          <button type="submit" disabled={loading}>{loading ? 'Please wait…' : mode === 'login' ? 'Login' : 'Create account'} <span>↗</span></button>
        </div>
      </form>
      <div className="auth-divider"><span>OR</span></div>
      <button type="button" className="google-btn" onClick={onGoogle} disabled={loading}><GoogleIcon /><span>Continue with Google</span></button>
      {status && <p className="status" role="status">{status}</p>}
      <div className="auth-switch">
        {mode === 'login' ? <>New to Sprout? <button type="button" className="link-btn" onClick={() => { setMode('register'); setStatus('') }}>Create an account</button></> : <>Already have an account? <button type="button" className="link-btn" onClick={() => { setMode('login'); setStatus('') }}>Sign in</button></>}
      </div>
      <div className="form-footnote">NO PERFECT NUMBERS NEEDED. JUST A PLACE TO BEGIN.</div>
    </section>
  )
}

export default AuthPanel
