import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBudgetAlerts, buildMonthlyReport, buildSpendingPersonality, detectRecurringExpenses } from '../src/services/financial-insights-core.js'

const transactions = [
  { type: 'expense', paymentStatus: 'paid', merchant: 'Hostel WiFi', category: 'Housing', amountMinor: 49900, transactionDate: new Date('2026-09-12T12:00:00Z') },
  { type: 'expense', paymentStatus: 'paid', merchant: 'Hostel WiFi', category: 'Housing', amountMinor: 49900, transactionDate: new Date('2026-10-12T12:00:00Z') },
  { type: 'expense', paymentStatus: 'paid', merchant: 'Hostel WiFi', category: 'Housing', amountMinor: 51900, transactionDate: new Date('2026-11-12T12:00:00Z') },
  { type: 'expense', paymentStatus: 'unpaid', merchant: 'Hostel WiFi', category: 'Housing', amountMinor: 49900, transactionDate: new Date('2026-12-12T12:00:00Z') }
]

test('flags repeated similar expenses on a regular cadence as possible recurring items', () => {
  const results = detectRecurringExpenses(transactions, new Date('2026-12-12T12:00:00Z'))
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'Hostel WiFi')
  assert.equal(results[0].cadence, 'monthly')
  assert.equal(results[0].confidence, 'Likely recurring')
  assert.equal(results[0].estimatedMonthlyCost, 499)
})

test('category alerts show only the highest selected threshold reached per category', () => {
  const alerts = buildBudgetAlerts({
    categorySpending: [{ category: 'Food', amount: 950 }],
    budgets: { Food: 1000, Transport: 500 },
    thresholds: [50, 75, 90]
  })
  assert.equal(alerts.length, 1)
  assert.deepEqual(alerts[0], { category: 'Food', spent: 950, budget: 1000, utilization: 95, threshold: 90, remaining: 50 })
})

test('spending personality and monthly report use actual summaries without inventing activity', () => {
  const personality = buildSpendingPersonality({
    transactions: Array.from({ length: 10 }, (_, index) => ({ type: 'expense', paymentStatus: 'paid', amountMinor: 10000, transactionDate: new Date(`2026-12-${String(index + 1).padStart(2, '0')}T12:00:00Z`) })),
    categorySpending: [{ category: 'Food', amount: 1000 }]
  })
  assert.equal(personality.label, 'Frequent small purchases')
  const report = buildMonthlyReport({
    summary: { monthlyIncome: 10000, monthlyExpenses: 7000, budgetIncome: 12000, categorySpending: [{ category: 'Food', amount: 3000 }] },
    savingsThisMonth: 1000,
    now: new Date('2026-12-12T00:00:00Z')
  })
  assert.equal(report.totalIncome, 10000)
  assert.equal(report.totalSavings, 1000)
  assert.equal(report.highestSpendingCategory.name, 'Food')
  assert.equal(report.monthEndOutcome, 2000)
})
