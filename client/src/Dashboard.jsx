import { useEffect, useState } from 'react'
import { dashboardApi, guardrailsApi, profileBudgetApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money } from './financialFormat.js'

const budgetCategories = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Other']


function Dashboard({ user, form, hasProfile, onEditProfile, token, onSessionExpired, onTransactions, onGuardrails }) {
  const [summary, setSummary] = useState(null)
  const [guardrail, setGuardrail] = useState(null)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [categoryBudgets, setCategoryBudgets] = useState({})
  const [budgetThresholds, setBudgetThresholds] = useState([50, 75, 90])
  const [showBudgetEditor, setShowBudgetEditor] = useState(false)
  const [savingBudgets, setSavingBudgets] = useState(false)
  const [budgetStatus, setBudgetStatus] = useState('')
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setRefreshKey(value => value + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  useEffect(() => {
    let cancelled = false
    setError('')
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
    profileBudgetApi.get(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (response.ok && !cancelled) {
        setCategoryBudgets(Object.fromEntries(Object.entries(result.categoryBudgets || {}).map(([name, amount]) => [name, String(amount)])))
        setBudgetThresholds(result.alertThresholds || [50, 75, 90])
      }
    }).catch(() => { /* budgets remain optional if the profile endpoint is unavailable */ })
    return () => { cancelled = true }
  }, [token, refreshKey])
  const monthlyIncome = Number(form.allowance || 0) + Number(form.stipend || 0)
  const availableAfterBills = summary?.monthlyBudgetRemaining ?? monthlyIncome - Number(form.fixedBills || 0)

  async function saveBudgets(event) {
    event.preventDefault()
    if (savingBudgets) return
    setSavingBudgets(true)
    setBudgetStatus('')
    const normalized = Object.fromEntries(Object.entries(categoryBudgets).filter(([, value]) => String(value).trim() !== '').map(([name, value]) => [name, Number(value)]))
    try {
      const response = await profileBudgetApi.save(token, normalized, budgetThresholds)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not save category budgets.')
      setCategoryBudgets(Object.fromEntries(Object.entries(result.categoryBudgets || {}).map(([name, amount]) => [name, String(amount)])))
      setBudgetThresholds(result.alertThresholds || [50, 75, 90])
      setBudgetStatus('Category budgets saved. Alerts update as paid expenses are recorded.')
      setRefreshKey(value => value + 1)
    } catch (reason) { setBudgetStatus(reason.message) }
    finally { setSavingBudgets(false) }
  }

  return (
    <main className="dashboard" id="dashboard">
      <section className="dashboard-welcome">
        <div>
          <h1>Welcome{user.name ? `, ${user.name.split(' ')[0]}` : ' back'}.</h1>
          <p>{hasProfile ? 'Here’s a clear view of your money this month.' : 'Your account is ready. Set up a monthly plan to get started.'}</p>
        </div>
        <div className="dashboard-mark">₹</div>
      </section>

      <section className="dashboard-cards" aria-label="Monthly overview">
        <article className="dashboard-card">
          <span className="metric-title">Money received <MetricInfo title="Money received">Paid income transactions recorded during this month. This is money that came in, not your planned monthly allowance.</MetricInfo></span>
          <strong>{money(summary ? summary.monthlyIncome : monthlyIncome)}</strong>
          <small>{summary?.monthlyIncome ? 'Paid income recorded this month' : 'No income recorded this month'}</small>
        </article>
        <article className="dashboard-card">
          <span className="metric-title">Money spent <MetricInfo title="Money spent">Paid expense transactions recorded during this month. Unpaid items are not included in this total.</MetricInfo></span>
          <strong>{money(summary?.monthlyExpenses)}</strong>
          <small>{summary?.monthlyExpenses ? 'Paid expenses recorded this month' : 'No expenses recorded this month'}</small>
        </article>
        <article className="dashboard-card highlight">
          <span className="metric-title">Money available <MetricInfo title="Money available">Your opening balance plus paid income, minus paid expenses and money moved into savings.</MetricInfo></span>
          <strong>{money(summary?.currentBalance)}</strong>
          <small>{summary?.budgetConfigured ? availableAfterBills < 0 ? `Over budget by ${money(Math.abs(availableAfterBills))}` : `${money(availableAfterBills)} left in this month’s plan` : 'Set a monthly income plan to see budget headroom'}</small>
        </article>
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
                {' '}{guardrail.snapshot.budget.monthlyBudgetIncome > 0 ? `Safe investment limit: ${money(guardrail.snapshot.recommendations.maxSafeMonthlyInvestment)}/mo` : 'Monthly budget not configured'} · Emergency reserve target: {money(guardrail.snapshot.recommendations.minEmergencyReserve)}.
              </p>
            </div>
          </div>
          {onGuardrails && (
            <button type="button" className="guardrail-ghost-btn" onClick={onGuardrails}>Open Guardrails ↗</button>
          )}
        </section>
      )}

      {summary && <section className="dashboard-financial-insights">
        <div className="dashboard-insight-panel">
          <div className="history-heading"><div><div className="eyebrow"><span /> MONTHLY FINANCIAL REPORT</div><h2>This month at a glance</h2></div><span>{summary.monthlyReport?.month || ''}</span></div>
          <div className="dashboard-report-stats">
            <article><span>Savings added</span><strong>{money(summary.monthlyReport?.totalSavings)}</strong></article>
            <article><span>Cash flow after savings</span><strong className={summary.monthlyReport?.monthEndOutcome < 0 ? 'cashflow-negative' : ''}>{money(summary.monthlyReport?.monthEndOutcome)}</strong></article>
          </div>
          <div className="dashboard-report-footnote">
            <span>{summary.monthlyReport?.highestSpendingCategory ? `Highest category: ${summary.monthlyReport.highestSpendingCategory.name} · ${money(summary.monthlyReport.highestSpendingCategory.amount)}` : 'Add paid expenses to see your highest category.'}</span>
            <span>{summary.monthlyReport?.savingsProgressPercent == null ? 'Set a monthly savings goal to compare progress.' : `Savings added equals ${summary.monthlyReport.savingsProgressPercent}% of your monthly savings goal.`}</span>
          </div>
          {summary.monthlyReport?.unusualEvents?.length > 0 && <div className="dashboard-unusual-events"><strong>Spending to review</strong>{summary.monthlyReport.unusualEvents.map((item, index) => <p key={`${item.date}-${index}`}>{item.merchant} · {item.category} · {money(item.amount)} <small>{item.explanation}</small></p>)}</div>}
        </div>

        <div className="dashboard-insight-panel dashboard-pattern-panel">
          <div className="eyebrow"><span /> SPENDING PATTERN</div>
          <h2>{summary.spendingPersonality?.label || 'Your spending pattern'}</h2>
          <p>{summary.spendingPersonality?.description}</p>
          <div className="dashboard-recurring-list">
            <strong>Possible recurring expenses</strong>
            {!summary.recurringExpenses?.length ? <small>We need repeated paid transactions with similar amounts and intervals before suggesting a recurring expense.</small> : summary.recurringExpenses.map((item, index) => <article key={`${item.name}-${index}`}><span><b>{item.name}</b><small>{item.confidence} · {item.cadence}</small></span><strong>{money(item.estimatedMonthlyCost)}<small>/ month est.</small></strong></article>)}
          </div>
        </div>

        {hasProfile && <div className="dashboard-insight-panel dashboard-budget-panel">
          <div className="history-heading"><div><div className="eyebrow"><span /> CATEGORY BUDGET ALERTS</div><h2>Keep an eye on category limits</h2></div>{hasProfile && <button type="button" className="link-btn" onClick={() => setShowBudgetEditor(value => !value)}>{showBudgetEditor ? 'Close settings' : 'Set budgets'}</button>}</div>
          {!summary.budgetAlerts?.length ? <p className="empty-history">No limits reached this month.</p> : <div className="dashboard-budget-alerts">{summary.budgetAlerts.map(alert => <article key={alert.category}><div><strong>{alert.category}</strong><span>{money(alert.spent)} of {money(alert.budget)} · {alert.utilization}% used</span></div><div className="guardrail-meter"><span className={alert.threshold >= 90 ? 'danger' : alert.threshold >= 75 ? 'warn' : ''} style={{ width: `${Math.min(alert.utilization, 100)}%` }} /></div><small>{alert.threshold}% alert reached · {money(alert.remaining)} remaining</small></article>)}</div>}
          {showBudgetEditor && <form className="dashboard-budget-editor" onSubmit={saveBudgets}>
            <p>Alerts use paid expenses for this month and show the highest selected threshold reached per category.</p>
            <div className="dashboard-budget-fields">{budgetCategories.map(category => <label className="field" key={category}><span>{category} · ₹ / month</span><input type="number" min="0" max="10000000" step="0.01" value={categoryBudgets[category] || ''} placeholder="e.g. 2,000" onChange={event => setCategoryBudgets(current => ({ ...current, [category]: event.target.value }))} /></label>)}</div>
            <fieldset className="dashboard-budget-thresholds"><legend>Alert me at</legend>{[50, 75, 90].map(value => <label key={value}><input type="checkbox" checked={budgetThresholds.includes(value)} onChange={event => setBudgetThresholds(current => event.target.checked ? [...current, value].sort((a, b) => a - b) : current.filter(item => item !== value))} />{value}%</label>)}</fieldset>
            {budgetStatus && <p className="status" role="status">{budgetStatus}</p>}
            <button type="submit" disabled={savingBudgets || !budgetThresholds.length}>{savingBudgets ? 'Saving…' : 'Save category budgets'}</button>
          </form>}
        </div>}
      </section>}

      <section className="dashboard-plan" id="monthly-plan">
        <div>
          <div className="eyebrow"><span /> MONTHLY PLAN</div>
          <h2>{hasProfile ? 'Your plan, at your pace.' : 'Start with the basics.'}</h2>
          <p>{hasProfile
            ? `Your savings goal is ${money(form.savingsGoal || 0)} per month. Update your numbers whenever life changes.`
            : 'Add your monthly income, bills, and savings goal to see a useful snapshot here.'}</p>
        </div>
        <button type="button" onClick={onEditProfile}>{hasProfile ? 'Update plan' : 'Build my plan'} <span>↗</span></button>
      </section>
    </main>
  )
}

export default Dashboard
