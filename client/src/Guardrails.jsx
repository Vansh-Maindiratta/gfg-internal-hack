import { useEffect, useRef, useState } from 'react'
import { guardrailsApi, savingsApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money, formatRunway } from './financialFormat.js'

const riskClass = level => ({ Low: 'low', Medium: 'medium', High: 'high' }[level] || 'medium')
const signedLog = value => Math.sign(value) * Math.log1p(Math.abs(value) / 1000)
const signedExp = value => Math.sign(value) * 1000 * Math.expm1(Math.abs(value))
const axisMoney = value => {
  const amount = Math.abs(Number(value) || 0)
  if (amount < 100000) return money(value)
  return `${Number(value) < 0 ? '−' : ''}₹${amount.toLocaleString('en-IN', { notation: 'compact', maximumFractionDigits: 1 })}`
}

const categoryVolatileDefaults = {
  liquid: 10,
  rd: 0,
  gold: 75,
  index: 100
}
const withdrawalKey = () => globalThis.crypto?.randomUUID?.() || `sprout-${Date.now()}-${Math.random().toString(36).slice(2)}`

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
  const compressed = maxVal - minVal > 100000
  const scale = compressed ? signedLog : value => value
  const unscale = compressed ? signedExp : value => value
  const scaledMin = scale(minVal)
  const scaledMax = scale(maxVal)
  const span = Math.max(1, scaledMax - scaledMin)
  const yMin = scaledMin - span * 0.1
  const yMax = scaledMax + span * 0.1

  const x = index => 56 + (index / Math.max(1, points.length - 1)) * 908
  const y = value => 270 - ((scale(value) - yMin) / Math.max(1, yMax - yMin)) * 225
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
          const value = unscale(yMax - step * ((yMax - yMin) / 3))
          return (
            <g key={step}>
              <line x1="56" x2="964" y1={yy} y2={yy} className="chart-gridline" />
              <text x="48" y={yy - 4} textAnchor="end" className="chart-axis-label">{axisMoney(value)}</text>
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
            <circle cx={x(index)} cy={y(point.baselineCash)} r="2.5" className="guardrail-sim-point"><title>{point.label} · Baseline liquid cash {money(point.baselineCash)}</title></circle>
            <circle cx={x(index)} cy={y(point.simulatedCash)} r="3.5" className="guardrail-sim-point"><title>{point.label} · What-If liquid cash {money(point.simulatedCash)}</title></circle>
            <circle cx={x(index)} cy={y(point.simulatedReserveAndInvested)} r="2.5" className="guardrail-sim-point"><title>{point.label} · Savings and invested {money(point.simulatedReserveAndInvested)}</title></circle>
            <circle cx={x(index)} cy={y(point.safetyFloor)} r="2.5" className="guardrail-sim-point"><title>{point.label} · Safety floor {money(point.safetyFloor)}</title></circle>
            <text x={x(index)} y="315" textAnchor="middle" className="chart-axis-label">{point.label}</text>
          </g>
        ))}
      </svg>
      {compressed && <p className="chart-scale-note">Scale compressed to keep small balances and larger one-time amounts visible together. Hover a point to see its exact value.</p>}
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
  const [liquidityData, setLiquidityData] = useState(null)
  const [consentStage, setConsentStage] = useState('')
  const [consentKey, setConsentKey] = useState('')
  const [consentBusy, setConsentBusy] = useState(false)
  const [consentError, setConsentError] = useState('')
  const [consentMessage, setConsentMessage] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const initializedInputs = useRef(false)
  const reviewedProposal = useRef('')
  const autoPrompted = useRef(false)

  const [inputs, setInputs] = useState({
    monthlySaving: 0,
    monthlyInvestment: 0,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    volatileSharePercent: 10,
    horizonMonths: 12
  })

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setRefreshKey(value => value + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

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
      if (rec && !initializedInputs.current) {
        const defaultCat = rec.saferCategory || 'liquid'
        setInputs({
          monthlySaving: rec.recommendedEmergencyTopUp || 0,
          monthlyInvestment: rec.maxSafeMonthlyInvestment || 0,
          oneTimeInvestment: 0,
          categoryId: defaultCat,
          volatileSharePercent: categoryVolatileDefaults[defaultCat] ?? 10,
          horizonMonths: 12
        })
        initializedInputs.current = true
      }
    }).catch(reason => {
      if (!cancelled) setError(reason.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : reason.message)
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [token, refreshKey])

  useEffect(() => {
    let cancelled = false
    savingsApi.liquidity(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not check whether savings could help with upcoming bills.')
      if (cancelled) return
      setLiquidityData(result)
      const proposal = result.proposal
      if (!proposal?.canWithdraw) {
        reviewedProposal.current = ''
        return
      }
      const signature = `${proposal.savingsBucket}:${proposal.shortfall}:${proposal.proposedWithdrawal}`
      if (!autoPrompted.current && reviewedProposal.current !== signature) {
        setConsentKey(withdrawalKey())
        setConsentError('')
        setConsentStage('review')
        autoPrompted.current = true
      }
    }).catch(reason => {
      if (!cancelled) setConsentError(reason.message === 'Failed to fetch' ? 'Could not check savings liquidity.' : reason.message)
    })
    return () => { cancelled = true }
  }, [token, refreshKey])

  async function declineSavingsUse() {
    const proposal = liquidityData?.proposal
    if (!proposal || consentBusy) return
    setConsentBusy(true)
    setConsentError('')
    try {
      const response = await savingsApi.declineWithdrawal(token, {
        idempotencyKey: consentKey || withdrawalKey(),
        bucket: proposal.savingsBucket,
        amountMinor: Math.round(proposal.proposedWithdrawal * 100)
      })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not record your choice.')
      const signature = `${proposal.savingsBucket}:${proposal.shortfall}:${proposal.proposedWithdrawal}`
      reviewedProposal.current = signature
      setConsentMessage('No problem. Your savings will remain untouched. You may need to reduce spending or arrange additional funds to cover this shortfall.')
      setConsentStage('')
    } catch (reason) {
      setConsentError(reason.message === 'Failed to fetch' ? 'Could not reach the server. Your savings were not changed.' : reason.message)
    } finally { setConsentBusy(false) }
  }

  async function confirmSavingsUse() {
    const proposal = liquidityData?.proposal
    if (!proposal || consentBusy) return
    setConsentBusy(true)
    setConsentError('')
    try {
      const response = await savingsApi.confirmWithdrawal(token, {
        consent: true,
        idempotencyKey: consentKey || withdrawalKey(),
        bucket: proposal.savingsBucket,
        amountMinor: Math.round(proposal.proposedWithdrawal * 100)
      })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'The withdrawal could not be completed.')
      setConsentMessage(`${money(result.transaction.amountMinor / 100)} was moved from ${result.transaction.bucket}. Your balances have been updated.`)
      setConsentStage('')
      autoPrompted.current = true
      setRefreshKey(value => value + 1)
    } catch (reason) {
      setConsentError(reason.message === 'Failed to fetch' ? 'Could not reach the server. Your balances were not changed.' : reason.message)
      if (reason.message.includes('changed')) {
        setConsentStage('review')
        setRefreshKey(value => value + 1)
      }
    } finally { setConsentBusy(false) }
  }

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

  function reviewSavingsOption() {
    if (!liquidityData?.proposal?.canWithdraw) return
    setConsentKey(withdrawalKey())
    setConsentError('')
    setConsentStage('review')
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

      {liquidityData?.proposal?.canWithdraw && <section className="liquidity-consent-banner" aria-live="polite">
        <div><strong>Your available cash may not cover upcoming expenses.</strong><p>You have {money(liquidityData.proposal.availableSavings)} in {liquidityData.proposal.savingsBucket}. Sprout will leave it untouched unless you approve one specific withdrawal.</p></div>
        <button type="button" className="guardrail-ghost-btn" onClick={reviewSavingsOption}>Review savings option</button>
      </section>}
      {consentMessage && <p className="liquidity-consent-note" role="status">{consentMessage}</p>}
      {consentError && !consentStage && <p className="status" role="status">{consentError}</p>}

      <section className="guardrail-risk-strip" aria-label="Risk indicators">
        <article className={`guardrail-risk-card ${riskClass(status.cashCrunchRisk)}`}>
          <div className="guardrail-card-top">
            <span className="metric-title">CASH-CRUNCH RISK <MetricInfo title="Cash-crunch risk">A warning based on current cash, upcoming obligations, estimated month-end balance, spending runway, budget headroom and the protected cash floor.</MetricInfo></span>
            <RiskBadge level={status.cashCrunchRisk} />
          </div>
          <strong>{liquidity.immediateShortfall > 0 ? `${money(liquidity.immediateShortfall)} shortfall` : `${money(balances.cashAfterUpcoming)} after bills`}</strong>
          <p>{status.cashCrunchReason}</p>
        </article>

        <article className={`guardrail-risk-card ${riskClass(status.emergencyRisk)}`}>
          <div className="guardrail-card-top">
            <span className="metric-title">EMERGENCY RESERVE <MetricInfo title="Emergency reserve">Your savings ledger balance compared with the minimum reserve target, calculated from essential monthly expenses and the cash safety floor.</MetricInfo></span>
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
            <span className="metric-title">INVESTMENT RISK CHECK <MetricInfo title="Investment risk check">Checks the selected investment plan against available liquidity, emergency savings, asset volatility and the chosen time horizon.</MetricInfo></span>
            <RiskBadge level={activeSim.risk.investment} />
          </div>
          <strong>{activeSim.risk.investment === 'Low' ? 'Investment plan within limits' : 'Review investment plan'}</strong>
          <p>
            {activeSim.risk.investment === 'Low'
              ? 'Your current what-if allocation fits the selected risk and liquidity checks.'
              : 'The current what-if allocation crosses at least one risk, horizon, or liquidity check.'}
          </p>
        </article>
      </section>

      <section className="cashflow-panel guardrail-snapshot-panel">
        <div className="history-heading">
          <div><div className="eyebrow"><span /> CASH-CRUNCH ANALYSIS</div><h2>Your actual liquidity picture</h2></div>
          <span>Live profile, ledger &amp; unpaid obligations</span>
        </div>
        <div className="guardrail-metrics-grid">
          <article><span className="metric-title">CURRENT BALANCE <MetricInfo title="Current balance">Opening profile balance plus paid income, minus paid expenses and savings allocations. Unpaid expenses are shown separately under upcoming obligations.</MetricInfo></span><strong>{money(balances.currentBalance)}</strong><small>Paid ledger less savings allocations</small></article>
          <article><span className="metric-title">UPCOMING OBLIGATIONS <MetricInfo title="Upcoming obligations">Remaining fixed bills plus all unpaid expense transactions. Already paid fixed bills are excluded from the remaining fixed-bill reserve.</MetricInfo></span><strong>{money(obligations.upcomingExpenses)}</strong><small>{money(obligations.remainingFixedBills)} fixed bills + {money(obligations.unpaidExpensesTotal)} unpaid</small></article>
          <article><span className="metric-title">MONTHLY BUDGET HEADROOM <MetricInfo title="Monthly budget headroom">Planned monthly income minus fixed bills and paid expenses. This only indicates an over-budget amount when a planned monthly income is configured.</MetricInfo></span><strong className={budget.monthlyBudgetIncome > 0 && budget.monthlyBudgetRemaining < 0 ? 'cashflow-negative' : ''}>{budget.monthlyBudgetIncome <= 0 ? 'No plan set' : budget.monthlyBudgetRemaining < 0 ? `Over budget by ${money(Math.abs(budget.monthlyBudgetRemaining))}` : money(budget.monthlyBudgetRemaining)}</strong><small>{budget.monthlyBudgetIncome > 0 ? `${money(budget.remainingSavingsGoal)} left for ${money(budget.savingsGoal)} savings goal` : 'Add monthly income in your profile to track budget headroom'}</small></article>
          <article><span className="metric-title">CASH SAFETY FLOOR <MetricInfo title="Cash safety floor">The minimum liquid balance protected by your micro-savings setting. It is a planning threshold, not a separate account balance.</MetricInfo></span><strong>{money(balances.cashSafetyFloor)}</strong><small>Micro-savings &amp; liquidity protection floor</small></article>
          <article><span className="metric-title">ESTIMATED MONTH-END CASH <MetricInfo title="Estimated month-end cash">Current balance minus upcoming obligations and projected remaining expenses. It assumes no future income and is an estimate based on recent spending when enough history exists.</MetricInfo></span><strong className={liquidity.projectedMonthEndCash < 0 ? 'cashflow-negative' : ''}>{liquidity.projectedMonthEndCash < 0 ? `Shortfall ${money(Math.abs(liquidity.projectedMonthEndCash))}` : money(liquidity.projectedMonthEndCash)}</strong><small>{obligations.sufficientHistory ? `Based on ${money(obligations.averageDailySpending)}/day spend` : 'Add 7+ expense days for spend pace'}</small></article>
          <article><span className="metric-title">ESTIMATED CASH RUNWAY <MetricInfo title="Estimated cash runway">Cash remaining after upcoming bills divided by average daily spending. This is a simple pace estimate, not a promise that spending or income will stay the same.</MetricInfo></span><strong>{liquidity.runwayDays == null ? '—' : formatRunway(liquidity.runwayDays)}</strong><small>{liquidity.runwayDays != null ? `After ${money(obligations.upcomingExpenses)} upcoming bills` : 'Needs 7+ days of expenses'}</small></article>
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
            <span className="metric-title">ONE-TIME INVESTMENT ROOM <MetricInfo title="One-time investment room">Cash available above upcoming bills, the safety floor, and any emergency reserve gap. This cap applies to a single investment today.</MetricInfo></span>
            <strong>{money(recommendations.maxSafeOneTimeInvestment)}</strong>
            <small>
              Available after reserving {money(obligations.upcomingExpenses)} for bills and {money(balances.cashSafetyFloor)} as your safety floor.
            </small>
          </div>
          <div className="guardrail-rec-box">
            <span className="metric-title">MONTHLY INVESTMENT ROOM <MetricInfo title="Monthly investment room">The lower of your positive planned budget headroom and liquid cash above the safety floor and emergency reserve gap. Without a planned income budget, this is limited by current cash room.</MetricInfo></span>
            <strong>{money(recommendations.maxSafeMonthlyInvestment)} / month</strong>
            <small>
              Max volatile share: {recommendations.recommendedVolatileCapPct}% · Prefer {recommendations.saferCategory === 'liquid' ? 'Liquid Mutual Funds' : 'Recurring Deposits'}.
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
              <input type="number" min="0" max="10000000" step="100" value={inputs.monthlySaving || ''} placeholder="e.g. 500" onChange={e => setInputs(p => ({ ...p, monthlySaving: e.target.value }))} aria-label="Monthly savings addition in rupees" />
            </label>

            <label className="guardrail-slider-field">
              <div><span>Monthly investment amount</span><strong>{money(inputs.monthlyInvestment)}</strong></div>
              <input type="range" min="0" max={sliderMax} step="100" value={Math.min(sliderMax, inputs.monthlyInvestment)} onChange={e => setInputs(p => ({ ...p, monthlyInvestment: Number(e.target.value) }))} />
              <input type="number" min="0" max="10000000" step="100" value={inputs.monthlyInvestment || ''} placeholder="e.g. 1,000" onChange={e => setInputs(p => ({ ...p, monthlyInvestment: e.target.value }))} aria-label="Monthly investment amount in rupees" />
            </label>

            <label className="guardrail-slider-field">
              <div><span>One-time investment amount</span><strong>{money(inputs.oneTimeInvestment)}</strong></div>
              <input type="range" min="0" max={sliderMax} step="100" value={Math.min(sliderMax, inputs.oneTimeInvestment)} onChange={e => setInputs(p => ({ ...p, oneTimeInvestment: Number(e.target.value) }))} />
              <input type="number" min="0" max="10000000" step="100" value={inputs.oneTimeInvestment || ''} placeholder="e.g. 5,000" onChange={e => setInputs(p => ({ ...p, oneTimeInvestment: e.target.value }))} aria-label="One-time investment amount in rupees" />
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
                  placeholder="e.g. 20"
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
                <article><span className="metric-title">POST-ACTION RUNWAY <MetricInfo title="Post-action runway">Estimated days of cash remaining after this plan, bills, and projected spending, divided by average daily spending.</MetricInfo></span><strong>{activeSim.impact.postActionRunwayDays == null ? '—' : formatRunway(activeSim.impact.postActionRunwayDays)}</strong></article>
                <article><span className="metric-title">SAFETY BUFFER MARGIN <MetricInfo title="Safety buffer margin">Cash after the planned action and upcoming obligations minus your cash safety floor. A deficit means the plan would leave cash below that floor.</MetricInfo></span><strong className={activeSim.impact.postActionBufferMargin < 0 ? 'cashflow-negative' : ''}>{money(activeSim.impact.postActionBufferMargin)}</strong></article>
                <article><span className="metric-title">VOLATILE EXPOSURE <MetricInfo title="Volatile exposure">The share of your proposed portfolio allocation assigned to higher-volatility assets, as entered in this simulator.</MetricInfo></span><strong>{activeSim.inputs.volatileSharePercent}%</strong></article>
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
      {consentStage && liquidityData?.proposal && <div className="consent-modal-backdrop">
        <section className="consent-modal" role="dialog" aria-modal="true" aria-labelledby="liquidity-consent-title">
          {consentStage === 'review' ? <>
            <div className="eyebrow"><span /> YOUR SAVINGS STAY YOURS</div>
            <h2 id="liquidity-consent-title">Your balance may run short</h2>
            <p>Your available balance is <strong>{money(liquidityData.proposal.availableBalance)}</strong>, while your estimated cash requirement is <strong>{money(liquidityData.proposal.requiredAmount)}</strong>.</p>
            <dl className="consent-breakdown">
              <div><dt>Shortfall</dt><dd>{money(liquidityData.proposal.shortfall)}</dd></div>
              <div><dt>Available savings · {liquidityData.proposal.savingsBucket}</dt><dd>{money(liquidityData.proposal.availableSavings)}</dd></div>
              <div><dt>Proposed withdrawal</dt><dd>{money(liquidityData.proposal.proposedWithdrawal)}</dd></div>
              <div><dt>Savings left after withdrawal</dt><dd>{money(liquidityData.proposal.remainingSavings)}</dd></div>
            </dl>
            {liquidityData.proposal.remainingShortfall > 0 && <p className="consent-partial-warning">This would still leave {money(liquidityData.proposal.remainingShortfall)} uncovered.</p>}
            <p className="consent-reassurance">Round-up settings do not authorize withdrawals. This request is for this amount and bucket only.</p>
            {consentError && <p className="status" role="alert">{consentError}</p>}
            <div className="consent-actions"><button type="button" className="guardrail-ghost-btn" onClick={declineSavingsUse} disabled={consentBusy}>No, keep my savings untouched</button><button type="button" className="guardrail-primary-btn" onClick={() => setConsentStage('confirm')} disabled={consentBusy}>Use {money(liquidityData.proposal.proposedWithdrawal)} from savings</button></div>
          </> : <>
            <div className="eyebrow"><span /> FINAL CONFIRMATION</div>
            <h2 id="liquidity-consent-title">Confirm this withdrawal?</h2>
            <p>Move exactly <strong>{money(liquidityData.proposal.proposedWithdrawal)}</strong> from <strong>{liquidityData.proposal.savingsBucket}</strong> into your available balance?</p>
            <p className="consent-reassurance">Your balance will change only after this confirmation succeeds. No investment or bank transfer will be started.</p>
            {consentError && <p className="status" role="alert">{consentError}</p>}
            <div className="consent-actions"><button type="button" className="guardrail-ghost-btn" onClick={() => setConsentStage('review')} disabled={consentBusy}>Go back</button><button type="button" className="guardrail-primary-btn" onClick={confirmSavingsUse} disabled={consentBusy}>{consentBusy ? 'Confirming…' : `Confirm ${money(liquidityData.proposal.proposedWithdrawal)} withdrawal`}</button></div>
          </>}
        </section>
      </div>}
    </main>
  )
}

export default Guardrails
