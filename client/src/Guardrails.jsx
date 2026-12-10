import { useEffect, useState } from 'react'
import { guardrailsApi } from './api.js'

const money = value => value == null ? '—' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const riskClass = level => ({ Low: 'low', Medium: 'medium', High: 'high' }[level] || 'medium')

const categoryVolatileDefaults = {
  liquid: 10,
  rd: 0,
  gold: 75,
  index: 100
}

function RiskBadge({ level, label }) {
  return (
    <span className={`guardrail-badge ${riskClass(level)}`}>
      <i className="guardrail-dot" />
      {label ? `${label}: ` : ''}{level} Risk
    </span>
  )
}

function WhatIfTrajectoryChart({ points }) {
  if (!points?.length) {
    return <div className="cashflow-chart-empty">Adjust saving or investment amounts to visualize your cash and liquidity trajectory.</div>
  }

  const allValues = points.flatMap(point => [
    point.baselineCash,
    point.simulatedCash,
    point.simulatedReserveAndInvested,
    point.safetyFloor
  ])
  const minVal = Math.min(0, ...allValues)
  const maxVal = Math.max(100, ...allValues)
  const span = Math.max(1, maxVal - minVal)
  const yMin = minVal - span * 0.1
  const yMax = maxVal + span * 0.1

  const x = index => 56 + (index / Math.max(1, points.length - 1)) * 908
  const y = value => 270 - ((value - yMin) / Math.max(1, yMax - yMin)) * 225
  const buildPath = key => points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(point[key]).toFixed(1)}`).join(' ')
  const zeroY = y(0)

  return (
    <div className="cashflow-chart-wrap">
      <div className="cashflow-chart-legend">
        <span><i className="actual-key" /> Baseline liquid cash</span>
        <span><i className="guardrail-sim-key" /> What-If liquid cash</span>
        <span><i className="guardrail-reserve-key" /> Savings &amp; invested</span>
        <span><i className="projected-key" /> Safety floor</span>
      </div>
      <svg className="cashflow-chart" viewBox="0 0 1000 330" role="img" aria-label="What-If cash liquidity and savings trajectory over upcoming months">
        {[0, 1, 2, 3].map(step => {
          const yy = 45 + step * 75
          const value = yMax - step * ((yMax - yMin) / 3)
          return (
            <g key={step}>
              <line x1="56" x2="964" y1={yy} y2={yy} className="chart-gridline" />
              <text x="48" y={yy - 4} textAnchor="end" className="chart-axis-label">{money(value)}</text>
            </g>
          )
        })}
        {zeroY >= 40 && zeroY <= 275 && (
          <line x1="56" x2="964" y1={zeroY} y2={zeroY} className="guardrail-zero-line" />
        )}
        <path d={buildPath('safetyFloor')} className="chart-projection-line" />
        <path d={buildPath('baselineCash')} className="chart-actual-line" />
        <path d={buildPath('simulatedCash')} className="guardrail-sim-line" />
        <path d={buildPath('simulatedReserveAndInvested')} className="guardrail-reserve-line" />
        {points.map((point, index) => (
          <g key={point.month}>
            <circle cx={x(index)} cy={y(point.simulatedCash)} r="3.5" className="guardrail-sim-point">
              <title>{point.label} · What-If cash {money(point.simulatedCash)}</title>
            </circle>
            <text x={x(index)} y="315" textAnchor="middle" className="chart-axis-label">{point.label}</text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function Guardrails({ token, onTransactions, onSmartInvest, onMicroSavings, onSessionExpired }) {
  const [overview, setOverview] = useState(null)
  const [simulation, setSimulation] = useState(null)
  const [loading, setLoading] = useState(true)
  const [simLoading, setSimLoading] = useState(false)
  const [error, setError] = useState('')
  const [simError, setSimError] = useState('')

  const [inputs, setInputs] = useState({
    monthlySaving: 0,
    monthlyInvestment: 0,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    volatileSharePercent: 10,
    horizonMonths: 12
  })

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    guardrailsApi.overview(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load risk guardrails.')
      if (cancelled) return
      setOverview(result)
      setSimulation(result.baseline)
      const rec = result.snapshot?.recommendations
      if (rec) {
        const defaultCat = rec.saferCategory || 'liquid'
        setInputs({
          monthlySaving: rec.recommendedEmergencyTopUp || 0,
          monthlyInvestment: rec.maxSafeMonthlyInvestment || 0,
          oneTimeInvestment: 0,
          categoryId: defaultCat,
          volatileSharePercent: categoryVolatileDefaults[defaultCat] ?? 10,
          horizonMonths: 12
        })
      }
    }).catch(reason => {
      if (!cancelled) setError(reason.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : reason.message)
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [token])

  useEffect(() => {
    if (!overview) return
    const ms = Number(inputs.monthlySaving)
    const mi = Number(inputs.monthlyInvestment)
    const oi = Number(inputs.oneTimeInvestment)
    const vol = Number(inputs.volatileSharePercent)
    const hm = Number(inputs.horizonMonths)
    if (
      !Number.isFinite(ms) || ms < 0 ||
      !Number.isFinite(mi) || mi < 0 ||
      !Number.isFinite(oi) || oi < 0 ||
      !Number.isFinite(vol) || vol < 0 || vol > 100 ||
      !Number.isInteger(hm) || hm < 1 || hm > 600
    ) {
      return
    }

    let cancelled = false
    setSimLoading(true)
    setSimError('')
    const timer = setTimeout(() => {
      guardrailsApi.simulate(token, {
        monthlySaving: ms,
        monthlyInvestment: mi,
        oneTimeInvestment: oi,
        categoryId: inputs.categoryId,
        volatileSharePercent: vol,
        horizonMonths: hm
      }).then(async response => {
        const result = await response.json()
        if (response.status === 401) return onSessionExpired(result.message)
        if (!response.ok) throw new Error(result.message || 'Could not run what-if simulation.')
        if (!cancelled) setSimulation(result.simulation)
      }).catch(reason => {
        if (!cancelled) setSimError(reason.message)
      }).finally(() => {
        if (!cancelled) setSimLoading(false)
      })
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [token, overview, inputs])

  if (loading) return <main className="dashboard guardrails-page"><p className="empty-history">Analyzing liquidity &amp; behavioral risk guardrails…</p></main>
  if (error) return <main className="dashboard guardrails-page"><div className="cashflow-error"><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Try again</button></div></main>
  if (!overview) return null

  const { snapshot, baseline, investmentCategories = [] } = overview
  const activeSim = simulation || baseline
  const { balances, obligations, budget, liquidity, recommendations, status } = snapshot
  const sliderMax = Math.max(5000, Math.ceil((Math.max(balances.currentBalance, budget.monthlyBudgetIncome, 5000) * 1.2) / 500) * 500)

  function updateCategory(nextCat) {
    setInputs(prev => ({
      ...prev,
      categoryId: nextCat,
      volatileSharePercent: nextCat === 'custom' ? prev.volatileSharePercent : (categoryVolatileDefaults[nextCat] ?? 25)
    }))
  }

  function applySaferPlan() {
    if (!activeSim?.saferPlan) return
    setInputs({
      monthlySaving: activeSim.saferPlan.monthlySaving,
      monthlyInvestment: activeSim.saferPlan.monthlyInvestment,
      oneTimeInvestment: activeSim.saferPlan.oneTimeInvestment,
      categoryId: activeSim.saferPlan.categoryId,
      volatileSharePercent: activeSim.saferPlan.volatileSharePercent,
      horizonMonths: activeSim.saferPlan.horizonMonths
    })
  }

  function testHighRiskStress() {
    const stressAmount = Math.max(2000, Math.round(Math.max(balances.currentBalance, budget.monthlyBudgetIncome, 4000) * 0.6))
    setInputs({
      monthlySaving: 0,
      monthlyInvestment: stressAmount,
      oneTimeInvestment: Math.round(stressAmount * 0.5),
      categoryId: 'index',
      volatileSharePercent: 100,
      horizonMonths: 6
    })
  }

  function resetInputs() {
    setInputs({
      monthlySaving: 0,
      monthlyInvestment: 0,
      oneTimeInvestment: 0,
      categoryId: recommendations.saferCategory || 'liquid',
      volatileSharePercent: categoryVolatileDefaults[recommendations.saferCategory || 'liquid'] ?? 10,
      horizonMonths: 12
    })
  }

  const maxBarCash = Math.max(1, balances.currentBalance, activeSim.impact.beforeCashAfterObligations, activeSim.impact.postActionCashAfterObligations, balances.cashSafetyFloor)

  return (
    <main className="dashboard guardrails-page">
      <section className="dashboard-welcome cashflow-welcome">
        <div>
          <div className="eyebrow"><span /> BEHAVIORAL RISK &amp; LIQUIDITY GUARDRAILS</div>
          <h1>Stay liquid before you risk.</h1>
          <p>Real-time cash-crunch detection, volatile asset alerts, emergency reserve targets, and a live What-If simulator built from your actual balances and obligations.</p>
        </div>
        <div className="guardrail-header-badges">
          <RiskBadge level={baseline.risk.overall} label="Current" />
          <small>{obligations.daysRemaining} days left in month</small>
        </div>
      </section>

      <section className="guardrail-risk-strip" aria-label="Risk indicators">
        <article className={`guardrail-risk-card ${riskClass(status.cashCrunchRisk)}`}>
          <div className="guardrail-card-top">
            <span>CASH-CRUNCH RISK</span>
            <RiskBadge level={status.cashCrunchRisk} />
          </div>
          <strong>{liquidity.immediateShortfall > 0 ? `${money(liquidity.immediateShortfall)} shortfall` : `${money(balances.cashAfterUpcoming)} after bills`}</strong>
          <p>{status.cashCrunchReason}</p>
        </article>

        <article className={`guardrail-risk-card ${riskClass(status.emergencyRisk)}`}>
          <div className="guardrail-card-top">
            <span>EMERGENCY RESERVE</span>
            <RiskBadge level={status.emergencyRisk} />
          </div>
          <strong>{money(balances.savingsBalance)} / {money(recommendations.minEmergencyReserve)}</strong>
          <p>
            {recommendations.emergencyReserveGap > 0
              ? `${money(recommendations.emergencyReserveGap)} below your 1-month minimum emergency cash reserve (${liquidity.emergencyCoveragePct}% funded).`
              : `Minimum 1-month emergency reserve funded (${liquidity.emergencyCoveragePct}%). Ideal 3-month target: ${money(recommendations.idealEmergencyReserve)}.`}
          </p>
        </article>

        <article className={`guardrail-risk-card ${riskClass(activeSim.risk.investment)}`}>
          <div className="guardrail-card-top">
            <span>INVESTMENT RISK GUARD</span>
            <RiskBadge level={activeSim.risk.investment} />
          </div>
          <strong>Safe limit: {money(recommendations.maxSafeMonthlyInvestment)}/mo</strong>
          <p>
            {recommendations.maxSafeOneTimeInvestment > 0
              ? `Up to ${money(recommendations.maxSafeOneTimeInvestment)} lump sum available above your ${money(balances.cashSafetyFloor)} safety floor and obligations.`
              : 'Hold new investments until upcoming obligations and minimum emergency reserves are covered.'}
          </p>
        </article>
      </section>

      <section className="cashflow-panel guardrail-snapshot-panel">
        <div className="history-heading">
          <div><div className="eyebrow"><span /> CASH-CRUNCH ANALYSIS</div><h2>Your actual liquidity picture</h2></div>
          <span>Live profile, ledger &amp; unpaid obligations</span>
        </div>
        <div className="guardrail-metrics-grid">
          <article><span>CURRENT BALANCE</span><strong>{money(balances.currentBalance)}</strong><small>Paid ledger less savings allocations</small></article>
          <article><span>UPCOMING OBLIGATIONS</span><strong>{money(obligations.upcomingExpenses)}</strong><small>{money(obligations.remainingFixedBills)} fixed bills + {money(obligations.unpaidExpensesTotal)} unpaid</small></article>
          <article><span>MONTHLY BUDGET LEFT</span><strong className={budget.monthlyBudgetRemaining < 0 ? 'cashflow-negative' : ''}>{money(budget.monthlyBudgetRemaining)}</strong><small>{money(budget.remainingSavingsGoal)} left for {money(budget.savingsGoal)} savings goal</small></article>
          <article><span>CASH SAFETY FLOOR</span><strong>{money(balances.cashSafetyFloor)}</strong><small>Micro-savings &amp; liquidity protection floor</small></article>
          <article><span>PROJECTED MONTH-END</span><strong className={liquidity.projectedMonthEndCash < 0 ? 'cashflow-negative' : ''}>{money(liquidity.projectedMonthEndCash)}</strong><small>{obligations.sufficientHistory ? `Based on ${money(obligations.averageDailySpending)}/day spend` : 'Add 7+ expense days for spend pace'}</small></article>
          <article><span>LIQUIDITY RUNWAY</span><strong>{liquidity.runwayDays == null ? '—' : `${liquidity.runwayDays} days`}</strong><small>{liquidity.runwayDays != null ? `After ${money(obligations.upcomingExpenses)} upcoming bills` : 'Needs 7+ days of expenses'}</small></article>
        </div>
      </section>

      <section className="cashflow-panel guardrail-recommendations-panel">
        <div className="history-heading">
          <div><div className="eyebrow"><span /> SMART RECOMMENDATIONS</div><h2>Safer limits &amp; emergency cash targets</h2></div>
          <div className="guardrail-quick-links">
            <button type="button" className="guardrail-ghost-btn" onClick={onTransactions}>Review expenses</button>
            <button type="button" className="guardrail-ghost-btn" onClick={onMicroSavings}>Adjust safety floor</button>
            <button type="button" className="guardrail-ghost-btn" onClick={onSmartInvest}>Open Smart Invest</button>
          </div>
        </div>
        <div className="guardrail-rec-grid">
          <div className="guardrail-rec-box">
            <span>RECOMMENDED MINIMUM EMERGENCY RESERVE</span>
            <strong>{money(recommendations.minEmergencyReserve)}</strong>
            <small>
              Calculated from your essential monthly expenses ({money(liquidity.essentialMonthlyExpenses)}) and safety floor ({money(balances.cashSafetyFloor)}).
              {recommendations.recommendedEmergencyTopUp > 0 && ` Suggested immediate monthly saving: ${money(recommendations.recommendedEmergencyTopUp)}.`}
            </small>
          </div>
          <div className="guardrail-rec-box">
            <span>SUGGESTED SAFE INVESTMENT CAP</span>
            <strong>{money(recommendations.maxSafeMonthlyInvestment)} / month</strong>
            <small>
              Max lump-sum safe today: {money(recommendations.maxSafeOneTimeInvestment)} · Max volatile share: {recommendations.recommendedVolatileCapPct}% · Prefer {recommendations.saferCategory === 'liquid' ? 'Liquid Mutual Funds' : 'Recurring Deposits'}.
            </small>
          </div>
        </div>
      </section>

      <section className="cashflow-panel guardrail-simulator-panel">
        <div className="history-heading">
          <div>
            <div className="eyebrow"><span /> WHAT-IF GUARDRAIL SIMULATOR</div>
            <h2>Test saving &amp; investment decisions before committing</h2>
          </div>
          <div className="guardrail-preset-actions">
            <button type="button" className="guardrail-ghost-btn" onClick={applySaferPlan}>Apply safer plan</button>
            <button type="button" className="guardrail-ghost-btn danger" onClick={testHighRiskStress}>Test high-risk scenario</button>
            <button type="button" className="guardrail-ghost-btn" onClick={resetInputs}>Reset</button>
          </div>
        </div>

        <div className="guardrail-sim-layout">
          <div className="guardrail-sim-controls">
            <label className="guardrail-slider-field">
              <div><span>Monthly savings addition</span><strong>{money(inputs.monthlySaving)}</strong></div>
              <input type="range" min="0" max={sliderMax} step="100" value={Math.min(sliderMax, inputs.monthlySaving)} onChange={e => setInputs(p => ({ ...p, monthlySaving: Number(e.target.value) }))} />
              <input type="number" min="0" max="10000000" step="100" value={inputs.monthlySaving} onChange={e => setInputs(p => ({ ...p, monthlySaving: e.target.value }))} aria-label="Monthly savings addition in rupees" />
            </label>

            <label className="guardrail-slider-field">
              <div><span>Monthly investment amount</span><strong>{money(inputs.monthlyInvestment)}</strong></div>
              <input type="range" min="0" max={sliderMax} step="100" value={Math.min(sliderMax, inputs.monthlyInvestment)} onChange={e => setInputs(p => ({ ...p, monthlyInvestment: Number(e.target.value) }))} />
              <input type="number" min="0" max="10000000" step="100" value={inputs.monthlyInvestment} onChange={e => setInputs(p => ({ ...p, monthlyInvestment: e.target.value }))} aria-label="Monthly investment amount in rupees" />
            </label>

            <label className="guardrail-slider-field">
              <div><span>One-time investment amount</span><strong>{money(inputs.oneTimeInvestment)}</strong></div>
              <input type="range" min="0" max={sliderMax} step="100" value={Math.min(sliderMax, inputs.oneTimeInvestment)} onChange={e => setInputs(p => ({ ...p, oneTimeInvestment: Number(e.target.value) }))} />
              <input type="number" min="0" max="10000000" step="100" value={inputs.oneTimeInvestment} onChange={e => setInputs(p => ({ ...p, oneTimeInvestment: e.target.value }))} aria-label="One-time investment amount in rupees" />
            </label>

            <div className="guardrail-select-row">
              <label className="field">
                <span>Asset category</span>
                <select value={inputs.categoryId} onChange={e => updateCategory(e.target.value)}>
                  {investmentCategories.map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name} ({cat.risk})</option>
                  ))}
                  <option value="custom">Custom volatile mix</option>
                </select>
              </label>

              <label className="field">
                <span>Volatile asset share (%)</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="5"
                  value={inputs.volatileSharePercent}
                  onChange={e => setInputs(p => ({ ...p, categoryId: 'custom', volatileSharePercent: e.target.value }))}
                />
              </label>

              <label className="field">
                <span>Time horizon</span>
                <select value={inputs.horizonMonths} onChange={e => setInputs(p => ({ ...p, horizonMonths: Number(e.target.value) }))}>
                  <option value={3}>3 months</option>
                  <option value={6}>6 months</option>
                  <option value={12}>12 months</option>
                  <option value={24}>2 years</option>
                  <option value={36}>3 years</option>
                  <option value={60}>5 years</option>
                  <option value={120}>10 years</option>
                </select>
              </label>
            </div>
          </div>

          <div className="guardrail-sim-results">
            <div className={`guardrail-sim-banner ${riskClass(activeSim.risk.overall)}`}>
              <div>
                <RiskBadge level={activeSim.risk.overall} label="Simulated" />
                <strong>{simLoading ? 'Recalculating scenario…' : `First-month commitment: ${money(activeSim.impact.firstMonthTotalOutflow)}`}</strong>
              </div>
              <span>Cash-Crunch: {activeSim.risk.cashCrunch} · Investment: {activeSim.risk.investment}</span>
            </div>

            {simError && <p className="status" role="status">{simError}</p>}

            <div className="guardrail-impact-bars">
              <div className="guardrail-bar-row">
                <div><span>Cash after obligations (Now → After)</span><strong>{money(activeSim.impact.beforeCashAfterObligations)} → <em className={activeSim.impact.postActionCashAfterObligations < balances.cashSafetyFloor ? 'cashflow-negative' : ''}>{money(activeSim.impact.postActionCashAfterObligations)}</em></strong></div>
                <div className="guardrail-meter"><span style={{ width: `${Math.max(0, Math.min(100, (activeSim.impact.postActionCashAfterObligations / maxBarCash) * 100))}%` }} className={activeSim.impact.postActionCashAfterObligations < balances.cashSafetyFloor ? 'danger' : ''} /></div>
              </div>

              <div className="guardrail-bar-row">
                <div><span>Monthly savings goal progress</span><strong>{activeSim.impact.beforeGoalCompletionPct}% → {activeSim.impact.postActionGoalCompletionPct}%</strong></div>
                <div className="guardrail-meter"><span style={{ width: `${activeSim.impact.postActionGoalCompletionPct}%` }} /></div>
              </div>

              <div className="guardrail-bar-row">
                <div><span>Minimum emergency reserve coverage</span><strong>{liquidity.emergencyCoveragePct}% → {activeSim.impact.postActionEmergencyCoveragePct}%</strong></div>
                <div className="guardrail-meter"><span style={{ width: `${activeSim.impact.postActionEmergencyCoveragePct}%` }} className={activeSim.impact.postActionEmergencyCoveragePct < 50 ? 'warn' : ''} /></div>
              </div>

              <div className="guardrail-mini-stats">
                <article><span>POST-ACTION RUNWAY</span><strong>{activeSim.impact.postActionRunwayDays == null ? '—' : `${activeSim.impact.postActionRunwayDays} days`}</strong></article>
                <article><span>SAFETY BUFFER MARGIN</span><strong className={activeSim.impact.postActionBufferMargin < 0 ? 'cashflow-negative' : ''}>{money(activeSim.impact.postActionBufferMargin)}</strong></article>
                <article><span>VOLATILE EXPOSURE</span><strong>{activeSim.inputs.volatileSharePercent}%</strong></article>
              </div>
            </div>
          </div>
        </div>

        <div className="guardrail-chart-block">
          <WhatIfTrajectoryChart points={activeSim.trajectory} />
        </div>

        <div className="guardrail-alerts-list" aria-live="polite">
          <h3>Active Behavioral &amp; Risk Alerts</h3>
          {activeSim.alerts.map(alert => (
            <article key={alert.id} className={`guardrail-alert-item ${riskClass(alert.level)}`}>
              <div className="guardrail-alert-head">
                <RiskBadge level={alert.level} />
                <strong>{alert.title}</strong>
              </div>
              <p>{alert.message}</p>
              <small><strong>Action:</strong> {alert.recommendation}</small>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

export default Guardrails
