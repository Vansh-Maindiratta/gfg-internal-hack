import { investmentCategories } from './investment-core.js'

const ESSENTIAL_CATEGORIES = new Set(['Housing', 'Food', 'Transport', 'Education', 'Health', 'Bills'])
const FIXED_BILL_CATEGORIES = new Set(['Housing', 'Education', 'Health'])

const roundMoney = value => Number((Number(value) || 0).toFixed(2))
const formatMoney = value => `${Number(value) < 0 ? '−' : ''}₹${Math.abs(Number(value) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const riskRank = { Low: 1, Medium: 2, High: 3 }
const maxRiskLevel = levels => levels.reduce((highest, level) => (riskRank[level] > riskRank[highest] ? level : highest), 'Low')

const categoryDefaults = {
  index: { volatileShare: 100, label: 'High volatility (Equity Index)' },
  gold: { volatileShare: 75, label: 'Medium-high volatility (Commodity)' },
  liquid: { volatileShare: 10, label: 'Lower volatility (Debt/Liquid)' },
  rd: { volatileShare: 0, label: 'Fixed-term / Low volatility' }
}

function finiteNumber(value, label, { min = 0, max = 10000000, integer = false } = {}) {
  const num = Number(value)
  if (!Number.isFinite(num) || num < min || num > max || (integer && !Number.isInteger(num))) {
    throw Object.assign(new Error(`${label} must be ${integer ? 'a whole number ' : ''}between ${min} and ${max}.`), { status: 400 })
  }
  return num
}

export function buildGuardrailSnapshot({
  now = new Date(),
  summary = {},
  profile = {},
  unpaidExpenses = [],
  monthSavingsDeposits = 0,
  microSavingsRule = null,
  cashFlow = null
} = {}) {
  const currentBalance = roundMoney(summary.currentBalance || 0)
  const savingsBalance = roundMoney(Math.max(0, summary.savingsBalance || 0))
  const monthlyBudgetIncome = roundMoney(Math.max(0, Number(profile?.allowance || 0) + Number(profile?.stipend || 0)))
  const fixedBills = roundMoney(Math.max(0, Number(profile?.fixedBills || 0)))
  const savingsGoal = roundMoney(Math.max(0, Number(profile?.savingsGoal || 0)))
  const monthlyIncome = roundMoney(Math.max(0, summary.monthlyIncome || 0))
  const monthlyExpenses = roundMoney(Math.max(0, summary.monthlyExpenses || 0))
  const monthlyBudgetRemaining = roundMoney(
    summary.monthlyBudgetRemaining != null
      ? summary.monthlyBudgetRemaining
      : monthlyBudgetIncome - fixedBills - monthlyExpenses
  )

  const categorySpending = summary.categorySpending || []
  const paidFixedLike = categorySpending
    .filter(item => FIXED_BILL_CATEGORIES.has(item.category))
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
  const unpaidFixedLike = unpaidExpenses
    .filter(item => FIXED_BILL_CATEGORIES.has(item.category))
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
  const paidEssential = categorySpending
    .filter(item => ESSENTIAL_CATEGORIES.has(item.category))
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
  const unpaidEssential = unpaidExpenses
    .filter(item => ESSENTIAL_CATEGORIES.has(item.category))
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)

  const unpaidExpensesTotal = roundMoney(
    unpaidExpenses.reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
  )
  const remainingFixedBills = roundMoney(Math.max(0, fixedBills - paidFixedLike - unpaidFixedLike))
  const upcomingExpenses = roundMoney(remainingFixedBills + unpaidExpensesTotal)

  const savedThisMonth = roundMoney(Math.max(0, monthSavingsDeposits))
  const remainingSavingsGoal = roundMoney(Math.max(0, savingsGoal - savedThisMonth))

  const cashSafetyFloor = roundMoney(Math.max(0, Number(microSavingsRule?.cashSafetyFloor ?? 500)))
  const autoRulesActive = Boolean(microSavingsRule?.roundUpsEnabled || microSavingsRule?.streakRewardsEnabled)
  const monthlyAutoCap = roundMoney(Math.max(0, Number(microSavingsRule?.monthlyCap ?? 0)))
  const monthlyAutoSaved = roundMoney(Math.max(0, Number(microSavingsRule?.monthlyAutoSavedMinor ?? 0) / 100))
  const remainingAutoCap = autoRulesActive ? roundMoney(Math.max(0, monthlyAutoCap - monthlyAutoSaved)) : 0

  const sufficientHistory = Boolean(cashFlow?.forecast?.sufficientHistory)
  const averageDailySpending = cashFlow?.overview?.averageDailySpending != null
    ? roundMoney(cashFlow.overview.averageDailySpending)
    : null
  const daysRemaining = Number(cashFlow?.period?.daysRemaining ?? 15)
  const daysAfterToday = Number(cashFlow?.period?.daysAfterToday ?? Math.max(0, daysRemaining - 1))
  const projectedRemainingSpend = sufficientHistory
    ? roundMoney(Math.max(0, Number(cashFlow?.forecast?.projectedRemainingExpenses || 0)))
    : 0
  const budgetUtilization = cashFlow?.overview?.budgetUtilization != null
    ? Number(cashFlow.overview.budgetUtilization)
    : (monthlyBudgetIncome > fixedBills + savingsGoal
      ? roundMoney((monthlyExpenses / (monthlyBudgetIncome - fixedBills - savingsGoal)) * 100)
      : null)

  const essentialMonthlyExpenses = roundMoney(Math.max(fixedBills, paidEssential + unpaidEssential))
  const minEmergencyReserve = roundMoney(Math.max(cashSafetyFloor, essentialMonthlyExpenses))
  const idealEmergencyReserve = roundMoney(minEmergencyReserve * 3)
  const emergencyReserveGap = roundMoney(Math.max(0, minEmergencyReserve - savingsBalance))

  const cashAfterUpcoming = roundMoney(currentBalance - upcomingExpenses)
  const cashAfterCommitments = roundMoney(currentBalance - upcomingExpenses - remainingSavingsGoal - cashSafetyFloor)
  const projectedMonthEndCash = roundMoney(currentBalance - upcomingExpenses - projectedRemainingSpend)
  const projectedMonthEndAfterSavings = roundMoney(projectedMonthEndCash - remainingSavingsGoal)
  const immediateShortfall = roundMoney(Math.max(0, upcomingExpenses - currentBalance))
  const liquidityShortfall = roundMoney(
    Math.max(0, upcomingExpenses + projectedRemainingSpend + remainingSavingsGoal + cashSafetyFloor - currentBalance)
  )
  const runwayDays = averageDailySpending && averageDailySpending > 0
    ? roundMoney(Math.max(0, cashAfterUpcoming) / averageDailySpending)
    : null

  // Cash-crunch detection
  let cashCrunchRisk = 'Low'
  let cashCrunchReason = 'Available cash covers upcoming bills, unpaid expenses, and your safety floor.'
  if (
    currentBalance <= 0 ||
    immediateShortfall > 0 ||
    projectedMonthEndCash < 0 ||
    (runwayDays !== null && runwayDays < daysAfterToday) ||
    (monthlyBudgetIncome > 0 && monthlyBudgetRemaining < 0 && cashAfterUpcoming < cashSafetyFloor)
  ) {
    cashCrunchRisk = 'High'
    if (immediateShortfall > 0) {
      cashCrunchReason = `Available cash (${formatMoney(currentBalance)}) is ${formatMoney(immediateShortfall)} short of upcoming bills and unpaid expenses (${formatMoney(upcomingExpenses)}).`
    } else if (projectedMonthEndCash < 0) {
      cashCrunchReason = `At your current spending pace, funds are projected to fall ${formatMoney(Math.abs(projectedMonthEndCash))} short before month-end.`
    } else if (runwayDays !== null && runwayDays < daysAfterToday) {
      cashCrunchReason = `Liquidity runway (${runwayDays} days) is shorter than the ${daysAfterToday} remaining days in the month.`
    } else {
      cashCrunchReason = 'Available balance is depleted or over-budget with no safety cushion left.'
    }
  } else if (
    cashAfterUpcoming < cashSafetyFloor + remainingSavingsGoal ||
    projectedMonthEndAfterSavings < cashSafetyFloor ||
    (budgetUtilization !== null && budgetUtilization >= 80) ||
    (monthlyBudgetIncome > 0 && monthlyBudgetRemaining < savingsGoal)
  ) {
    cashCrunchRisk = 'Medium'
    if (cashAfterUpcoming < cashSafetyFloor + remainingSavingsGoal) {
      cashCrunchReason = `After upcoming expenses (${formatMoney(upcomingExpenses)}), remaining cash (${formatMoney(cashAfterUpcoming)}) tightly squeezes your ${formatMoney(remainingSavingsGoal)} savings commitment and ${formatMoney(cashSafetyFloor)} safety floor.`
    } else if (budgetUtilization !== null && budgetUtilization >= 80) {
      cashCrunchReason = `Monthly discretionary budget utilization is at ${budgetUtilization}%, leaving a thin cushion for surprises.`
    } else {
      cashCrunchReason = 'Remaining monthly budget is tighter than your savings commitment.'
    }
  }

  // Emergency buffer risk
  let emergencyRisk = 'Low'
  if (emergencyReserveGap > 0) {
    emergencyRisk = emergencyReserveGap >= minEmergencyReserve * 0.5 || savingsBalance < cashSafetyFloor ? 'High' : 'Medium'
  }

  // Smart recommendations (works independently of ML service)
  const discretionarySurplus = roundMoney(Math.max(0, monthlyBudgetIncome - fixedBills - monthlyExpenses - savingsGoal))
  const budgetHeadroomBeforeSavings = roundMoney(Math.max(0, monthlyBudgetRemaining))
  const investableLiquidityBuffer = roundMoney(Math.max(0, cashAfterUpcoming - cashSafetyFloor - emergencyReserveGap))
  const maxSafeOneTimeInvestment = investableLiquidityBuffer
  const maxSafeMonthlyInvestment = emergencyReserveGap > 0 || cashAfterUpcoming <= cashSafetyFloor
    ? 0
    : roundMoney(
      monthlyBudgetIncome > 0
        ? Math.min(investableLiquidityBuffer, budgetHeadroomBeforeSavings)
        : investableLiquidityBuffer
    )
  const recommendedEmergencyTopUp = roundMoney(
    Math.min(
      emergencyReserveGap,
      Math.max(0, cashAfterUpcoming - cashSafetyFloor),
      monthlyBudgetIncome > 0 ? Math.max(budgetHeadroomBeforeSavings, Math.max(0, cashAfterUpcoming - cashSafetyFloor)) : Math.max(0, cashAfterUpcoming - cashSafetyFloor)
    )
  )

  return {
    generatedAt: now.toISOString(),
    balances: {
      currentBalance,
      savingsBalance,
      cashSafetyFloor,
      cashAfterUpcoming,
      cashAfterCommitments
    },
    obligations: {
      fixedBills,
      remainingFixedBills,
      unpaidExpensesTotal,
      upcomingExpenses,
      projectedRemainingSpend,
      sufficientHistory,
      averageDailySpending,
      daysRemaining,
      daysAfterToday
    },
    budget: {
      monthlyBudgetIncome,
      monthlyIncome,
      monthlyExpenses,
      monthlyBudgetRemaining,
      discretionarySurplus,
      budgetUtilization,
      savingsGoal,
      savedThisMonth,
      remainingSavingsGoal,
      autoRulesActive,
      remainingAutoCap
    },
    liquidity: {
      immediateShortfall,
      liquidityShortfall,
      projectedMonthEndCash,
      projectedMonthEndAfterSavings,
      runwayDays,
      essentialMonthlyExpenses,
      minEmergencyReserve,
      idealEmergencyReserve,
      emergencyReserveGap,
      emergencyCoveragePct: minEmergencyReserve > 0 ? roundMoney(Math.min(100, (savingsBalance / minEmergencyReserve) * 100)) : 100
    },
    recommendations: {
      minEmergencyReserve,
      idealEmergencyReserve,
      emergencyReserveGap,
      recommendedEmergencyTopUp,
      maxSafeOneTimeInvestment,
      maxSafeMonthlyInvestment,
      recommendedVolatileCapPct: emergencyReserveGap > 0 ? 0 : cashCrunchRisk === 'Low' ? 40 : 20,
      saferCategory: emergencyReserveGap > 0 || cashCrunchRisk !== 'Low' ? 'liquid' : 'rd'
    },
    status: {
      cashCrunchRisk,
      cashCrunchReason,
      emergencyRisk
    }
  }
}

export function evaluateGuardrailScenario(snapshot, input = {}) {
  const categoryId = input.categoryId ? String(input.categoryId) : 'liquid'
  const isCustomMix = categoryId === 'custom'
  const category = isCustomMix ? null : investmentCategories.find(item => item.id === categoryId)
  if (!isCustomMix && !category) {
    throw Object.assign(new Error('Choose a valid investment category or custom mix.'), { status: 400 })
  }

  const monthlySaving = finiteNumber(input.monthlySaving ?? 0, 'Monthly saving amount', { min: 0, max: 10000000 })
  const monthlyInvestment = finiteNumber(input.monthlyInvestment ?? 0, 'Monthly investment amount', { min: 0, max: 10000000 })
  const oneTimeInvestment = finiteNumber(input.oneTimeInvestment ?? 0, 'One-time investment amount', { min: 0, max: 10000000 })
  const horizonMonths = finiteNumber(input.horizonMonths ?? 12, 'Time horizon', { min: 1, max: 600, integer: true })

  const defaultVolatile = category ? (categoryDefaults[category.id]?.volatileShare ?? 50) : 50
  const volatileSharePercent = input.volatileSharePercent !== undefined && input.volatileSharePercent !== ''
    ? finiteNumber(input.volatileSharePercent, 'Volatile asset exposure', { min: 0, max: 100 })
    : defaultVolatile

  const totalInvestmentOutflow = roundMoney(oneTimeInvestment + monthlyInvestment)
  const firstMonthTotalOutflow = roundMoney(totalInvestmentOutflow + monthlySaving)
  const recurringMonthlyCommitment = roundMoney(monthlyInvestment + monthlySaving)
  const isInvesting = totalInvestmentOutflow > 0

  const { balances, obligations, budget, liquidity, recommendations, status } = snapshot

  const postActionBalance = roundMoney(balances.currentBalance - firstMonthTotalOutflow)
  const postActionCashAfterObligations = roundMoney(postActionBalance - obligations.upcomingExpenses)
  const postActionBufferMargin = roundMoney(postActionCashAfterObligations - balances.cashSafetyFloor)
  const postActionProjectedMonthEnd = roundMoney(liquidity.projectedMonthEndCash - firstMonthTotalOutflow)
  const postActionSavingsBalance = roundMoney(balances.savingsBalance + monthlySaving)
  const postActionEmergencyGap = roundMoney(Math.max(0, recommendations.minEmergencyReserve - postActionSavingsBalance))
  const postActionEmergencyCoveragePct = recommendations.minEmergencyReserve > 0
    ? roundMoney(clamp((postActionSavingsBalance / recommendations.minEmergencyReserve) * 100, 0, 100))
    : 100

  const monthlySavingsEffort = roundMoney(budget.savedThisMonth + monthlySaving)
  const postActionGoalCompletionPct = budget.savingsGoal > 0
    ? roundMoney(clamp((monthlySavingsEffort / budget.savingsGoal) * 100, 0, 100))
    : 100

  const postActionBudgetRemaining = roundMoney(budget.monthlyBudgetRemaining - recurringMonthlyCommitment)
  const postActionRunwayDays = obligations.averageDailySpending && obligations.averageDailySpending > 0
    ? roundMoney(Math.max(0, postActionCashAfterObligations) / obligations.averageDailySpending)
    : null

  const alerts = []

  // 1. Cash crunch / liquidity shortage alerts
  if (postActionBalance < 0 || postActionCashAfterObligations < 0) {
    alerts.push({
      id: 'insufficient-liquid-cash',
      level: 'High',
      category: 'cash_crunch',
      title: 'Insufficient liquid balance for this plan',
      message: `Committing ${formatMoney(firstMonthTotalOutflow)} leaves ${formatMoney(postActionCashAfterObligations)} after ${formatMoney(obligations.upcomingExpenses)} in upcoming fixed bills and unpaid expenses.`,
      recommendation: `Reduce immediate outflow by ${formatMoney(Math.abs(postActionCashAfterObligations) + balances.cashSafetyFloor)} to cover obligations and keep a ${formatMoney(balances.cashSafetyFloor)} safety floor.`
    })
  } else if (firstMonthTotalOutflow > 0 && postActionCashAfterObligations < balances.cashSafetyFloor) {
    alerts.push({
      id: 'safety-floor-breach',
      level: 'High',
      category: 'cash_crunch',
      title: 'Cash safety floor breached',
      message: `Remaining cash after upcoming obligations drops to ${formatMoney(postActionCashAfterObligations)}, below your ${formatMoney(balances.cashSafetyFloor)} safety floor.`,
      recommendation: `Keep at least ${formatMoney(balances.cashSafetyFloor)} untouched above obligations; cap immediate investment at ${formatMoney(recommendations.maxSafeOneTimeInvestment)}.`
    })
  } else if (obligations.sufficientHistory && postActionProjectedMonthEnd < 0) {
    alerts.push({
      id: 'projected-month-end-shortfall',
      level: 'High',
      category: 'cash_crunch',
      title: 'Projected month-end cash crunch',
      message: `At ${formatMoney(obligations.averageDailySpending)}/day average spending, this allocation leads to a ${formatMoney(Math.abs(postActionProjectedMonthEnd))} projected shortfall by month-end.`,
      recommendation: 'Lower monthly investment or trim discretionary spending before locking away cash.'
    })
  } else if (postActionCashAfterObligations < balances.cashSafetyFloor + Math.max(0, budget.remainingSavingsGoal - monthlySaving)) {
    const remainingGoalAfterPlan = roundMoney(Math.max(0, budget.remainingSavingsGoal - monthlySaving))
    alerts.push({
      id: 'tight-liquidity-cushion',
      level: 'Medium',
      category: 'cash_crunch',
      title: 'Tight liquidity cushion after commitments',
      message: `Remaining cash after upcoming obligations (${formatMoney(postActionCashAfterObligations)}) leaves a thin cushion against your ${formatMoney(remainingGoalAfterPlan)} remaining savings goal and ${formatMoney(balances.cashSafetyFloor)} safety floor.`,
      recommendation: `Keep at least ${formatMoney(roundMoney(balances.cashSafetyFloor + remainingGoalAfterPlan))} above upcoming obligations, or reduce immediate outflows.`
    })
  } else if (status.cashCrunchRisk !== 'Low' && firstMonthTotalOutflow === 0) {
    alerts.push({
      id: 'baseline-cash-crunch',
      level: status.cashCrunchRisk,
      category: 'cash_crunch',
      title: status.cashCrunchRisk === 'High' ? 'Cash-crunch alert detected' : 'Tight liquidity cushion',
      message: status.cashCrunchReason,
      recommendation: liquidity.immediateShortfall > 0
        ? `Cover the ${formatMoney(liquidity.immediateShortfall)} obligation gap before allocating to savings or investments.`
        : `Hold ${formatMoney(obligations.upcomingExpenses + balances.cashSafetyFloor)} in cash for upcoming obligations and safety floor.`
    })
  }

  // 2. Budget strain alert
  if (budget.monthlyBudgetIncome > 0 && recurringMonthlyCommitment > Math.max(0, budget.monthlyBudgetRemaining)) {
    const severe = budget.monthlyBudgetRemaining <= 0 || recurringMonthlyCommitment > budget.monthlyBudgetRemaining * 1.25
    alerts.push({
      id: 'monthly-budget-exceeded',
      level: severe ? 'High' : 'Medium',
      category: 'budget_strain',
      title: 'Exceeds monthly budget headroom',
      message: `Recurring saving + investment (${formatMoney(recurringMonthlyCommitment)}/mo) exceeds your remaining monthly budget headroom (${formatMoney(Math.max(0, budget.monthlyBudgetRemaining))}).`,
      recommendation: `Cap recurring saving + investment at ${formatMoney(Math.max(0, budget.monthlyBudgetRemaining))}/month to avoid dipping into reserves.`
    })
  }

  // 3. Emergency buffer alert
  if (isInvesting && postActionEmergencyGap > 0) {
    alerts.push({
      id: 'emergency-reserve-gap',
      level: postActionEmergencyGap > recommendations.minEmergencyReserve * 0.5 ? 'High' : 'Medium',
      category: 'emergency_buffer',
      title: 'Investing before emergency reserve is funded',
      message: `Your emergency savings (${formatMoney(postActionSavingsBalance)}) is ${formatMoney(postActionEmergencyGap)} below the recommended ${formatMoney(recommendations.minEmergencyReserve)} minimum reserve.`,
      recommendation: `Build your emergency reserve first (suggest adding ${formatMoney(Math.min(postActionEmergencyGap, Math.max(0, balances.cashAfterUpcoming - balances.cashSafetyFloor)))} to savings) before taking investment risk.`
    })
  } else if (!isInvesting && postActionEmergencyGap > 0) {
    alerts.push({
      id: 'emergency-buffer-below-target',
      level: postActionEmergencyGap > recommendations.minEmergencyReserve * 0.5 ? 'Medium' : 'Low',
      category: 'emergency_buffer',
      title: 'Emergency reserve below 1-month target',
      message: `Current emergency savings (${formatMoney(postActionSavingsBalance)}) is ${formatMoney(postActionEmergencyGap)} below your ${formatMoney(recommendations.minEmergencyReserve)} 1-month essential reserve.`,
      recommendation: recommendations.recommendedEmergencyTopUp > 0
        ? `Test adding ${formatMoney(recommendations.recommendedEmergencyTopUp)} to Monthly Savings to strengthen your safety net.`
        : 'Focus on stabilizing cash flow before adding to reserves.'
    })
  }

  // 4. Volatile asset over-exposure & horizon mismatch alerts
  if (isInvesting && volatileSharePercent >= 60) {
    const shortHorizonForHighVol = horizonMonths < 60
    const weakBuffer = postActionEmergencyGap > 0 || postActionCashAfterObligations < balances.cashSafetyFloor
    const overMaxCap = (oneTimeInvestment > recommendations.maxSafeOneTimeInvestment) || (monthlyInvestment > recommendations.maxSafeMonthlyInvestment && recommendations.maxSafeMonthlyInvestment > 0)
    const level = (shortHorizonForHighVol || weakBuffer || overMaxCap) ? 'High' : 'Medium'
    alerts.push({
      id: 'volatile-overexposure',
      level,
      category: 'investment_volatility',
      title: 'Over-exposure to volatile assets',
      message: `${volatileSharePercent}% of this investment is in high-volatility assets${shortHorizonForHighVol ? ` with only a ${horizonMonths}-month horizon` : ''}${weakBuffer ? ' while your emergency buffer is incomplete' : ''}.`,
      recommendation: `Reduce volatile exposure to ≤ ${recommendations.recommendedVolatileCapPct}% or switch to Liquid Mutual Funds / Recurring Deposits for short-term stability.`
    })
  } else if (isInvesting && volatileSharePercent >= 35) {
    const shortForMedVol = horizonMonths < 36
    if (shortForMedVol || postActionEmergencyGap > 0) {
      alerts.push({
        id: 'moderate-volatility-caution',
        level: horizonMonths < 12 ? 'High' : 'Medium',
        category: 'investment_volatility',
        title: 'Moderate-to-high volatility risk for short horizon',
        message: `${volatileSharePercent}% volatile allocation over ${horizonMonths} months exposes principal to near-term swings.`,
        recommendation: 'Shift toward Liquid Mutual Funds or keep at least 70% in low-volatility reserves for horizons under 3 years.'
      })
    }
  }

  if (isInvesting && category && horizonMonths < category.minMonths) {
    alerts.push({
      id: 'horizon-mismatch',
      level: category.riskScore >= 3 ? 'High' : 'Medium',
      category: 'horizon_mismatch',
      title: 'Investment duration is shorter than recommended',
      message: `${category.name} is suited for ${category.horizon}, compared to your ${horizonMonths}-month duration.`,
      recommendation: 'Choose Liquid Mutual Funds (1–12 months) or Recurring Deposits (6+ months) to match your horizon.'
    })
  }

  const exceedsSafeInvestmentCap = isInvesting && (
    oneTimeInvestment > recommendations.maxSafeOneTimeInvestment ||
    monthlyInvestment > recommendations.maxSafeMonthlyInvestment
  )

  if (!alerts.length) {
    alerts.push({
      id: 'guardrails-healthy',
      level: 'Low',
      category: 'cash_crunch',
      title: 'Within safe liquidity & risk guardrails',
      message: 'Your balance covers upcoming bills, maintains your safety floor, and keeps investment volatility aligned with your horizon.',
      recommendation: 'Stay consistent with your monthly savings goal and review again if expenses spike.'
    })
  }

  const cashCrunchSimRisk =
    postActionBalance < 0 || postActionCashAfterObligations < balances.cashSafetyFloor || (obligations.sufficientHistory && postActionProjectedMonthEnd < 0)
      ? 'High'
      : (postActionCashAfterObligations < balances.cashSafetyFloor + Math.max(0, budget.remainingSavingsGoal - monthlySaving) || postActionBudgetRemaining < 0)
        ? 'Medium'
        : 'Low'

  const investmentRiskAlerts = alerts.filter(a => ['investment_volatility', 'horizon_mismatch', 'emergency_buffer', 'budget_strain'].includes(a.category))
  const investmentSimRisk = !isInvesting
    ? (recommendations.emergencyReserveGap > 0 ? status.emergencyRisk : 'Low')
    : maxRiskLevel([
      ...investmentRiskAlerts.map(a => a.level),
      ...(exceedsSafeInvestmentCap ? [cashCrunchSimRisk === 'High' ? 'High' : 'Medium'] : []),
      ...(cashCrunchSimRisk === 'High' ? ['High'] : [])
    ])

  const overallRisk = maxRiskLevel([cashCrunchSimRisk, investmentSimRisk, ...alerts.map(a => a.level)])

  // Multi-month projection (6 months or up to horizon capped at 12) for visual What-If chart
  const monthsToProject = Math.min(12, Math.max(6, Math.min(horizonMonths, 12)))
  // Only profile income is recurring. Logged income is historical and may be a
  // one-off payment, so it must never be projected into future months.
  const monthlyBaselineDelta = obligations.sufficientHistory && obligations.averageDailySpending != null
    ? roundMoney((budget.monthlyBudgetIncome || 0) - obligations.averageDailySpending * 30)
    : roundMoney(budget.monthlyBudgetIncome - obligations.fixedBills)

  const trajectory = []
  let baselineCash = balances.cashAfterUpcoming
  let simulatedCash = postActionCashAfterObligations
  let simulatedPortfolio = roundMoney(balances.savingsBalance + monthlySaving + oneTimeInvestment + monthlyInvestment)

  trajectory.push({
    month: 0,
    label: 'Now',
    baselineCash: roundMoney(baselineCash),
    simulatedCash: roundMoney(simulatedCash),
    simulatedReserveAndInvested: simulatedPortfolio,
    safetyFloor: balances.cashSafetyFloor
  })

  for (let month = 1; month <= monthsToProject; month += 1) {
    baselineCash = roundMoney(baselineCash + monthlyBaselineDelta)
    simulatedCash = roundMoney(simulatedCash + monthlyBaselineDelta - recurringMonthlyCommitment)
    simulatedPortfolio = roundMoney(simulatedPortfolio + recurringMonthlyCommitment)
    trajectory.push({
      month,
      label: `M${month}`,
      baselineCash,
      simulatedCash,
      simulatedReserveAndInvested: simulatedPortfolio,
      safetyFloor: balances.cashSafetyFloor
    })
  }

  // Safer plan suggestion for one-click apply in simulator
  const safeLiquidHeadroom = roundMoney(
    Math.max(0, balances.cashAfterUpcoming - balances.cashSafetyFloor - (obligations.sufficientHistory ? obligations.projectedRemainingSpend : 0))
  )
  const saferMonthlySaving = recommendations.emergencyReserveGap > 0
    ? roundMoney(Math.min(recommendations.recommendedEmergencyTopUp, safeLiquidHeadroom))
    : roundMoney(Math.min(budget.remainingSavingsGoal, safeLiquidHeadroom))
  const saferBudgetCap = budget.monthlyBudgetIncome > 0
    ? Math.max(0, budget.monthlyBudgetRemaining - saferMonthlySaving)
    : recommendations.maxSafeMonthlyInvestment
  const saferMonthlyInvestment = recommendations.emergencyReserveGap > 0
    ? 0
    : roundMoney(Math.min(recommendations.maxSafeMonthlyInvestment, saferBudgetCap, Math.max(0, safeLiquidHeadroom - saferMonthlySaving)))
  const saferOneTimeInvestment = 0

  return {
    inputs: {
      monthlySaving,
      monthlyInvestment,
      oneTimeInvestment,
      categoryId,
      categoryName: category?.name || 'Custom Mix',
      volatileSharePercent,
      horizonMonths
    },
    impact: {
      firstMonthTotalOutflow,
      recurringMonthlyCommitment,
      beforeBalance: balances.currentBalance,
      postActionBalance,
      beforeCashAfterObligations: balances.cashAfterUpcoming,
      postActionCashAfterObligations,
      postActionBufferMargin,
      postActionProjectedMonthEnd,
      postActionBudgetRemaining,
      beforeRunwayDays: liquidity.runwayDays,
      postActionRunwayDays,
      beforeSavingsBalance: balances.savingsBalance,
      postActionSavingsBalance,
      postActionEmergencyGap,
      postActionEmergencyCoveragePct,
      beforeGoalCompletionPct: budget.savingsGoal > 0 ? roundMoney(clamp((budget.savedThisMonth / budget.savingsGoal) * 100, 0, 100)) : 100,
      postActionGoalCompletionPct
    },
    risk: {
      overall: overallRisk,
      cashCrunch: cashCrunchSimRisk,
      investment: investmentSimRisk,
      emergencyBuffer: postActionEmergencyGap > 0 ? (postActionEmergencyGap > recommendations.minEmergencyReserve * 0.5 ? 'High' : 'Medium') : 'Low'
    },
    alerts,
    saferPlan: {
      monthlySaving: saferMonthlySaving,
      monthlyInvestment: saferMonthlyInvestment,
      oneTimeInvestment: saferOneTimeInvestment,
      categoryId: recommendations.saferCategory,
      volatileSharePercent: categoryDefaults[recommendations.saferCategory]?.volatileShare ?? 10,
      horizonMonths: Math.max(horizonMonths, 12)
    },
    trajectory
  }
}
