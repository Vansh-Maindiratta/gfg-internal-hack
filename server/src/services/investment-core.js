const roundMoney = value => Number(Number(value).toFixed(2))
const finiteAmount = (value, label, { min = 0, max = 10000000 } = {}) => {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    throw Object.assign(new Error(`${label} must be between ${min} and ${max}.`), { status: 400 })
  }
  return amount
}

export const investmentCategories = [
  { id: 'index', name: 'Index Mutual Funds', risk: 'High', riskScore: 3, minMonths: 60, horizon: '5+ years', liquidity: 'Redeemable, but the market value may be down when you need the money.', scenarios: { low: -15, moderate: 8, high: 12 } },
  { id: 'liquid', name: 'Liquid Mutual Funds', risk: 'Lower volatility', riskScore: 1, minMonths: 1, horizon: '1–12 months', liquidity: 'Usually easier to redeem than market-linked equity; value can still fluctuate and is not guaranteed.', scenarios: { low: 2, moderate: 4, high: 5 } },
  { id: 'gold', name: 'Digital Gold', risk: 'Medium to high', riskScore: 2, minMonths: 36, horizon: '3+ years', liquidity: 'Sale depends on platform terms; price, spread, platform and custody risks apply.', scenarios: { low: -10, moderate: 5, high: 10 } },
  { id: 'rd', name: 'Recurring Deposits', risk: 'Lower', riskScore: 1, minMonths: 6, horizon: '6+ months', liquidity: 'Early withdrawal may have penalties or changed interest; check the provider’s terms.', scenarios: { low: 6, moderate: 6.5, high: 7 } }
]

const allocationWeights = {
  low: { liquid: 0.5, rd: 0.5 },
  moderate: { liquid: 0.25, rd: 0.4, gold: 0.1, index: 0.25 },
  high: { liquid: 0.2, rd: 0.1, gold: 0.2, index: 0.5 }
}

export function recommendInvestment(finance, options = {}) {
  const riskPreference = options.riskPreference || 'low'
  if (!['low', 'moderate', 'high'].includes(riskPreference)) throw Object.assign(new Error('Choose low, moderate, or high risk preference.'), { status: 400 })
  const horizonMonths = finiteAmount(options.horizonMonths ?? 12, 'Investment duration', { min: 1, max: 600 })
  if (!Number.isInteger(horizonMonths)) throw Object.assign(new Error('Investment duration must be a whole number of months.'), { status: 400 })
  const emergencyMonths = finiteAmount(options.emergencyMonths ?? 1, 'Emergency-fund target', { min: 1, max: 6 })
  if (!Number.isInteger(emergencyMonths)) throw Object.assign(new Error('Emergency-fund target must be 1 to 6 whole months.'), { status: 400 })

  const prediction = finance.prediction
  const baselineMonthlySavings = Math.max(0, Number(finance.baselineMonthlySavings ?? finance.summary?.monthlyBudgetRemaining ?? 0))
  const availableBalance = Number(finance.summary?.currentBalance || 0)
  const savingsBalance = Math.max(0, Number(finance.summary?.savingsBalance || 0))
  const fixedBills = Math.max(0, Number(finance.profile?.fixedBills || 0))
  const categorySpending = finance.summary?.categorySpending || []
  const essentialNames = new Set(['Housing', 'Food', 'Transport', 'Education', 'Health', 'Bills'])
  const paidEssential = categorySpending.filter(item => essentialNames.has(item.category)).reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const unpaidEssential = (finance.unpaidExpenses || []).filter(item => essentialNames.has(item.category)).reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const unpaidOther = (finance.unpaidExpenses || []).filter(item => !essentialNames.has(item.category)).reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const remainingBillReserve = Math.max(0, fixedBills - paidEssential - unpaidEssential)
  const obligations = remainingBillReserve + unpaidEssential + unpaidOther
  const essentialMonthlyExpenses = Math.max(fixedBills, paidEssential + unpaidEssential)
  const emergencyTarget = essentialMonthlyExpenses * emergencyMonths
  const availableAfterObligations = Math.max(0, availableBalance - obligations)
  const emergencyGap = Math.max(0, emergencyTarget - savingsBalance)

  const base = {
    riskPreference,
    horizonMonths,
    emergencyMonths,
    availableBalance: roundMoney(availableBalance),
    emergencySavings: roundMoney(savingsBalance),
    emergencyTarget: roundMoney(emergencyTarget),
    reservedObligations: roundMoney(obligations),
    availableAfterObligations: roundMoney(availableAfterObligations),
    predictedMonthlySavings: prediction?.predictedMonthlySavings ?? null,
    baselineMonthlySavings: roundMoney(baselineMonthlySavings),
    investmentCategories
  }

  let status = 'eligible'
  let reason = ''
  let suggestedMonthlyInvestment = 0
  let suitableCategories = []
  let allocations = []

  if (finance.predictionError || !prediction) {
    status = 'prediction-unavailable'
    reason = 'The savings estimate is unavailable. Start the local ML service before using the investment eligibility check.'
  } else if (availableBalance <= obligations) {
    status = 'insufficient-surplus'
    reason = 'Your available balance does not cover the remaining bill reserve and recorded unpaid expenses. Keep cash available for those obligations.'
  } else if (emergencyGap > 0) {
    status = 'build-emergency-savings'
    reason = `Your savings balance is ${roundMoney(emergencyGap)} below the configured ${emergencyMonths}-month emergency-fund target. Build that buffer before exploring investments.`
  } else if (Number(prediction.predictedMonthlySavings) <= 0 || baselineMonthlySavings <= 0) {
    status = 'insufficient-surplus'
    reason = Number(prediction.predictedMonthlySavings) <= 0
      ? 'The model estimates no positive monthly savings. Keep essential or short-term money in cash and review your budget.'
      : 'Your profile budget has no positive headroom after fixed bills and paid expenses. Keep essential or short-term money in cash.'
  } else {
    const scoreLimit = { low: 1, moderate: 2, high: 3 }[riskPreference]
    suitableCategories = investmentCategories.filter(category => category.riskScore <= scoreLimit && horizonMonths >= category.minMonths)
    if (!suitableCategories.length) {
      status = 'avoid-short-term-risk'
      reason = 'No category in this comparison matches both your selected risk level and investment duration. Keep short-term money liquid.'
    } else {
      suggestedMonthlyInvestment = roundMoney(Math.min(Number(prediction.predictedMonthlySavings), baselineMonthlySavings, availableAfterObligations))
      if (suggestedMonthlyInvestment <= 0) {
        status = 'insufficient-surplus'
        reason = 'There is no positive cash surplus after essential obligations, even though the model estimates savings.'
      } else {
        const weights = allocationWeights[riskPreference]
        const selectedWeight = suitableCategories.reduce((sum, category) => sum + (weights[category.id] || 0), 0)
        allocations = suitableCategories.map(category => {
          const share = selectedWeight ? (weights[category.id] || 0) / selectedWeight : 0
          return { categoryId: category.id, category: category.name, share: Number((share * 100).toFixed(1)), monthlyAmount: roundMoney(suggestedMonthlyInvestment * share) }
        })
        const remainder = roundMoney(suggestedMonthlyInvestment - allocations.reduce((sum, item) => sum + item.monthlyAmount, 0))
        if (remainder && allocations.length) allocations[0].monthlyAmount = roundMoney(allocations[0].monthlyAmount + remainder)
        reason = 'Your savings balance meets the configured emergency target and current cash covers recorded obligations. The illustrative amount is capped by the model estimate, profile budget headroom, and cash after obligations.'
      }
    }
  }

  return {
    ...base,
    status,
    eligible: status === 'eligible',
    reason,
    essentialMonthlyExpenses: roundMoney(essentialMonthlyExpenses),
    emergencyGap: roundMoney(emergencyGap),
    suggestedMonthlyInvestment,
    suitableCategories,
    allocations,
    warnings: [
      'This is an educational comparison, not personalized or regulated investment advice.',
      'Market-linked investments can lose value. Scenario returns are hypothetical and are not guaranteed.'
    ]
  }
}

export function simulateInvestment(input = {}) {
  const category = investmentCategories.find(item => item.id === input.categoryId)
  if (!category) throw Object.assign(new Error('Choose one of the listed investment categories.'), { status: 400 })
  const monthlyContribution = finiteAmount(input.monthlyContribution, 'Monthly investment', { max: 10000000 })
  const durationMonths = finiteAmount(input.durationMonths, 'Investment duration', { min: 1, max: 600 })
  const annualRate = finiteAmount(input.annualRate, 'Assumed annual return', { min: -90, max: 100 })
  if (!Number.isInteger(durationMonths)) throw Object.assign(new Error('Investment duration must be a whole number of months.'), { status: 400 })
  const monthlyRate = annualRate / 100 / 12
  let balance = 0
  const projection = [{ month: 0, invested: 0, estimatedValue: 0 }]
  for (let month = 1; month <= durationMonths; month += 1) {
    // Contributions are added at month-end after that month's compounding.
    balance = balance * (1 + monthlyRate) + monthlyContribution
    projection.push({ month, invested: roundMoney(monthlyContribution * month), estimatedValue: roundMoney(balance) })
  }
  const totalInvested = roundMoney(monthlyContribution * durationMonths)
  const estimatedFinalValue = roundMoney(balance)
  return {
    category: category.name,
    monthlyContribution: roundMoney(monthlyContribution),
    durationMonths,
    assumedAnnualRate: annualRate,
    compounding: 'Monthly; contributions added at the end of each month.',
    totalInvested,
    estimatedFinalValue,
    estimatedGainOrLoss: roundMoney(estimatedFinalValue - totalInvested),
    projection
  }
}

