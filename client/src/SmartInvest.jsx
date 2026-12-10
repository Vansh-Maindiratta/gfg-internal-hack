import { useEffect, useMemo, useState } from 'react'
import { guardrailsApi, investmentApi } from './api.js'

const money = value => value == null ? '—' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const formatRate = value => `${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`
const metric = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })

function ProjectionChart({ points }) {
  if (!points?.length) return <div className="cashflow-chart-empty">Enter a monthly amount and duration to see the illustrative projection.</div>
  const maxValue = Math.max(1, ...points.map(item => item.estimatedValue), ...points.map(item => item.invested))
  const x = index => 48 + index / Math.max(1, points.length - 1) * 920
  const y = value => 270 - value / (maxValue * 1.12) * 230
  const path = key => points.map((item, index) => `${index ? 'L' : 'M'} ${x(index).toFixed(1)} ${y(item[key]).toFixed(1)}`).join(' ')
  const axisIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])]
  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend"><span><i className="chart-projection-key" /> Estimated value</span><span><i className="chart-invested-key" /> Amount invested</span></div>
    <svg className="cashflow-chart" viewBox="0 0 1000 330" role="img" aria-label="Illustrative investment value and contributions over time">
      {[0, 1, 2, 3].map(step => {
        const value = maxValue * (1 - step / 3)
        const yy = 40 + step * 75
        return <g key={step}><line x1="48" x2="968" y1={yy} y2={yy} className="chart-gridline" /><text x="42" y={yy - 5} textAnchor="end" className="chart-axis-label">{money(value)}</text></g>
      })}
      <path d={path('invested')} className="chart-invested-line" />
      <path d={path('estimatedValue')} className="chart-projection-line" />
      {axisIndexes.map(index => <text key={index} x={x(index)} y="315" textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} className="chart-axis-label">{points[index].month === 0 ? 'Start' : `Month ${points[index].month}`}</text>)}
    </svg>
  </div>
}

function SmartInvest({ token, onTransactions, onGuardrails, onSessionExpired }) {
  const [overview, setOverview] = useState(null)
  const [recommendation, setRecommendation] = useState(null)
  const [simulation, setSimulation] = useState(null)
  const [guardrailAlert, setGuardrailAlert] = useState(null)
  const [riskPreference, setRiskPreference] = useState('low')
  const [horizonMonths, setHorizonMonths] = useState('12')
  const [emergencyMonths, setEmergencyMonths] = useState('1')
  const [categoryId, setCategoryId] = useState('liquid')
  const [monthlyContribution, setMonthlyContribution] = useState('500')
  const [durationMonths, setDurationMonths] = useState('12')
  const [scenario, setScenario] = useState('moderate')
  const [annualRate, setAnnualRate] = useState('4')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [recommendationError, setRecommendationError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const categories = overview?.investmentCategories || []
  const selectedCategory = categories.find(item => item.id === categoryId)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    investmentApi.overview(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load Smart Invest.')
      if (!cancelled) setOverview(result)
    }).catch(reason => { if (!cancelled) setError(reason.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : reason.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])

  useEffect(() => {
    if (!overview) return
    let cancelled = false
    setRecommendationError('')
    investmentApi.recommend(token, { riskPreference, horizonMonths: Number(horizonMonths), emergencyMonths: Number(emergencyMonths) }).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not calculate investment eligibility.')
      if (!cancelled) setRecommendation(result.recommendation)
    }).catch(reason => { if (!cancelled) setRecommendationError(reason.message) })
    return () => { cancelled = true }
  }, [overview, token, riskPreference, horizonMonths, emergencyMonths])

  useEffect(() => {
    if (!selectedCategory || scenario === 'custom') return
    setAnnualRate(String(selectedCategory.scenarios[scenario]))
  }, [categoryId, scenario, overview])

  useEffect(() => {
    const contribution = Number(monthlyContribution)
    const duration = Number(durationMonths)
    const rate = Number(annualRate)
    if (!Number.isFinite(contribution) || contribution < 0 || contribution > 10000000 || !Number.isInteger(duration) || duration < 1 || duration > 600 || !Number.isFinite(rate) || rate < -90 || rate > 100) {
      setSimulation(null)
      setGuardrailAlert(null)
      return
    }
    let cancelled = false
    setSimulationError('')
    investmentApi.simulate(token, { categoryId, monthlyContribution: contribution, durationMonths: duration, annualRate: rate }).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not calculate the simulation.')
      if (!cancelled) setSimulation(result.simulation)
    }).catch(reason => { if (!cancelled) setSimulationError(reason.message) })

    const guardrailTimer = setTimeout(() => {
      guardrailsApi.simulate(token, {
        categoryId,
        monthlyInvestment: contribution,
        monthlySaving: 0,
        oneTimeInvestment: 0,
        horizonMonths: duration
      }).then(async response => {
        if (!response.ok) return
        const result = await response.json()
        if (!cancelled) setGuardrailAlert(result)
      }).catch(() => { /* keep simulator responsive if guardrail endpoint fails */ })
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(guardrailTimer)
    }
  }, [token, categoryId, monthlyContribution, durationMonths, annualRate])

  const monthlySavingsNote = useMemo(() => {
    if (!overview?.prediction) return overview?.predictionError || 'The savings estimate will appear when the ML service is running.'
    return `Estimated with the current profile income and this month’s recorded expense mix. It is not a guarantee of future savings.`
  }, [overview])

  if (loading) return <main className="dashboard smart-invest-page"><p className="empty-history">Loading your Smart Invest view…</p></main>
  if (error) return <main className="dashboard smart-invest-page"><div className="cashflow-error"><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Try again</button></div></main>
  if (!overview) return null

  const summary = overview.overview
  const prediction = overview.prediction
  const modelEvaluation = overview.model?.evaluation
  const statusCopy = {
    eligible: ['Eligible to explore investments', 'eligible'],
    'build-emergency-savings': ['Build emergency savings first', 'caution'],
    'insufficient-surplus': ['Insufficient surplus', 'critical'],
    'avoid-short-term-risk': ['Keep short-term money liquid', 'caution'],
    'prediction-unavailable': ['Savings estimate unavailable', 'caution']
  }[recommendation?.status] || ['Checking your eligibility', 'insufficient']

  return <main className="dashboard smart-invest-page">
    <section className="dashboard-welcome cashflow-welcome smart-invest-welcome">
      <div><div className="eyebrow"><span /> SMART INVEST</div><h1>Make room for what’s next.</h1><p>A savings estimate, liquidity check, and simple investment scenarios built from your Sprout records.</p></div>
      <div className="smart-invest-badge">EDUCATIONAL<br />SIMULATIONS</div>
    </section>

    <section className="smart-overview-grid" aria-label="Financial overview">
      <article className="smart-overview-card"><span>MONTHLY INCOME</span><strong>{money(summary.monthlyIncome)}</strong><small>Profile amount · {money(summary.loggedMonthlyIncome)} logged as income this month</small></article>
      <article className="smart-overview-card"><span>MONTHLY EXPENSES</span><strong>{money(summary.monthlyExpenses)}</strong><small>Paid expenses recorded this month</small></article>
      <article className="smart-overview-card"><span>AVAILABLE BALANCE</span><strong>{money(summary.currentAvailableBalance)}</strong><small>After recorded income, expenses and savings allocations</small></article>
      <article className="smart-overview-card"><span>ACTUAL SAVINGS</span><strong>{money(summary.actualSavings)}</strong><small>Savings ledger balance counted toward the emergency buffer check</small></article>
      <article className="smart-overview-card smart-prediction-card"><span>MODEL ESTIMATE · MONTHLY</span><strong>{money(prediction?.predictedMonthlySavings)}</strong><small>{monthlySavingsNote}</small></article>
      <article className="smart-overview-card"><span>BUDGET HEADROOM · MONTHLY</span><strong>{money(summary.baselineMonthlySavings)}</strong><small>Profile income less fixed bills and paid expenses; a transparent baseline</small></article>
    </section>

    <section className="cashflow-panel smart-explainer-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> SAVINGS ESTIMATE</div><h2>A clear view of the estimate</h2></div><span>{prediction ? `Model ${prediction.modelVersion}` : 'Model not connected'}</span></div>
      <div className="smart-explainer-grid">
        <p>{prediction ? `The model estimates ${money(prediction.predictedMonthlySavings)} in potential monthly savings from your profile income and recorded expense mix. The estimate comes from cross-sectional student profiles; the source data has no month-by-month history.` : 'Start the local Python ML service to calculate a savings estimate. This page will continue to show actual balances and the simulator while that service is offline.'}</p>
        <div className="smart-history-note"><strong>Historical savings chart</strong><span>No monthly savings snapshots are stored in Sprout yet, so this page does not draw a historical series.</span></div>
      </div>
      {modelEvaluation && <div className="smart-model-metrics" aria-label="Model evaluation"><span>Held-out dataset check</span><strong>R² {modelEvaluation.r2}</strong><strong>MAE {metric(modelEvaluation.mae)}</strong><strong>RMSE {metric(modelEvaluation.rmse)}</strong><small>{modelEvaluation.test_rows} test profiles · {modelEvaluation.unit}</small></div>}
      {modelEvaluation?.r2 < 0 && <p className="smart-model-caution">The regression performed worse than a mean-only estimate on held-out profiles. Treat its estimate as experimental. Eligibility also requires positive budget headroom and current cash after obligations.</p>}
    </section>

    <section className="smart-eligibility-panel">
      <div className={`smart-eligibility-status ${statusCopy[1]}`}><span className="health-dot" /><div><strong>{statusCopy[0]}</strong><p>{recommendation?.reason || recommendationError || 'Checking current cash, emergency savings and upcoming obligations.'}</p></div></div>
      <div className="smart-eligibility-settings">
        <label className="field"><span>Risk preference</span><select value={riskPreference} onChange={event => setRiskPreference(event.target.value)}><option value="low">Low</option><option value="moderate">Moderate</option><option value="high">High</option></select></label>
        <label className="field"><span>Investment duration</span><select value={horizonMonths} onChange={event => setHorizonMonths(event.target.value)}><option value="3">3 months</option><option value="6">6 months</option><option value="12">12 months</option><option value="36">3 years</option><option value="60">5 years</option><option value="120">10 years</option></select></label>
        <label className="field"><span>Emergency-fund target</span><select value={emergencyMonths} onChange={event => setEmergencyMonths(event.target.value)}>{[1, 2, 3, 4, 5, 6].map(month => <option value={month} key={month}>{month} {month === 1 ? 'month' : 'months'}</option>)}</select></label>
      </div>
      {recommendation?.reservedObligations > 0 && <div className="smart-obligation-note">Recorded bill reserve and unpaid obligations: <strong>{money(recommendation.reservedObligations)}</strong></div>}
      {recommendation?.allocations?.length > 0 && <div className="smart-allocation-row"><span>Illustrative monthly allocation · capped at {money(recommendation.suggestedMonthlyInvestment)}</span><div>{recommendation.allocations.map(item => <span key={item.categoryId}>{item.category} <strong>{item.share}% · {money(item.monthlyAmount)}</strong></span>)}</div></div>}
      {recommendation?.warnings?.map(warning => <small className="smart-disclaimer" key={warning}>{warning}</small>)}
    </section>

    {!summary.monthToDateCategorySpending.length && <section className="cashflow-empty smart-no-expenses"><strong>No expense mix recorded this month.</strong><p>The model can use your current expense categories after you log transactions. No expenses have been invented for this estimate.</p><button type="button" onClick={onTransactions}>Record transactions</button></section>}

    <section className="cashflow-panel smart-category-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> COMPARE OPTIONS</div><h2>Four ways to explore</h2></div><span>Illustrative scenarios only</span></div>
      <div className="smart-category-grid">
        {categories.map(category => <button type="button" key={category.id} className={`smart-category-card ${categoryId === category.id ? 'selected' : ''}`} onClick={() => setCategoryId(category.id)} aria-pressed={categoryId === category.id}>
          <span className="smart-category-risk">{category.risk} risk</span><strong>{category.name}</strong><small>Suggested horizon · {category.horizon}</small><p>{category.liquidity}</p><div className="smart-rate-list"><span>Low <b>{formatRate(category.scenarios.low)}</b></span><span>Moderate <b>{formatRate(category.scenarios.moderate)}</b></span><span>Higher <b>{formatRate(category.scenarios.high)}</b></span></div>
        </button>)}
      </div>
      <p className="smart-category-footnote">A SIP is a recurring way to invest, not an asset category. Liquid funds are not risk-free; digital gold carries price, platform and custody risks; recurring deposits follow provider interest and withdrawal terms.</p>
    </section>

    <section className="cashflow-panel smart-simulator-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> INVESTMENT SIMULATOR</div><h2>Try a monthly contribution</h2></div><span>Month-end contributions · monthly compounding</span></div>
      <div className="smart-simulator-fields">
        <label className="field"><span>Investment category</span><select value={categoryId} onChange={event => setCategoryId(event.target.value)}>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="field"><span>Monthly contribution (₹)</span><input type="number" min="0" max="10000000" step="1" value={monthlyContribution} onChange={event => setMonthlyContribution(event.target.value)} /></label>
        <label className="field"><span>Duration in months</span><input type="number" min="1" max="600" step="1" value={durationMonths} onChange={event => setDurationMonths(event.target.value)} /></label>
        <label className="field"><span>Scenario</span><select value={scenario} onChange={event => setScenario(event.target.value)}><option value="low">Negative / low</option><option value="moderate">Moderate</option><option value="high">Higher</option><option value="custom">Custom</option></select></label>
        <label className="field"><span>Assumed annual return (%)</span><input type="number" min="-90" max="100" step="0.1" value={annualRate} onChange={event => { setScenario('custom'); setAnnualRate(event.target.value) }} /></label>
      </div>
      <p className="smart-scenario-note">{selectedCategory?.name || 'Selected category'} · {selectedCategory ? `${scenario === 'custom' ? 'Custom' : `${scenario[0].toUpperCase()}${scenario.slice(1)} scenario`} assumption; hypothetical, not a market forecast.` : 'Illustrative, not a market forecast.'} {simulation?.compounding}</p>
      {guardrailAlert?.simulation && (
        <div className={`smart-guardrail-alert ${String(guardrailAlert.simulation.risk.overall || 'Low').toLowerCase()}`} role="status">
          <div className="smart-guardrail-head">
            <span className={`guardrail-badge ${String(guardrailAlert.simulation.risk.overall || 'Low').toLowerCase()}`}>
              <i className="guardrail-dot" />
              Pre-Investment Guardrail: {guardrailAlert.simulation.risk.overall} Risk
            </span>
            <div className="smart-guardrail-actions">
              {guardrailAlert.simulation.risk.overall !== 'Low' && (
                <button
                  type="button"
                  className="guardrail-ghost-btn"
                  onClick={() => {
                    const safeCat = guardrailAlert.snapshot?.recommendations?.saferCategory || 'liquid'
                    const resolvedSafeCat = safeCat === 'rd' && Number(durationMonths) < 6 ? 'liquid' : safeCat
                    setMonthlyContribution(String(guardrailAlert.snapshot?.recommendations?.maxSafeMonthlyInvestment ?? 0))
                    setCategoryId(resolvedSafeCat)
                  }}
                >
                  Use safe limit ({money(guardrailAlert.snapshot?.recommendations?.maxSafeMonthlyInvestment ?? 0)}/mo)
                </button>
              )}
              {onGuardrails && (
                <button type="button" className="guardrail-ghost-btn" onClick={onGuardrails}>What-If Simulator ↗</button>
              )}
            </div>
          </div>
          {guardrailAlert.simulation.alerts?.map(alert => (
            <p key={alert.id}>
              <strong>{alert.title}:</strong> {alert.message} <em>{alert.recommendation}</em>
            </p>
          ))}
        </div>
      )}
      {simulationError && <p className="status" role="status">{simulationError}</p>}
      <div className="smart-simulation-summary">
        <article><span>TOTAL INVESTED</span><strong>{money(simulation?.totalInvested)}</strong></article>
        <article><span>ESTIMATED FINAL VALUE</span><strong>{money(simulation?.estimatedFinalValue)}</strong></article>
        <article><span>ESTIMATED GAIN / LOSS</span><strong className={simulation?.estimatedGainOrLoss < 0 ? 'cashflow-negative' : ''}>{money(simulation?.estimatedGainOrLoss)}</strong></article>
      </div>
      <ProjectionChart points={simulation?.projection} />
      <p className="smart-disclaimer">Returns are assumptions you can change, not guarantees. Market-linked investments can lose value. Monthly compounding is used for this educational comparison and may differ from actual product terms.</p>
    </section>
  </main>
}

export default SmartInvest
