import test from 'node:test'
import assert from 'node:assert/strict'
import { recommendInvestment, simulateInvestment } from '../src/services/investment-core.js'

const finance = (overrides = {}) => ({
  summary: {
    currentBalance: 10000,
    savingsBalance: 5000,
    monthlyBudgetRemaining: 1000,
    categorySpending: [{ category: 'Housing', amount: 1000 }, { category: 'Food', amount: 300 }],
    ...(overrides.summary || {})
  },
  profile: { fixedBills: 1500, ...(overrides.profile || {}) },
  unpaidExpenses: overrides.unpaidExpenses || [],
  prediction: { predictedMonthlySavings: 700, ...(overrides.prediction || {}) },
  baselineMonthlySavings: overrides.baselineMonthlySavings ?? 1000,
  predictionError: overrides.predictionError || ''
})

test('investment eligibility caps monthly allocation by model, budget headroom, and post-obligation cash', () => {
  const result = recommendInvestment(finance(), { riskPreference: 'low', horizonMonths: 12, emergencyMonths: 1 })
  assert.equal(result.status, 'eligible')
  assert.equal(result.suggestedMonthlyInvestment, 700)
  assert.deepEqual(result.allocations.map(item => item.categoryId), ['liquid', 'rd'])
  assert.equal(result.allocations.reduce((sum, item) => sum + item.monthlyAmount, 0), 700)
  assert.ok(result.suggestedMonthlyInvestment <= result.availableAfterObligations)
})

test('insufficient emergency savings blocks investing before allocation', () => {
  const result = recommendInvestment(finance({ summary: { savingsBalance: 200 } }), { riskPreference: 'moderate', horizonMonths: 12, emergencyMonths: 1 })
  assert.equal(result.status, 'build-emergency-savings')
  assert.equal(result.eligible, false)
  assert.equal(result.allocations.length, 0)
  assert.ok(result.emergencyGap > 0)
})

test('unpaid obligations are reserved and can make available surplus insufficient', () => {
  const result = recommendInvestment(finance({ summary: { currentBalance: 250 }, unpaidExpenses: [{ category: 'Other', amount: 250 }] }), { riskPreference: 'low', horizonMonths: 12, emergencyMonths: 1 })
  assert.equal(result.status, 'insufficient-surplus')
  assert.equal(result.reservedObligations, 450)
  assert.equal(result.suggestedMonthlyInvestment, 0)
})

test('negative model savings cannot be allocated even with cash and emergency savings', () => {
  const result = recommendInvestment(finance({ prediction: { predictedMonthlySavings: 0 } }), { riskPreference: 'low', horizonMonths: 12, emergencyMonths: 1 })
  assert.equal(result.status, 'insufficient-surplus')
  assert.equal(result.suggestedMonthlyInvestment, 0)
})

test('short horizons exclude market-linked categories even for a high risk preference', () => {
  const result = recommendInvestment(finance(), { riskPreference: 'high', horizonMonths: 3, emergencyMonths: 1 })
  assert.equal(result.status, 'eligible')
  assert.deepEqual(result.suitableCategories.map(item => item.id), ['liquid'])
})

test('monthly contribution simulator handles zero, positive, and negative assumptions consistently', () => {
  const zero = simulateInvestment({ categoryId: 'liquid', monthlyContribution: 500, durationMonths: 12, annualRate: 0 })
  assert.equal(zero.totalInvested, 6000)
  assert.equal(zero.estimatedFinalValue, 6000)
  assert.equal(zero.estimatedGainOrLoss, 0)
  assert.equal(zero.projection.length, 13)
  assert.equal(zero.projection.at(-1).month, 12)

  const positive = simulateInvestment({ categoryId: 'index', monthlyContribution: 500, durationMonths: 12, annualRate: 12 })
  assert.equal(positive.estimatedFinalValue, 6341.25)
  assert.equal(positive.estimatedGainOrLoss, 341.25)

  const negative = simulateInvestment({ categoryId: 'gold', monthlyContribution: 500, durationMonths: 12, annualRate: -90 })
  assert.ok(negative.estimatedFinalValue < negative.totalInvested)
  assert.ok(negative.estimatedGainOrLoss < 0)
})

test('recommendation and simulator reject invalid user inputs', () => {
  assert.throws(() => recommendInvestment(finance(), { riskPreference: 'extreme' }), { status: 400 })
  assert.throws(() => recommendInvestment(finance(), { horizonMonths: 0 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'index', monthlyContribution: -1, durationMonths: 12, annualRate: 8 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'unknown', monthlyContribution: 1, durationMonths: 12, annualRate: 8 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'rd', monthlyContribution: 1, durationMonths: 12, annualRate: -100 }), { status: 400 })
})
