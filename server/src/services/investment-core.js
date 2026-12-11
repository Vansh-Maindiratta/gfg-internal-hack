import { projectInvestmentScenario } from './investment-projection-engine.js'

const finiteAmount = (value, label, { min = 0, max = 10000000 } = {}) => {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    throw Object.assign(new Error(`${label} must be between ${min} and ${max}.`), { status: 400 })
  }
  return amount
}

export const investmentCategories = [
  { id: 'mutual', name: 'Diversified Mutual Funds', risk: 'Medium to high', riskScore: 2, minMonths: 60, horizon: '5+ years', liquidity: 'Market-linked; the value can be below your contributions when you need to redeem.', scenarios: { conservative: -10, moderate: 8, optimistic: 12 } },
  { id: 'index', name: 'Index Mutual Funds', risk: 'High', riskScore: 3, minMonths: 60, horizon: '5+ years', liquidity: 'Redeemable, but the market value may be down when you need the money.', scenarios: { conservative: -15, moderate: 8, optimistic: 12 } },
  { id: 'liquid', name: 'Liquid Mutual Funds', risk: 'Lower volatility', riskScore: 1, minMonths: 1, horizon: '1–12 months', liquidity: 'Usually easier to redeem than market-linked equity; value can still fluctuate and is not guaranteed.', scenarios: { conservative: 2, moderate: 4, optimistic: 5 } },
  { id: 'gold', name: 'Digital Gold', risk: 'Medium to high', riskScore: 2, minMonths: 36, horizon: '3+ years', liquidity: 'Sale depends on platform terms; price, spread, platform and custody risks apply.', scenarios: { conservative: -10, moderate: 5, optimistic: 10 } },
  { id: 'rd', name: 'Recurring Deposits', risk: 'Lower', riskScore: 1, minMonths: 6, horizon: '6+ months', liquidity: 'Early withdrawal may have penalties or changed interest; check the provider’s terms.', scenarios: { conservative: 6, moderate: 6.5, optimistic: 7 } }
]

export function recommendInvestment(_finance, options = {}) {
  const riskPreference = options.riskPreference || 'low'
  if (!['low', 'moderate', 'high'].includes(riskPreference)) throw Object.assign(new Error('Choose low, moderate, or high risk preference.'), { status: 400 })
  const horizonMonths = finiteAmount(options.horizonMonths ?? 12, 'Investment duration', { min: 1, max: 600 })
  if (!Number.isInteger(horizonMonths)) throw Object.assign(new Error('Investment duration must be a whole number of months.'), { status: 400 })
  const scoreLimit = { low: 1, moderate: 2, high: 3 }[riskPreference]
  const suitableCategories = investmentCategories.filter(category => category.riskScore <= scoreLimit && horizonMonths >= category.minMonths)
  return {
    riskPreference,
    horizonMonths,
    status: suitableCategories.length ? 'options_available' : 'no_matching_options',
    suitableCategories,
    reason: suitableCategories.length
      ? 'These categories match the selected learning risk band and example horizon. This list does not assess affordability; review Financial Guardrails separately.'
      : 'No listed category matches both choices. Adjust the risk band or duration to explore more scenarios.',
    warnings: [
      'This is an educational scenario comparison, not investment advice or affordability approval.',
      'Scenario returns are hypothetical assumptions and are not guaranteed.'
    ]
  }
}

export function simulateInvestment(input = {}) {
  const category = investmentCategories.find(item => item.id === input.categoryId)
  if (!category) throw Object.assign(new Error('Choose one of the listed investment categories.'), { status: 400 })
  const durationMonths = finiteAmount(input.durationMonths, 'Investment duration', { min: 1, max: 600 })
  if (!Number.isInteger(durationMonths)) throw Object.assign(new Error('Investment duration must be a whole number of months.'), { status: 400 })
  const suppliedRates = input.scenarioRates
  const scenarioRates = suppliedRates && typeof suppliedRates === 'object'
    ? { conservative: Number(suppliedRates.conservative), moderate: Number(suppliedRates.moderate), optimistic: Number(suppliedRates.optimistic) }
    : { conservative: Number(input.annualRate), moderate: Number(input.annualRate), optimistic: Number(input.annualRate) }
  const scenarios = Object.entries(scenarioRates).map(([id, rate]) => {
    const projection = projectInvestmentScenario({
      initialInvestment: input.initialInvestment ?? 0,
      monthlyContribution: input.monthlyContribution,
      durationMonths,
      annualRate: rate
    })
    return { id, label: id[0].toUpperCase() + id.slice(1), ...projection }
  })
  const moderate = scenarios.find(item => item.id === 'moderate')
  return {
    category: category.name,
    initialInvestment: Number(Number(input.initialInvestment || 0).toFixed(2)),
    monthlyContribution: Number(Number(input.monthlyContribution || 0).toFixed(2)),
    durationMonths,
    assumedAnnualRate: scenarioRates.moderate,
    compounding: 'Monthly compounding; initial money is invested at month zero and recurring contributions are added at month end.',
    totalInvested: moderate.totalInvested,
    estimatedFinalValue: moderate.estimatedFinalValue,
    estimatedGainOrLoss: moderate.estimatedGainOrLoss,
    projection: moderate.projection,
    scenarios
  }
}
