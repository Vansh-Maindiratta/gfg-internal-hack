import { useEffect, useState } from 'react'
import { dashboardApi, guardrailsApi } from './api.js'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

function Dashboard({ user, form, hasProfile, onEditProfile, token, onSessionExpired, onTransactions, onGuardrails }) {
  const [summary, setSummary] = useState(null)
  const [guardrail, setGuardrail] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    dashboardApi.summary(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load your financial summary.')
      if (!cancelled) setSummary(result)
    }).catch(reason => { if (!cancelled) setError(reason.message) })

    guardrailsApi.overview(token).then(async response => {
      if (!response.ok) return
      const result = await response.json()
      if (!cancelled) setGuardrail(result)
    }).catch(() => { /* keep dashboard resilient if guardrails check fails */ })
    return () => { cancelled = true }
  }, [token])
  const monthlyIncome = Number(form.allowance || 0) + Number(form.stipend || 0)
  const availableAfterBills = summary?.monthlyBudgetRemaining ?? monthlyIncome - Number(form.fixedBills || 0)

  return (
    <main className="dashboard" id="dashboard">
      <nav className="dashboard-nav" aria-label="Dashboard navigation">
        {/* <a className="dashboard-nav-link active" href="#dashboard">Overview</a>
        <a className="dashboard-nav-link" href="#monthly-plan">Monthly plan</a>
        <button className="dashboard-nav-action" type="button" onClick={onEditProfile}>
          {hasProfile ? 'Edit my plan' : 'Set up my plan'} <span>↗</span>
        </button> */}
      </nav>

      <section className="dashboard-welcome">
        <div>
          <h1>Welcome{user.name ? `, ${user.name.split(' ')[0]}` : ' back'}.</h1>
          <p>{hasProfile ? 'Here’s a clear view of your money this month.' : 'Your account is ready. Set up a monthly plan to get started.'}</p>
        </div>
        <div className="dashboard-mark">✳</div>
      </section>

      <section className="dashboard-cards" aria-label="Monthly overview">
        <article className="dashboard-card">
          <span>MONTHLY INCOME</span>
          <strong>{money(summary ? summary.monthlyIncome : monthlyIncome)}</strong>
          <small>Recorded this month</small>
        </article>
        <article className="dashboard-card">
          <span>MONTHLY EXPENSES</span>
          <strong>{money(summary?.monthlyExpenses)}</strong>
          <small>Recorded this month</small>
        </article>
        <article className="dashboard-card highlight">
          <span>AVAILABLE BALANCE</span>
          <strong>{money(summary?.currentBalance)}</strong>
          <small>{money(availableAfterBills)} left in this month’s plan</small>
        </article>
      </section>

      <section className="dashboard-cards secondary-cards" aria-label="Spending plan">
        <article className="dashboard-card"><span>DAILY SAFE TO SPEND</span><strong>{money(summary?.dailySafeToSpend)}</strong><small>Based on plan and days left in month</small></article>
        <article className="dashboard-card"><span>SPENDING CATEGORIES</span><strong>{summary?.categorySpending?.length || 0}</strong><small>{summary?.categorySpending?.map(item => `${item.category} ${money(item.amount)}`).join(' · ') || 'No expenses recorded'}</small></article>
        <article className="dashboard-card"><span>OPENING BALANCE</span><strong>{money(summary?.openingBalance)}</strong><small>Configured in your profile</small></article>
      </section>

      {error && <p className="status" role="status">{error}</p>}

      {guardrail?.baseline && (
        <section className={`dashboard-guardrail-strip ${String(guardrail.baseline.risk.overall || 'Low').toLowerCase()}`} aria-label="Liquidity guardrail status">
          <div className="dashboard-guardrail-copy">
            <span className={`guardrail-badge ${String(guardrail.baseline.risk.overall || 'Low').toLowerCase()}`}>
              <i className="guardrail-dot" />
              {guardrail.baseline.risk.overall} Risk
            </span>
            <div>
              <strong>{guardrail.baseline.alerts?.[0]?.title || 'Liquidity & Risk Guardrails'}</strong>
              <p>
                {guardrail.snapshot.status.cashCrunchReason}
                {' '}Safe investment limit: {money(guardrail.snapshot.recommendations.maxSafeMonthlyInvestment)}/mo · Emergency reserve target: {money(guardrail.snapshot.recommendations.minEmergencyReserve)}.
              </p>
            </div>
          </div>
          {onGuardrails && (
            <button type="button" className="guardrail-ghost-btn" onClick={onGuardrails}>Open Guardrails ↗</button>
          )}
        </section>
      )}

      <section className="dashboard-plan" id="monthly-plan">
        <div>
          <div className="eyebrow"><span /> MONTHLY PLAN</div>
          <h2>{hasProfile ? 'Your plan, at your pace.' : 'Start with the basics.'}</h2>
          <p>{hasProfile
            ? `Your savings goal is ₹${Number(form.savingsGoal || 0).toLocaleString('en-IN')} per month. Update your numbers whenever life changes.`
            : 'Add your monthly income, bills, and savings goal to see a useful snapshot here.'}</p>
        </div>
        <button type="button" onClick={onEditProfile}>{hasProfile ? 'Update plan' : 'Build my plan'} <span>↗</span></button>
        <button type="button" onClick={onTransactions}>Add transaction <span>↗</span></button>
      </section>
    </main>
  )
}

export default Dashboard
