import brandLogo from '../assets/logo.png'

export function GlobalLoader({ detail = 'Just a moment while we get things ready.' }) {
  return <div className="global-loader" role="status" aria-live="polite" aria-busy="true">
    <section className="global-loader-card">
      <img src={brandLogo} alt="Sprout" />
      <span className="loader-dots" aria-hidden="true"><i /><i /><i /></span>
      <h1>Growing your financial picture...</h1>
      <p>{detail}</p>
    </section>
  </div>
}

export function PageLoader({ message = 'Loading...', compact = false }) {
  return <div className={`page-loader ${compact ? 'compact' : ''}`} role="status" aria-live="polite" aria-busy="true">
    <span className="inline-spinner" aria-hidden="true" />
    <span>{message}</span>
  </div>
}

export function InlineLoader({ label = 'Loading...' }) {
  return <span className="inline-loader" role="status"><span className="inline-spinner" aria-hidden="true" /><span>{label}</span></span>
}

export function LoadingButton({ loading = false, loadingText = 'Working…', disabled = false, children, ...props }) {
  return <button {...props} disabled={disabled || loading} aria-busy={loading || undefined}>
    <span className="loading-button-content">{loading && <span className="inline-spinner" aria-hidden="true" />}{loading ? loadingText : children}</span>
  </button>
}

export function DashboardSkeleton() {
  return <div className="dashboard-skeleton" aria-label="Loading financial overview" aria-busy="true">
    {[0, 1, 2].map(index => <div className="skeleton-card" key={index}><i /><b /><span /></div>)}
  </div>
}

export function NotFoundPage({ authenticated, onOverview, onGoBack }) {
  return <main className="not-found-page">
    <section className="not-found-card">
      <img className="not-found-logo" src={brandLogo} alt="Sprout" />
      <span className="not-found-code">404</span>
      <h1>Looks like this page hasn’t grown yet.</h1>
      <p>The page you’re looking for doesn’t exist or may have moved.</p>
      <div className="not-found-actions">
        <button type="button" onClick={onOverview}>{authenticated ? 'Back to Overview' : 'Go to Sign in'}</button>
        <button type="button" className="not-found-secondary" onClick={onGoBack}>Go Back</button>
      </div>
    </section>
  </main>
}
