import { useEffect, useState } from 'react'
import { investmentApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money } from './financialFormat.js'

const scenarioNames = ['conservative', 'moderate', 'optimistic']
const blankRates = { conservative: '2', moderate: '4', optimistic: '5' }

function ProjectionChart({ scenarios, totalInvested }) {
  const first = scenarios?.[0]?.projection
  if (!first?.length) return <div className="cashflow-chart-empty">Enter an amount to compare how different return assumptions change the projection.</div>
  const series = scenarios.map(item => ({ id: item.id, label: item.label, projection: item.projection }))
  const principal = first.map(item => ({ month: item.month, value: item.invested }))
  const maxValue = Math.max(1, ...series.flatMap(item => item.projection.map(point => point.estimatedValue)), ...principal.map(point => point.value))
  const x = index => 60 + index / Math.max(1, first.length - 1) * 900
  const y = value => 267 - value / (maxValue * 1.12) * 225
  const path = points => points.map((point, index) => `${index ? 'L' : 'M'} ${x(index).toFixed(1)} ${y(point).toFixed(1)}`).join(' ')
  const axes = [0, Math.floor((first.length - 1) / 2), first.length - 1]
  return <div className="cashflow-chart-wrap">
    <div className="cashflow-chart-legend">
      {series.map(item => <span key={item.id}><i className={`investment-${item.id}-key`} /> {item.label} value</span>)}
      <span><i className="chart-invested-key" /> Total contributed · {money(totalInvested)}</span>
    </div>
    <svg className="cashflow-chart" viewBox="0 0 1000 330" role="img" aria-label="Comparison of estimated investment value and contributed principal over time">
      {[0, 1, 2, 3].map(step => {
        const value = maxValue * (1 - step / 3)
        const yy = 40 + step * 75
        return <g key={step}><line x1="60" x2="960" y1={yy} y2={yy} className="chart-gridline" /><text x="52" y={yy - 5} textAnchor="end" className="chart-axis-label">{money(value)}</text></g>
      })}
      <path d={path(principal.map(item => item.value))} className="chart-invested-line" />
      {series.map(item => <path key={item.id} d={path(item.projection.map(point => point.estimatedValue))} className={`investment-${item.id}-line`} />)}
      {axes.map(index => <text key={index} x={x(index)} y="315" textAnchor={index === 0 ? 'start' : index === first.length - 1 ? 'end' : 'middle'} className="chart-axis-label">{first[index].month === 0 ? 'Start' : `Month ${first[index].month}`}</text>)}
    </svg>
  </div>
}

function SmartInvest({ token, onGuardrails, onSessionExpired }) {
  const [categories, setCategories] = useState([])
  const [categoryId, setCategoryId] = useState('liquid')
  const [initialInvestment, setInitialInvestment] = useState('')
  const [monthlyContribution, setMonthlyContribution] = useState('')
  const [durationMonths, setDurationMonths] = useState('12')
  const [scenarioRates, setScenarioRates] = useState(blankRates)
  const [simulation, setSimulation] = useState(null)
  const [loading, setLoading] = useState(true)
  const [simulating, setSimulating] = useState(false)
  const [error, setError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const selectedCategory = categories.find(category => category.id === categoryId)

  useEffect(() => {
    let cancelled = false
    investmentApi.scenarios(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load investment scenarios.')
      if (cancelled) return
      const items = result.investmentCategories || []
      setCategories(items)
      const initialCategory = items.find(item => item.id === 'liquid') || items[0]
      if (initialCategory) {
        setCategoryId(initialCategory.id)
        setScenarioRates(Object.fromEntries(scenarioNames.map(name => [name, String(initialCategory.scenarios[name])])) )
      }
    }).catch(reason => {
      if (!cancelled) setError(reason.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : reason.message)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])

  useEffect(() => {
    if (!categories.length) return
    const initial = Number(initialInvestment || 0)
    const monthly = Number(monthlyContribution || 0)
    const duration = Number(durationMonths)
    const rates = Object.fromEntries(scenarioNames.map(name => [name, Number(scenarioRates[name])]))
    if ([initial, monthly, duration, ...Object.values(rates)].some(value => !Number.isFinite(value)) || initial < 0 || monthly < 0 || initial > 10000000 || monthly > 10000000 || !Number.isInteger(duration) || duration < 1 || duration > 600 || Object.values(rates).some(rate => rate < -90 || rate > 100)) {
      setSimulation(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setSimulating(true)
      setSimulationError('')
      investmentApi.simulate(token, { categoryId, initialInvestment: initial, monthlyContribution: monthly, durationMonths: duration, scenarioRates: rates }).then(async response => {
        const result = await response.json()
        if (response.status === 401) return onSessionExpired(result.message)
        if (!response.ok) throw new Error(result.message || 'Could not calculate the projection.')
        if (!cancelled) setSimulation(result.simulation)
      }).catch(reason => { if (!cancelled) setSimulationError(reason.message === 'Failed to fetch' ? 'Could not reach the server.' : reason.message) })
        .finally(() => { if (!cancelled) setSimulating(false) })
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [token, categories, categoryId, initialInvestment, monthlyContribution, durationMonths, scenarioRates])

  function selectCategory(nextId) {
    const category = categories.find(item => item.id === nextId)
    setCategoryId(nextId)
    if (category) setScenarioRates(Object.fromEntries(scenarioNames.map(name => [name, String(category.scenarios[name])])) )
  }

  if (loading) return <main className="dashboard smart-invest-page"><p className="empty-history">Loading investment scenarios…</p></main>
  if (error) return <main className="dashboard smart-invest-page"><div className="cashflow-error"><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Try again</button></div></main>

  const scenarios = simulation?.scenarios || []
  const totalInvested = scenarios[0]?.totalInvested ?? 0
  return <main className="dashboard smart-invest-page">
    <section className="dashboard-welcome cashflow-welcome smart-invest-welcome">
      <div><div className="eyebrow"><span /> SMART INVEST · GROWTH SIMULATOR</div><h1>Explore how your money could grow.</h1><p>Compare hypothetical investment paths using assumptions you can change. No investments are started and no money is moved here.</p></div>
      {onGuardrails && <button type="button" className="guardrail-ghost-btn" onClick={onGuardrails}>Check affordability in Guardrails ↗</button>}
    </section>

    <section className="cashflow-panel smart-category-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> CHOOSE A LEARNING SCENARIO</div><h2>What would you like to explore?</h2></div><span>Hypothetical only</span></div>
      <div className="smart-category-grid">
        {categories.map(category => <button type="button" key={category.id} className={`smart-category-card ${categoryId === category.id ? 'selected' : ''}`} onClick={() => selectCategory(category.id)} aria-pressed={categoryId === category.id}>
          <span className="smart-category-risk">{category.risk} risk</span><strong>{category.name}</strong><small>Example horizon · {category.horizon}</small><p>{category.liquidity}</p>
        </button>)}
      </div>
    </section>

    <section className="cashflow-panel smart-simulator-panel">
      <div className="history-heading"><div><div className="eyebrow"><span /> INVESTMENT PROJECTION LAB</div><h2>Adjust your assumptions</h2></div><span>{simulating ? 'Updating comparison…' : 'Monthly compounding'}</span></div>
      <div className="smart-simulator-fields">
        <label className="field"><span>Investment category</span><select value={categoryId} onChange={event => selectCategory(event.target.value)}>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="field"><span>Initial investment (₹) <MetricInfo title="Initial investment">A hypothetical amount invested at the start of the projection. Sprout does not move this money.</MetricInfo></span><input type="number" min="0" max="10000000" step="0.01" value={initialInvestment} placeholder="e.g. 2,000" onChange={event => setInitialInvestment(event.target.value)} /></label>
        <label className="field"><span>Monthly contribution (₹)</span><input type="number" min="0" max="10000000" step="0.01" value={monthlyContribution} placeholder="e.g. 500" onChange={event => setMonthlyContribution(event.target.value)} /></label>
        <label className="field"><span>Duration</span><select value={durationMonths} onChange={event => setDurationMonths(event.target.value)}><option value="3">3 months</option><option value="6">6 months</option><option value="12">12 months</option><option value="24">2 years</option><option value="36">3 years</option><option value="60">5 years</option><option value="120">10 years</option><option value="240">20 years</option><option value="360">30 years</option></select></label>
      </div>
      <div className="smart-rate-assumptions"><div><strong>Annual return assumptions</strong><small>Editable scenario inputs, not forecasts or historical returns.</small></div>{scenarioNames.map(name => <label className="field" key={name}><span>{name[0].toUpperCase() + name.slice(1)} (%)</span><input type="number" min="-90" max="100" step="0.1" value={scenarioRates[name]} onChange={event => setScenarioRates(current => ({ ...current, [name]: event.target.value }))} aria-label={`${name} annual return assumption`} /></label>)}</div>
      {selectedCategory && <p className="smart-scenario-note">{selectedCategory.name}: {selectedCategory.liquidity} The rate presets are editable examples and do not represent a prediction.</p>}
      {simulationError && <p className="status" role="status">{simulationError}</p>}
      <div className="smart-simulation-summary scenario-comparison-cards">
        {scenarios.map(item => <article key={item.id}><span className="metric-title">{item.label.toUpperCase()} VALUE <MetricInfo title={`${item.label} projected value`}>Illustrative future value under the selected annual return assumption and compounding schedule. It is not guaranteed or an expected actual account balance.</MetricInfo></span><strong>{money(item.estimatedFinalValue)}</strong><small>{item.annualRate}% assumption · {money(item.estimatedGainOrLoss)} potential gain or loss</small></article>)}
        <article><span className="metric-title">TOTAL CONTRIBUTED <MetricInfo title="Total contributed">Initial investment plus monthly contributions across the selected duration. This is principal only and excludes any projected gain or loss.</MetricInfo></span><strong>{money(totalInvested)}</strong><small>Initial amount plus planned contributions</small></article>
      </div>
      <ProjectionChart scenarios={scenarios} totalInvested={totalInvested} />
      <p className="smart-disclaimer">These calculations use monthly compounding, with the initial amount invested at month zero and monthly contributions added at each month end. Actual returns may be lower or negative; fees, taxes, inflation and product terms are not included. This simulator does not provide investment advice or execute transactions.</p>
    </section>
  </main>
}

export default SmartInvest
