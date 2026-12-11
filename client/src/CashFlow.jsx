import { useEffect, useState } from 'react'
import { cashFlowApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money, formatRunway } from './financialFormat.js'

const axisMoney = value => {
  const amount = Math.abs(Number(value) || 0)
  if (amount < 100000) return money(value)
  return `${Number(value) < 0 ? '−' : ''}₹${amount.toLocaleString('en-IN', { notation: 'compact', maximumFractionDigits: 1 })}`
}
const dateLabel = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const runwayLabel = (days, hasExpenseHistory) => {
  if (days == null) return hasExpenseHistory ? 'Not enough spending data yet' : 'No spending recorded yet'
  return formatRunway(days)
}
const signedLog = value => Math.sign(value) * Math.log1p(Math.abs(value) / 1000)
const signedExp = value => Math.sign(value) * 1000 * Math.expm1(Math.abs(value))
const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0
}

function ForecastChart({ actual, projected }) {
  const all = [...actual, ...projected.slice(1)]
  if (all.length < 2) return <div className="cashflow-chart-empty">Add at least seven days of expense history to show a useful projection.</div>
  const times = all.map(item => Date.parse(`${item.date}T00:00:00Z`))
  const values = all.map(item => item.balance)
  const minTime = Math.min(...times), maxTime = Math.max(...times)
  const minValue = Math.min(...values), maxValue = Math.max(...values)
  const movement = values.slice(1).map((value, index) => Math.abs(value - values[index]))
  const compressed = maxValue - minValue > 100000 && Math.max(...movement) > Math.max(100000, median(movement) * 10)
  const scale = compressed ? signedLog : value => value
  const unscale = compressed ? signedExp : value => value
  const scaledValues = values.map(scale)
  const span = Math.max(1, Math.max(...scaledValues) - Math.min(...scaledValues))
  const yMin = Math.min(...scaledValues) - span * 0.12, yMax = Math.max(...scaledValues) + span * 0.12
  const x = date => 48 + ((Date.parse(`${date}T00:00:00Z`) - minTime) / Math.max(1, maxTime - minTime)) * 920
  const y = value => 270 - ((scale(value) - yMin) / Math.max(1, yMax - yMin)) * 230
  const path = points => points.map((item, index) => `${index ? 'L' : 'M'} ${x(item.date).toFixed(1)} ${y(item.balance).toFixed(1)}`).join(' ')
  const axisDates = [all[0].date, all[Math.floor((all.length - 1) / 2)].date, all.at(-1).date]

  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend"><span><i className="actual-key" /> Actual</span><span><i className="projected-key" /> Projected</span></div>
    {compressed && <p className="chart-scale-note">Scale compressed to keep large balance changes from flattening smaller movements. Hover a point for the exact amount.</p>}
    <svg className="cashflow-chart" viewBox="0 0 1000 330" role="img" aria-label="Balance history and projected balance for the next 30 days">
      {[0, 1, 2, 3].map(step => {
        const yy = 40 + step * 75
        const scaled = yMax - step * (yMax - yMin) / 3
        const value = unscale(scaled)
        return <g key={step}><line x1="48" x2="968" y1={yy} y2={yy} className="chart-gridline"/><text x="42" y={yy - 5} textAnchor="end" className="chart-axis-label">{axisMoney(value)}</text></g>
      })}
      <path d={path(actual)} className="chart-actual-line" />
      <path d={path(projected)} className="chart-projection-line" />
      {actual.map(point => <circle key={`a-${point.date}`} cx={x(point.date)} cy={y(point.balance)} r="3" className="chart-actual-point"><title>{dateLabel(point.date)} · actual balance {money(point.balance)}</title></circle>)}
      {projected.filter((_, index) => index > 0).map(point => <circle key={`p-${point.date}`} cx={x(point.date)} cy={y(point.balance)} r="3" className="chart-projection-point"><title>{dateLabel(point.date)} · estimated balance {money(point.balance)}</title></circle>)}
      {axisDates.map((date, index) => <text key={`${date}-${index}`} x={x(date)} y="315" textAnchor={index === 0 ? 'start' : index === 2 ? 'end' : 'middle'} className="chart-axis-label">{dateLabel(date)}</text>)}
    </svg>
  </div>
}

function DailySpendingChart({ series, averageDailySpending }) {
  if (!series.length) return <div className="cashflow-chart-empty">No transactions recorded in the last 30 days. Add transactions to compare money in and money out.</div>
  const maxValue = Math.max(1, averageDailySpending || 0, ...series.flatMap(item => [item.income, item.expenses]))
  const nonzeroValues = series.flatMap(item => [item.income, item.expenses]).filter(value => value > 0)
  const compressed = maxValue > 100000 && maxValue > median(nonzeroValues) * 10
  const scale = compressed ? value => Math.log1p(value / 1000) : value => value
  const unscale = compressed ? value => 1000 * Math.expm1(value) : value => value
  const yMax = scale(maxValue) * 1.15
  const y = value => 270 - (scale(value) / Math.max(1, yMax)) * 230
  const groupWidth = 920 / series.length
  const barWidth = Math.min(11, groupWidth * 0.28)
  const avgY = averageDailySpending == null ? null : y(averageDailySpending)
  const axisIndexes = [...new Set([0, 5, 10, 15, 20, 25, series.length - 1].filter(index => index >= 0 && index < series.length))]

  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend daily-chart-legend"><span><i className="income-key" /> Money in</span><span><i className="expense-key" /> Money out</span>{averageDailySpending != null && <span><i className="average-key" /> Avg. spent {money(averageDailySpending)}</span>}</div>
    {compressed && <p className="chart-scale-note">Scale compressed to keep an unusually large transaction from hiding everyday activity. Hover a bar for the exact amount.</p>}
    <svg className="cashflow-chart daily-bars-chart" viewBox="0 0 1000 330" role="img" aria-label="Grouped bar chart comparing actual daily income and expenses for the last 30 days">
      {[0, 1, 2, 3].map(step => {
        const yy = 40 + step * 75
        const scaled = yMax * (1 - step / 3)
        const value = unscale(scaled)
        return <g key={step}><line x1="48" x2="968" y1={yy} y2={yy} className="chart-gridline"/><text x="42" y={yy - 5} textAnchor="end" className="chart-axis-label">{axisMoney(value)}</text></g>
      })}
      {avgY != null && <g><line x1="48" x2="968" y1={avgY} y2={avgY} className="chart-average-line"/><text x="964" y={avgY - 5} textAnchor="end" className="chart-average-label">daily average</text></g>}
      {series.map((item, index) => {
        const center = 48 + index * groupWidth + groupWidth / 2
        const expenseHeight = Math.max(0, 270 - y(item.expenses))
        const incomeHeight = Math.max(0, 270 - y(item.income))
        return <g key={item.date}>
          <rect x={center - barWidth - 1} y={y(item.expenses)} width={barWidth} height={expenseHeight} rx="2" className="chart-expense-bar"><title>{dateLabel(item.date)} · expenses {money(item.expenses)}</title></rect>
          <rect x={center + 1} y={y(item.income)} width={barWidth} height={incomeHeight} rx="2" className="chart-income-bar"><title>{dateLabel(item.date)} · income {money(item.income)}</title></rect>
        </g>
      })}
      {axisIndexes.map(index => <text key={series[index].date} x={48 + index * groupWidth + groupWidth / 2} y="315" textAnchor="middle" className="chart-axis-label">{dateLabel(series[index].date)}</text>)}
    </svg>
  </div>
}

function CashFlow({ token, onTransactions, onSessionExpired }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setReload(value => value + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    cashFlowApi.get(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load the cash-flow forecast.')
      if (!cancelled) setData(result)
    }).catch(reason => { if (!cancelled) setError(reason.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : reason.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token, reload])

  const retry = () => setReload(value => value + 1)
  if (loading) return <main className="dashboard cashflow-page"><p className="empty-history">Loading your cash-flow forecast…</p></main>
  if (error) return <main className="dashboard cashflow-page"><div className="cashflow-error"><p>{error}</p><button type="button" onClick={retry}>Try again</button></div></main>
  if (!data) return null

  const { overview, daily, forecast, health, chart, period } = data
  const healthLabel = {
    healthy: 'Within Budget',
    caution: 'Getting Close',
    critical: health.overBudget ? 'Over Budget' : 'At Risk',
    budget_not_set: 'Budget Not Set',
    insufficient: 'Need More History'
  }[health.status] || 'Need More History'
  const monthName = new Date(`${period.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const hasTransactions = overview.monthlyIncome > 0 || overview.monthlyExpenses > 0 || forecast.historyDays > 0

  return <main className="dashboard cashflow-page">
    <section className="dashboard-welcome cashflow-welcome"><div><div className="eyebrow"><span /> CASH-FLOW FORECAST</div><h1>Cash flow &amp; runway.</h1><p>See how much money you have, what you can spend, and what may be left this month.</p></div><div className="cashflow-month">{monthName}<small>{period.daysRemaining} days left in month</small></div></section>
    <section className={`cashflow-top-grid ${hasTransactions ? 'has-transactions' : ''}`}>
      {!hasTransactions && <section className="cashflow-empty"><strong>Your forecast needs transaction history.</strong><p>Your opening balance is still included. Add dated income and expenses to calculate spending trends, runway, and a month-end estimate.</p><button type="button" onClick={onTransactions}>Record transactions</button></section>}
      <section className={`cashflow-health ${health.status}`}>
        <div className="cashflow-health-heading"><span className="health-dot" /><div><strong>{healthLabel}</strong><p>{health.message}</p></div></div>
        <div className="cashflow-budget"><div><span>Monthly plan used</span><strong>{overview.budgetUtilization == null ? 'Not available' : `${overview.budgetUtilization}%`}</strong></div>{overview.budgetUtilization != null && <div className="cashflow-meter"><span style={{ width: `${Math.min(100, overview.budgetUtilization)}%` }} /></div>}</div>
      </section>
    </section>
    <section className="cashflow-cards" aria-label="Financial overview">
      <article className="cashflow-card"><span className="metric-title">Money available <MetricInfo title="Money available">Your opening balance plus paid income, minus paid expenses and savings moved into your savings ledger.</MetricInfo></span><strong>{money(overview.availableBalance)}</strong><small>After recorded transactions and savings</small></article>
      <article className="cashflow-card"><span className="metric-title">Safe limit today <MetricInfo title="Safe limit today">The remaining flexible monthly plan divided across the days left in this month, capped by money available after unpaid fixed bills are reserved. Without a monthly income plan, this estimate is unavailable.</MetricInfo></span><strong>{daily.safeToSpend == null ? '—' : money(daily.safeToSpend)}</strong><small>{daily.safeToSpend == null ? 'Set a monthly budget to see your recommended daily spending limit.' : daily.withinLimit ? `${money(daily.spentToday)} spent today · ${money(daily.remainingToday)} of today’s limit left` : `${money(daily.spentToday - daily.safeToSpend)} over today’s limit`}</small></article>
      <article className="cashflow-card"><span className="metric-title">Est. month-end <MetricInfo title="Estimated money at month-end">Your current available balance minus projected expenses for the remaining days. The projection uses your recent recorded expense average and assumes no future income; it is not guaranteed.</MetricInfo></span><strong>{money(forecast.projectedMonthEndBalance)}</strong><small>{forecast.projectedMonthEndBalance == null ? 'We need at least 7 days of spending history to estimate this.' : 'Estimate based on recent spending · no future income assumed'}</small></article>
      <article className="cashflow-card"><span className="metric-title">Money may last <MetricInfo title="How long your money may last">Estimated by dividing money available after unpaid fixed bills are reserved by average daily paid expenses in the recent 30-day period. At least 7 days of history are needed. Very large results are shown as 100+ years for readability.</MetricInfo></span><strong>{runwayLabel(forecast.runwayDays, forecast.hasExpenseHistory)}</strong><small>{forecast.estimatedRunoutDate && forecast.runwayDays <= 36500 ? `At the recent pace · around ${dateLabel(forecast.estimatedRunoutDate)}` : 'Estimate from recent spending · not a guarantee'}</small></article>
      <article className="cashflow-card"><span className="metric-title">Avg. spent per day <MetricInfo title="Average spent per day">Paid expenses from the last 30 days divided by the days from your first recorded transaction in that period through today. Days without recorded expenses count as zero; time before the first transaction is not treated as tracked data.</MetricInfo></span><strong>{overview.averageDailySpending == null ? '—' : money(overview.averageDailySpending)}</strong><small>{overview.averageDailySpending == null ? forecast.hasExpenseHistory ? 'Not enough spending data yet' : 'No spending recorded yet' : `Based on ${forecast.historyDays} observed calendar days`}</small></article>
    </section>

    <section className="cashflow-chart-grid" aria-label="Cash flow charts">
      <section className="cashflow-panel">
        <div className="history-heading"><div><div className="eyebrow"><span /> 30-DAY OUTLOOK</div><h2>Balance projection</h2><p className="cashflow-panel-note">See how your money has changed and how much you may have left by month-end.</p></div><span>Past actual · future estimated</span></div>
        {forecast.sufficientHistory ? <ForecastChart actual={chart.actual} projected={chart.projected} /> : <div className="cashflow-chart-empty">Record at least 7 days of expenses to build a useful trend. No values are estimated until there is enough history.</div>}
      </section>

      <section className="cashflow-panel">
        <div className="history-heading"><div><div className="eyebrow"><span /> DAILY SPENDING PATTERN</div><h2>Money In vs Money Out</h2><p className="cashflow-panel-note">Compare how much money you received and spent each day.</p></div><span>Actual transactions · last 30 days</span></div>
        <DailySpendingChart series={chart.dailyCashFlow || []} averageDailySpending={forecast.sufficientHistory ? overview.averageDailySpending : null} />
      </section>
    </section>

    <section className="cashflow-panel cashflow-breakdown">
      <div className="history-heading"><div><div className="eyebrow"><span /> THIS MONTH</div><h2>Cash-flow breakdown</h2></div></div>
      <div className="cashflow-breakdown-groups">
        <section className="cashflow-breakdown-group"><h3>Money received and spent</h3><div className="cashflow-breakdown-grid">
          <article><span className="metric-title">Money received <MetricInfo title="Money received">The total of paid income transactions recorded during this month.</MetricInfo></span><strong>{money(overview.monthlyIncome)}</strong><small>{overview.monthlyIncome > 0 ? 'Paid income recorded this month' : 'No income recorded this month'}</small></article>
          <article><span className="metric-title">Money spent <MetricInfo title="Money spent">The total of paid expense transactions recorded during this month. Unpaid expenses are not included.</MetricInfo></span><strong>{money(overview.monthlyExpenses)}</strong><small>{overview.monthlyExpenses > 0 ? 'Paid expenses recorded this month' : 'No expenses recorded this month'}</small></article>
          <article><span className="metric-title">Difference <MetricInfo title="Income minus spending">Money received this month minus money spent this month. A positive amount means more paid income than paid expenses were recorded.</MetricInfo></span><strong>{money(overview.monthlyNetCashFlow)}</strong><small>Income minus spending · separate from your current balance</small></article>
        </div></section>
        <section className="cashflow-breakdown-group"><h3>Money to keep aside</h3><div className="cashflow-breakdown-grid">
          <article><span className="metric-title">Essential bills <MetricInfo title="Money set aside for bills">Your profile’s fixed monthly bills minus paid expenses categorized as housing, education, or health. Only those categories reduce the reserve.</MetricInfo></span><strong>{money(overview.reservedExpenses)}</strong><small>Fixed bills still to cover</small></article>
          <article><span className="metric-title">Money left after bills <MetricInfo title="Money left after bills">Current available balance minus the remaining fixed-bill reserve. This can be negative if recorded commitments exceed available money.</MetricInfo></span><strong>{money(overview.remainingBalanceAfterReservations)}</strong><small>After the remaining bill reserve</small></article>
        </div></section>
        <section className="cashflow-breakdown-group"><h3>What may happen next</h3><div className="cashflow-breakdown-grid">
          <article><span className="metric-title">Expected spending left <MetricInfo title="Expected spending left">Estimated average paid daily expenses multiplied by the remaining days after today. This appears only after at least 7 days of observed history with spending.</MetricInfo></span><strong>{money(forecast.projectedRemainingExpenses)}</strong><small>{forecast.projectedRemainingExpenses == null ? 'Not enough history to estimate spending' : 'Estimate using recent spending'}</small></article>
          <article><span className="metric-title">Upcoming income <MetricInfo title="Money expected to arrive">This app does not record scheduled income yet, so no future income is included in the projection. “Not tracked” means there is no scheduled-income feature; it does not mean you have no expected income.</MetricInfo></span><strong>{forecast.confirmedUpcomingIncome > 0 ? money(forecast.confirmedUpcomingIncome) : 'Not tracked'}</strong><small>Scheduled income is not recorded in the app</small></article>
        </div></section>
      </div>
    </section>
  </main>
}

export default CashFlow
