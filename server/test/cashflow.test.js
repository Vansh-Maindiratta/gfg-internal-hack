import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateCashFlow } from '../src/services/cashflow-calculator.js'

const makeTransaction = (date, type, amount, category = 'Food') => ({ transactionDate: new Date(`${date}T12:00:00Z`), type, amountMinor: amount * 100, category })

test('calculates cash-flow cards, reserves, runway, health and chart from a week of transactions', () => {
  const transactions = [
    makeTransaction('2026-12-02', 'expense', 70), makeTransaction('2026-12-03', 'expense', 70),
    makeTransaction('2026-12-04', 'expense', 70), makeTransaction('2026-12-05', 'expense', 70),
    makeTransaction('2026-12-06', 'expense', 70), makeTransaction('2026-12-07', 'expense', 70), makeTransaction('2026-12-07', 'income', 200),
    makeTransaction('2026-12-08', 'expense', 20)
  ]
  const result = calculateCashFlow({
    now: new Date('2026-12-08T12:00:00Z'),
    summary: { currentBalance: 1000, monthlyIncome: 1000, monthlyExpenses: 400, monthlyBudgetRemaining: 400, categorySpending: [{ category: 'Housing', amount: 100 }] },
    profile: { allowance: 1000, fixedBills: 200, savingsGoal: 100 },
    transactions
  })
  assert.equal(result.overview.availableBalance, 1000)
  assert.equal(result.overview.monthlyNetCashFlow, 600)
  assert.equal(result.overview.reservedExpenses, 100)
  assert.equal(result.daily.safeToSpend, 16.67)
  assert.equal(result.daily.spentToday, 20)
  assert.equal(result.daily.remainingToday, 0)
  assert.equal(result.daily.withinLimit, false)
  assert.equal(result.overview.averageDailySpending, 62.86)
  assert.equal(result.forecast.projectedRemainingExpenses, 1445.78)
  assert.equal(result.forecast.projectedMonthEndBalance, -445.78)
  assert.equal(result.health.status, 'critical')
  assert.equal(result.chart.actual.length, 30)
  assert.equal(result.chart.projected.length, 31)
  assert.equal(result.chart.dailyCashFlow.length, 30)
  assert.deepEqual(result.chart.dailyCashFlow.find(item => item.date === '2026-12-07'), { date: '2026-12-07', income: 200, expenses: 70 })
  assert.deepEqual(result.chart.dailyCashFlow.at(-1), { date: '2026-12-08', income: 0, expenses: 20 })
})

test('handles an empty history without inventing an expense forecast', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-08T12:00:00Z'),
    summary: { currentBalance: 500, monthlyIncome: 0, monthlyExpenses: 0, monthlyBudgetRemaining: 0, categorySpending: [] },
    profile: {}, transactions: []
  })
  assert.equal(result.daily.safeToSpend, null)
  assert.equal(result.forecast.projectedMonthEndBalance, null)
  assert.equal(result.forecast.runwayDays, null)
  assert.equal(result.forecast.hasExpenseHistory, false)
  assert.deepEqual(result.chart.actual, [])
  assert.deepEqual(result.chart.dailyCashFlow, [])
  assert.equal(result.health.status, 'budget_not_set')
})

test('handles negative balance, no spending history and the last day of month safely', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-31T23:59:00Z'),
    summary: { currentBalance: -50, monthlyIncome: 0, monthlyExpenses: 0, monthlyBudgetRemaining: -50, categorySpending: [] },
    profile: {}, transactions: [makeTransaction('2026-12-31', 'income', 10)]
  })
  assert.equal(result.period.daysRemaining, 1)
  assert.equal(result.daily.safeToSpend, null)
  assert.equal(result.daily.withinLimit, null)
  assert.equal(result.forecast.runwayDays, null)
  assert.equal(result.forecast.projectedMonthEndBalance, null)
  assert.equal(result.forecast.estimatedRunoutDate, null)
})

test('keeps a normal student spending plan within its budget and bill reserve', () => {
  const transactions = [
    makeTransaction('2026-12-15', 'expense', 400),
    makeTransaction('2026-12-16', 'expense', 400),
    makeTransaction('2026-12-17', 'expense', 400),
    makeTransaction('2026-12-18', 'expense', 400),
    makeTransaction('2026-12-19', 'expense', 400),
    makeTransaction('2026-12-20', 'expense', 400),
    makeTransaction('2026-12-21', 'expense', 600)
  ]
  const result = calculateCashFlow({
    now: new Date('2026-12-21T12:00:00Z'),
    summary: { currentBalance: 7000, monthlyIncome: 10000, monthlyExpenses: 3000, monthlyBudgetRemaining: 5000, categorySpending: [{ category: 'Food', amount: 1000 }, { category: 'Housing', amount: 2000 }] },
    profile: { allowance: 10000, fixedBills: 2000, savingsGoal: 0 },
    transactions
  })
  assert.equal(result.daily.safeToSpend, 636.36)
  assert.equal(result.overview.averageDailySpending, 428.57)
  assert.equal(result.forecast.projectedMonthEndBalance, 2714.3)
  assert.equal(result.health.status, 'healthy')
})

test('does not let a large recorded transaction inflate the daily budget or disappear from chart data', () => {
  const transactions = Array.from({ length: 7 }, (_, index) => makeTransaction(`2026-12-${String(index + 1).padStart(2, '0')}`, 'expense', index === 4 ? 1000000 : 100))
  const result = calculateCashFlow({
    now: new Date('2026-12-07T12:00:00Z'),
    summary: { currentBalance: 1000000, monthlyIncome: 0, monthlyExpenses: 1000600, monthlyBudgetRemaining: -1000600, categorySpending: [] },
    profile: { allowance: 10000, fixedBills: 2000, savingsGoal: 1000 },
    transactions
  })
  assert.ok(result.daily.safeToSpend <= 10000)
  assert.ok(result.chart.actual.some(point => point.balance >= 1000000))
  assert.equal(result.health.status, 'critical')
})

test('reports a configured budget but insufficient history without inventing a runway', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-08T12:00:00Z'),
    summary: { currentBalance: 5000, monthlyIncome: 0, monthlyExpenses: 100, monthlyBudgetRemaining: 4900, categorySpending: [] },
    profile: { allowance: 5000, fixedBills: 0, savingsGoal: 0 },
    transactions: [makeTransaction('2026-12-08', 'expense', 100)]
  })
  assert.equal(result.health.status, 'insufficient')
  assert.equal(result.overview.averageDailySpending, null)
  assert.equal(result.forecast.runwayDays, null)
  assert.equal(result.forecast.projectedMonthEndBalance, null)
})

test('reports a missing budget even when transactions exist', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-08T12:00:00Z'),
    summary: { currentBalance: 4000, monthlyIncome: 1000, monthlyExpenses: 200, monthlyBudgetRemaining: 0, categorySpending: [] },
    profile: {},
    transactions: [makeTransaction('2026-12-02', 'expense', 100), makeTransaction('2026-12-08', 'expense', 100)]
  })
  assert.equal(result.health.status, 'budget_not_set')
  assert.equal(result.daily.safeToSpend, null)
  assert.equal(result.overview.budgetConfigured, false)
})

test('keeps spending guidance at zero and reports risk when the balance is negative', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-31T12:00:00Z'),
    summary: { currentBalance: -50, monthlyIncome: 0, monthlyExpenses: 5050, monthlyBudgetRemaining: -5050, categorySpending: [{ category: 'Food', amount: 5050 }] },
    profile: { allowance: 5000, fixedBills: 0, savingsGoal: 0 },
    transactions: [makeTransaction('2026-12-31', 'expense', 50)]
  })
  assert.equal(result.daily.safeToSpend, 0)
  assert.equal(result.daily.withinLimit, false)
  assert.equal(result.health.status, 'critical')
  assert.equal(result.health.overBudget, true)
})
