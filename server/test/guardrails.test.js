import test from 'node:test'
import assert from 'node:assert/strict'
import { buildGuardrailSnapshot, evaluateGuardrailScenario } from '../src/services/guardrails-core.js'

const makeContext = (overrides = {}) => ({
  now: new Date('2026-12-10T12:00:00Z'),
  summary: {
    currentBalance: 15000,
    savingsBalance: 8000,
    monthlyIncome: 15000,
    monthlyExpenses: 3000,
    monthlyBudgetRemaining: 8000,
    categorySpending: [
      { category: 'Housing', amount: 2000 },
      { category: 'Food', amount: 1000 }
    ],
    ...(overrides.summary || {})
  },
  profile: {
    allowance: 12000,
    stipend: 3000,
    fixedBills: 4000,
    savingsGoal: 2000,
    ...(overrides.profile || {})
  },
  unpaidExpenses: overrides.unpaidExpenses ?? [],
  monthSavingsDeposits: overrides.monthSavingsDeposits ?? 500,
  microSavingsRule: overrides.microSavingsRule ?? {
    roundUpsEnabled: true,
    streakRewardsEnabled: false,
    monthlyCap: 1000,
    monthlyAutoSavedMinor: 20000,
    cashSafetyFloor: 1000
  },
  cashFlow: overrides.cashFlow ?? {
    period: { daysRemaining: 22, daysAfterToday: 21 },
    overview: { averageDailySpending: 150, budgetUtilization: 33.3 },
    forecast: { sufficientHistory: true, projectedRemainingExpenses: 3150, runwayDays: 86 }
  }
})

test('healthy balance and funded emergency reserve produce Low cash-crunch risk and safe investment caps', () => {
  const snapshot = buildGuardrailSnapshot(makeContext())
  assert.equal(snapshot.status.cashCrunchRisk, 'Low')
  assert.equal(snapshot.status.emergencyRisk, 'Low')
  // fixedBills 4000 - Housing 2000 = 2000 remainingFixedBills
  assert.equal(snapshot.obligations.remainingFixedBills, 2000)
  assert.equal(snapshot.balances.cashAfterUpcoming, 13000)
  // minEmergencyReserve = max(cashSafetyFloor=1000, essential=max(4000, 3000)=4000) = 4000; savingsBalance=8000 >= 4000 -> gap 0
  assert.equal(snapshot.recommendations.minEmergencyReserve, 4000)
  assert.equal(snapshot.recommendations.emergencyReserveGap, 0)
  // investableLiquidityBuffer = 13000 - 1000 = 12000; monthlyBudgetRemaining = 8000 -> maxSafeMonthlyInvestment = 8000
  assert.equal(snapshot.recommendations.maxSafeOneTimeInvestment, 12000)
  assert.equal(snapshot.recommendations.maxSafeMonthlyInvestment, 8000)
})

test('insufficient balance against upcoming bills and unpaid expenses triggers High cash-crunch risk', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 1800, savingsBalance: 200, monthlyBudgetRemaining: -500 },
    unpaidExpenses: [{ category: 'Other', amount: 700 }]
  }))
  // remainingFixedBills = 2000, unpaid = 700 -> upcoming = 2700; currentBalance = 1800 -> shortfall = 900
  assert.equal(snapshot.obligations.upcomingExpenses, 2700)
  assert.equal(snapshot.liquidity.immediateShortfall, 900)
  assert.equal(snapshot.status.cashCrunchRisk, 'High')
  assert.equal(snapshot.recommendations.maxSafeOneTimeInvestment, 0)
  assert.equal(snapshot.recommendations.maxSafeMonthlyInvestment, 0)

  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 500,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    horizonMonths: 12
  })
  assert.equal(sim.risk.overall, 'High')
  assert.ok(sim.alerts.some(alert => alert.id === 'insufficient-liquid-cash'))
})

test('tight cash cushion squeezing savings goal and safety floor triggers Medium cash-crunch risk', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 4200, savingsBalance: 4500, monthlyBudgetRemaining: 2500 },
    cashFlow: {
      period: { daysRemaining: 10, daysAfterToday: 9 },
      overview: { averageDailySpending: 100, budgetUtilization: 50 },
      forecast: { sufficientHistory: true, projectedRemainingExpenses: 900, runwayDays: 22 }
    }
  }))
  // cashAfterUpcoming = 4200 - 2000 = 2200; safetyFloor (1000) + remainingSavingsGoal (2000 - 500 = 1500) = 2500 -> squeezed!
  assert.equal(snapshot.status.cashCrunchRisk, 'Medium')
})

test('over-exposure to volatile index funds on short horizon triggers High investment risk alert', () => {
  const snapshot = buildGuardrailSnapshot(makeContext())
  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 2000,
    oneTimeInvestment: 0,
    categoryId: 'index',
    horizonMonths: 6
  })
  assert.equal(sim.risk.overall, 'High')
  assert.equal(sim.risk.investment, 'High')
  assert.ok(sim.alerts.some(alert => alert.id === 'volatile-overexposure' && alert.level === 'High'))
  assert.ok(sim.alerts.some(alert => alert.id === 'horizon-mismatch'))
})

test('investing while emergency reserve is underfunded triggers emergency-reserve-gap alert and zero safe monthly invest', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 12000, savingsBalance: 500, monthlyBudgetRemaining: 6000 }
  }))
  assert.equal(snapshot.recommendations.emergencyReserveGap, 3500)
  assert.equal(snapshot.recommendations.maxSafeMonthlyInvestment, 0)
  assert.ok(snapshot.recommendations.recommendedEmergencyTopUp > 0)

  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 1500,
    oneTimeInvestment: 0,
    categoryId: 'gold',
    horizonMonths: 12
  })
  assert.equal(sim.risk.overall, 'High')
  assert.ok(sim.alerts.some(alert => alert.id === 'emergency-reserve-gap'))
})

test('What-If simulator accurately models impact on available cash, savings goal, emergency coverage, and trajectory', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 15000, savingsBalance: 2000, monthlyBudgetRemaining: 6000 },
    monthSavingsDeposits: 500
  }))

  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 1500,
    monthlyInvestment: 1000,
    oneTimeInvestment: 1000,
    categoryId: 'liquid',
    horizonMonths: 12
  })

  // First-month outflow = 1500 + 1000 + 1000 = 3500
  assert.equal(sim.impact.firstMonthTotalOutflow, 3500)
  assert.equal(sim.impact.postActionBalance, 11500)
  assert.equal(sim.impact.postActionCashAfterObligations, 9500)
  assert.equal(sim.impact.postActionSavingsBalance, 3500)
  // Monthly savings goal = 2000; 500 already saved + 1500 added = 100%
  assert.equal(sim.impact.beforeGoalCompletionPct, 25)
  assert.equal(sim.impact.postActionGoalCompletionPct, 100)
  assert.equal(sim.trajectory.length, 13)
  assert.equal(sim.trajectory[0].month, 0)
  assert.equal(sim.trajectory[0].simulatedCash, 9500)
  assert.ok(sim.trajectory.at(-1).simulatedReserveAndInvested > sim.trajectory[0].simulatedReserveAndInvested)
})

test('future liquidity projection does not repeat one-time logged income as monthly income', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: {
      currentBalance: 9999484,
      savingsBalance: 0,
      monthlyIncome: 10000000,
      monthlyExpenses: 190,
      monthlyBudgetRemaining: -190
    },
    profile: { allowance: 0, stipend: 0, fixedBills: 0, savingsGoal: 0 },
    cashFlow: {
      period: { daysRemaining: 21, daysAfterToday: 20 },
      overview: { averageDailySpending: 6.33, budgetUtilization: null },
      forecast: { sufficientHistory: true, projectedRemainingExpenses: 126.6, runwayDays: 1579696 }
    }
  }))
  const simulation = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 0,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    horizonMonths: 12
  })

  assert.ok(simulation.trajectory.at(-1).baselineCash < simulation.trajectory[0].baselineCash)
  assert.ok(simulation.trajectory.at(-1).baselineCash < 9999484)
})

test('low-risk liquid investment within safe limits and funded buffer passes with Low risk', () => {
  const snapshot = buildGuardrailSnapshot(makeContext())
  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 1500,
    monthlyInvestment: 2000,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    horizonMonths: 12
  })
  assert.equal(sim.risk.overall, 'Low')
  assert.equal(sim.risk.cashCrunch, 'Low')
  assert.equal(sim.risk.investment, 'Low')
  assert.ok(sim.alerts.some(alert => alert.id === 'guardrails-healthy'))
})

test('guardrail simulator rejects invalid inputs with status 400', () => {
  const snapshot = buildGuardrailSnapshot(makeContext())
  assert.throws(() => evaluateGuardrailScenario(snapshot, { monthlyInvestment: -100 }), { status: 400 })
  assert.throws(() => evaluateGuardrailScenario(snapshot, { categoryId: 'crypto' }), { status: 400 })
  assert.throws(() => evaluateGuardrailScenario(snapshot, { volatileSharePercent: 120 }), { status: 400 })
  assert.throws(() => evaluateGuardrailScenario(snapshot, { horizonMonths: 0 }), { status: 400 })
})

test('applying recommended saferPlan stays Low risk without triggering volatility caution', () => {
  const snapshot = buildGuardrailSnapshot(makeContext())
  const risky = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 6000,
    oneTimeInvestment: 4000,
    categoryId: 'index',
    horizonMonths: 12
  })
  assert.equal(risky.risk.overall, 'High')

  const safer = evaluateGuardrailScenario(snapshot, risky.saferPlan)
  assert.equal(safer.risk.overall, 'Low')
  assert.equal(safer.risk.cashCrunch, 'Low')
  assert.equal(safer.risk.investment, 'Low')
  assert.ok(safer.alerts.some(alert => alert.id === 'guardrails-healthy'))
})

test('tight liquidity cushion during active simulation emits a matching Medium cash-crunch alert', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 4500, savingsBalance: 4500, monthlyBudgetRemaining: 2500 },
    cashFlow: {
      period: { daysRemaining: 10, daysAfterToday: 9 },
      overview: { averageDailySpending: 100, budgetUtilization: 50 },
      forecast: { sufficientHistory: false, projectedRemainingExpenses: null, runwayDays: null }
    }
  }))

  // cashAfterUpcoming = 4500 - 2000 = 2500; spending 500 leaves 2000 < safetyFloor(1000) + remainingSavingsGoal(1500)
  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 500,
    oneTimeInvestment: 0,
    categoryId: 'liquid',
    horizonMonths: 12
  })
  assert.equal(sim.risk.cashCrunch, 'Medium')
  assert.equal(sim.risk.overall, 'Medium')
  assert.ok(sim.alerts.some(alert => alert.id === 'tight-liquidity-cushion' && alert.level === 'Medium'))
  assert.ok(!sim.alerts.some(alert => alert.id === 'guardrails-healthy'))
})

test('excessive one-time low-volatility investment breaching safety floor flags High investment risk', () => {
  const snapshot = buildGuardrailSnapshot(makeContext({
    summary: { currentBalance: 5000, savingsBalance: 5000, monthlyBudgetRemaining: 0 },
    profile: { allowance: 0, stipend: 0, fixedBills: 4000, savingsGoal: 1000 }
  }))

  const sim = evaluateGuardrailScenario(snapshot, {
    monthlySaving: 0,
    monthlyInvestment: 0,
    oneTimeInvestment: 4000,
    categoryId: 'liquid',
    horizonMonths: 12
  })
  assert.equal(sim.risk.cashCrunch, 'High')
  assert.equal(sim.risk.investment, 'High')
  assert.equal(sim.risk.overall, 'High')
  assert.ok(sim.alerts.some(alert => alert.id === 'insufficient-liquid-cash'))
})
