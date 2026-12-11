import test from 'node:test'
import assert from 'node:assert/strict'
import { recommendInvestment, simulateInvestment } from '../src/services/investment-core.js'

test('investment learning options use risk and horizon only, not balances or affordability', () => {
  const result = recommendInvestment({}, { riskPreference: 'moderate', horizonMonths: 12 })
  assert.equal(result.status, 'options_available')
  assert.deepEqual(result.suitableCategories.map(item => item.id), ['liquid', 'rd'])
  assert.equal(Object.hasOwn(result, 'availableBalance'), false)
  assert.equal(Object.hasOwn(result, 'suggestedMonthlyInvestment'), false)
})

test('short horizons avoid showing long-horizon categories in the investment learning list', () => {
  const result = recommendInvestment({}, { riskPreference: 'high', horizonMonths: 3 })
  assert.deepEqual(result.suitableCategories.map(item => item.id), ['liquid'])
  assert.match(result.reason, /does not assess affordability/)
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

test('investment projection compares three editable assumptions and includes the initial amount', () => {
  const result = simulateInvestment({
    categoryId: 'liquid',
    initialInvestment: 1000,
    monthlyContribution: 500,
    durationMonths: 12,
    scenarioRates: { conservative: 0, moderate: 12, optimistic: 18 }
  })
  assert.equal(result.totalInvested, 7000)
  assert.equal(result.scenarios.length, 3)
  assert.equal(result.scenarios[0].estimatedFinalValue, 7000)
  assert.equal(result.estimatedFinalValue, result.scenarios[1].estimatedFinalValue)
  assert.ok(result.scenarios[2].estimatedFinalValue > result.scenarios[1].estimatedFinalValue)
  assert.equal(result.scenarios[1].projection[0].estimatedValue, 1000)
  assert.equal(result.scenarios[1].projection.at(-1).month, 12)
})

test('investment projection supports zero principal and rejects invalid scenario assumptions', () => {
  const zero = simulateInvestment({ categoryId: 'mutual', initialInvestment: 0, monthlyContribution: 0, durationMonths: 1, scenarioRates: { conservative: 0, moderate: 0, optimistic: 0 } })
  assert.equal(zero.totalInvested, 0)
  assert.equal(zero.estimatedFinalValue, 0)
  assert.throws(() => simulateInvestment({ categoryId: 'index', initialInvestment: -1, monthlyContribution: 0, durationMonths: 12, scenarioRates: { conservative: 1, moderate: 2, optimistic: 3 } }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'index', initialInvestment: 0, monthlyContribution: 0, durationMonths: 12, scenarioRates: { conservative: -91, moderate: 2, optimistic: 3 } }), { status: 400 })
})

test('recommendation and simulator reject invalid user inputs', () => {
  assert.throws(() => recommendInvestment({}, { riskPreference: 'extreme' }), { status: 400 })
  assert.throws(() => recommendInvestment({}, { horizonMonths: 0 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'index', monthlyContribution: -1, durationMonths: 12, annualRate: 8 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'unknown', monthlyContribution: 1, durationMonths: 12, annualRate: 8 }), { status: 400 })
  assert.throws(() => simulateInvestment({ categoryId: 'rd', monthlyContribution: 1, durationMonths: 12, annualRate: -100 }), { status: 400 })
})
