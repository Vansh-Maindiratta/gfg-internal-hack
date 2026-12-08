import { useEffect, useState } from 'react'
import { cashFlowApi } from './api.js'

const money = value => value == null ? '—' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const dateLabel = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function ForecastChart({ actual, projected }) {
  const all = [...actual, ...projected.slice(1)]
  if (all.length < 2) return <div className="cashflow-chart-empty">Add at least seven days of expense history to show a useful projection.</div>
  const times = all.map(item => Date.parse(`${item.date}T00:00:00Z`))
  const values = all.map(item => item.balance)
  const minTime = Math.min(...times), maxTime = Math.max(...times)
  const minValue = Math.min(...values), maxValue = Math.max(...values)
  const span = Math.max(1, maxValue - minValue)
  const yMin = minValue - span * 0.12, yMax = maxValue + span * 0.12
  const x = date => 48 + ((Date.parse(`${date}T00:00:00Z`) - minTime) / Math.max(1, maxTime - minTime)) * 920
  const y = value => 270 - ((value - yMin) / Math.max(1, yMax - yMin)) * 230
  const path = points => points.map((item, index) => `${index ? 'L' : 'M'} ${x(item.date).toFixed(1)} ${y(item.balance).toFixed(1)}`).join(' ')
  const axisDates = [all[0].date, all[Math.floor((all.length - 1) / 2)].date, all.at(-1).date]

  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend"><span><i className="actual-key" /> Actual</span><span><i className="projected-key" /> Projected</span></div>
    <svg className="cashflow-chart" viewBox="0 0 1000 330" role="img" aria-label="Balance history and projected balance for the next 30 days">
      {[0, 1, 2, 3].map(step => {
        const yy = 40 + step * 75
        const value = yMax - step * (yMax - yMin) / 3
        return <g key={step}><line x1="48" x2="968" y1={yy} y2={yy} className="chart-gridline"/><text x="42" y={yy - 5} textAnchor="end" className="chart-axis-label">{money(value)}</text></g>
      })}
      <path d={path(actual)} className="chart-actual-line" />
      <path d={path(projected)} className="chart-projection-line" />
      {actual.filter((_, index) => index % 5 === 0 || index === actual.length - 1).map(point => <circle key={`a-${point.date}`} cx={x(point.date)} cy={y(point.balance)} r="3.5" className="chart-actual-point"><title>{dateLabel(point.date)} · actual {money(point.balance)}</title></circle>)}
      {projected.filter((_, index) => index > 0 && index % 5 === 0).map(point => <circle key={`p-${point.date}`} cx={x(point.date)} cy={y(point.balance)} r="3.5" className="chart-projection-point"><title>{dateLabel(point.date)} · projected {money(point.balance)}</title></circle>)}
      {axisDates.map((date, index) => <text key={`${date}-${index}`} x={x(date)} y="315" textAnchor={index === 0 ? 'start' : index === 2 ? 'end' : 'middle'} className="chart-axis-label">{dateLabel(date)}</text>)}
    </svg>
  </div>
}

function DailySpendingChart({ series, averageDailySpending }) {
  if (!series.length) return <div className="cashflow-chart-empty">Add income or expense transactions to compare daily amounts.</div>
  const maxValue = Math.max(1, averageDailySpending || 0, ...series.flatMap(item => [item.income, item.expenses]))
  const yMax = maxValue * 1.15
  const y = value => 270 - (value / yMax) * 230
  const groupWidth = 920 / series.length
  const barWidth = Math.min(11, groupWidth * 0.28)
  const avgY = averageDailySpending == null ? null : y(averageDailySpending)
  const axisIndexes = [...new Set([0, 5, 10, 15, 20, 25, series.length - 1].filter(index => index >= 0 && index < series.length))]

  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend daily-chart-legend"><span><i className="income-key" /> Income</span><span><i className="expense-key" /> Expenses</span>{averageDailySpending != null && <span><i className="average-key" /> Avg. expenses {money(averageDailySpending)}</span>}</div>
    <svg className="cashflow-chart daily-bars-chart" viewBox="0 0 1000 330" role="img" aria-label="Grouped bar chart comparing actual daily income and expenses for the last 30 days">
      {[0, 1, 2, 3].map(step => {
        const yy = 40 + step * 75
        const value = yMax * (1 - step / 3)
        return <g key={step}><line x1="48" x2="968" y1={yy} y2={yy} className="chart-gridline"/><text x="42" y={yy - 5} textAnchor="end" className="chart-axis-label">{money(value)}</text></g>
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
  const healthLabel = { healthy: 'Healthy', caution: 'Caution', critical: 'Critical', insufficient: 'More history needed' }[health.status]
  const monthName = new Date(`${period.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const hasTransactions = overview.monthlyIncome > 0 || overview.monthlyExpenses > 0 || forecast.historyDays > 0

  return <main className="dashboard cashflow-page">
    <section className="dashboard-welcome cashflow-welcome"><div><div className="eyebrow"><span /> CASH-FLOW FORECAST</div><h1>Cash flow &amp; runway.</h1><p>Understand today's spending capacity and estimate how long your balance may last.</p></div><div className="cashflow-month">{monthName}<small>{period.daysRemaining} days left in month</small></div></section>
    {!hasTransactions && <section className="cashflow-empty"><strong>Your forecast needs transaction history.</strong><p>Your opening balance is still included. Add dated income and expenses to calculate spending trends, runway, and a month-end estimate.</p><button type="button" onClick={onTransactions}>Record transactions</button></section>}
    <section className="cashflow-cards" aria-label="Financial overview">
      <article className="cashflow-card"><span>AVAILABLE BALANCE</span><strong>{money(overview.availableBalance)}</strong><small>Opening balance plus recorded paid transactions</small></article>
      <article className="cashflow-card"><span>DAILY SAFE-TO-SPEND</span><strong>{money(daily.safeToSpend)}</strong><small className={daily.withinLimit ? 'cashflow-positive' : 'cashflow-negative'}>{money(daily.spentToday)} spent today · {money(daily.remainingToday)} left · {daily.withinLimit ? 'Within limit' : 'Over limit'}</small></article>
      <article className="cashflow-card"><span>PROJECTED MONTH-END</span><strong>{money(forecast.projectedMonthEndBalance)}</strong><small>{forecast.projectedMonthEndBalance == null ? 'Needs at least 7 observed days with expenses' : 'Estimate · no future income assumed'}</small></article>
      <article className="cashflow-card"><span>ESTIMATED RUNWAY</span><strong>{forecast.runwayDays == null ? '—' : `${forecast.runwayDays} days`}</strong><small>{forecast.estimatedRunoutDate ? `At current pace · around ${dateLabel(forecast.estimatedRunoutDate)}` : 'Not enough expense history yet'}</small></article>
      <article className="cashflow-card"><span>AVERAGE DAILY SPENDING</span><strong>{money(overview.averageDailySpending)}</strong><small>Based on observed days in the last 30</small></article>
    </section>

    <section className={`cashflow-health ${health.status}`}>
      <div className="cashflow-health-heading"><span className="health-dot" /><div><strong>{healthLabel}</strong><p>{health.message}</p></div></div>
      <div className="cashflow-budget"><div><span>Monthly budget used</span><strong>{overview.budgetUtilization == null ? 'No flexible budget configured' : `${overview.budgetUtilization}%`}</strong></div>{overview.budgetUtilization != null && <div className="cashflow-meter"><span style={{ width: `${Math.min(100, overview.budgetUtilization)}%` }} /></div>}</div>
    </section>

    <section className="cashflow-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> 30-DAY OUTLOOK</div><h2>Balance projection</h2></div><span>Past actual · future estimated</span></div>
      {forecast.sufficientHistory ? <ForecastChart actual={chart.actual} projected={chart.projected} /> : <div className="cashflow-chart-empty">Record at least 7 days of expenses to build a useful trend. No values are estimated until there is enough history.</div>}
    </section>

    <section className="cashflow-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> DAILY SPENDING PATTERN</div><h2>Income and expenses by day</h2></div><span>Actual transactions · last 30 days</span></div>
      <DailySpendingChart series={chart.dailyCashFlow || []} averageDailySpending={forecast.sufficientHistory ? overview.averageDailySpending : null} />
    </section>

    <section className="cashflow-panel cashflow-breakdown">
      <div className="history-heading"><div><div className="eyebrow"><span /> THIS MONTH</div><h2>Cash-flow breakdown</h2></div></div>
      <div className="cashflow-breakdown-grid">
        <article><span>Recorded income</span><strong>{money(overview.monthlyIncome)}</strong></article>
        <article><span>Recorded expenses</span><strong>{money(overview.monthlyExpenses)}</strong></article>
        <article><span>Monthly net cash flow</span><strong>{money(overview.monthlyNetCashFlow)}</strong><small>Monthly income less monthly expenses; separate from account balance</small></article>
        <article><span>Essential bills reserved</span><strong>{money(overview.reservedExpenses)}</strong><small>Profile fixed bills less recorded housing, education, and health expenses</small></article>
        <article><span>Balance after reserves</span><strong>{money(overview.remainingBalanceAfterReservations)}</strong></article>
        <article><span>Predicted expenses remaining</span><strong>{money(forecast.projectedRemainingExpenses)}</strong></article>
        <article><span>Confirmed upcoming income</span><strong>{money(forecast.confirmedUpcomingIncome)}</strong><small>No scheduled-income records are available in this app</small></article>
      </div>
    </section>
  </main>
}

export default CashFlow
