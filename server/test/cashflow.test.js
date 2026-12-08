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
  assert.equal(result.daily.safeToSpend, 37.5)
  assert.equal(result.daily.spentToday, 20)
  assert.equal(result.daily.remainingToday, 17.5)
  assert.equal(result.daily.withinLimit, true)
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
  assert.equal(result.daily.safeToSpend, 20.83)
  assert.equal(result.forecast.projectedMonthEndBalance, null)
  assert.equal(result.forecast.runwayDays, null)
  assert.deepEqual(result.chart.actual, [])
  assert.deepEqual(result.chart.dailyCashFlow, [])
  assert.equal(result.health.status, 'insufficient')
})

test('handles negative balance, no spending history and the last day of month safely', () => {
  const result = calculateCashFlow({
    now: new Date('2026-12-31T23:59:00Z'),
    summary: { currentBalance: -50, monthlyIncome: 0, monthlyExpenses: 0, monthlyBudgetRemaining: -50, categorySpending: [] },
    profile: {}, transactions: [makeTransaction('2026-12-31', 'income', 10)]
  })
  assert.equal(result.period.daysRemaining, 1)
  assert.equal(result.daily.safeToSpend, 0)
  assert.equal(result.daily.withinLimit, true)
  assert.equal(result.forecast.runwayDays, null)
  assert.equal(result.forecast.projectedMonthEndBalance, null)
  assert.equal(result.forecast.estimatedRunoutDate, null)
})
