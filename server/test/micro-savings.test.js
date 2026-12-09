import test from 'node:test'
import assert from 'node:assert/strict'
import { SavingsTransaction } from '../src/models/SavingsTransaction.js'
import { MicroSavingsRule } from '../src/models/MicroSavingsRule.js'
import { advanceLowSpendStreak, calculateRoundUpMinor, getAutomaticSavingsSkipReason, isPaidExpense, localDateKey, localMonthKey, nextLocalDate } from '../src/services/micro-savings-core.js'

test('rounds paid amounts to the next chosen rupee increment in integer paise', () => {
  assert.equal(calculateRoundUpMinor(4700, 10), 300)
  assert.equal(calculateRoundUpMinor(5000, 10), 0)
  assert.equal(calculateRoundUpMinor(6200, 10), 800)
  assert.equal(calculateRoundUpMinor(4725, 10), 275)
  assert.equal(calculateRoundUpMinor(1, 50), 4999)
})

test('only paid expenses, including legacy records without a status, qualify for round-ups', () => {
  assert.equal(isPaidExpense({ type: 'expense', paymentStatus: 'paid' }), true)
  assert.equal(isPaidExpense({ type: 'expense' }), true)
  assert.equal(isPaidExpense({ type: 'expense', paymentStatus: 'unpaid' }), false)
  assert.equal(isPaidExpense({ type: 'expense', paymentStatus: 'unknown' }), false)
  assert.equal(isPaidExpense({ type: 'expense', category: 'Savings', paymentStatus: 'paid' }), false)
  assert.equal(isPaidExpense({ type: 'income', paymentStatus: 'paid' }), false)
})

test('cap and cash safety policies accept exact boundaries and report the reason for skips', () => {
  const base = { amountMinor: 300, monthlyCapMinor: 1000, monthlySavedMinor: 700, cashBalanceMinor: 5000, manualSavingsMinor: 0, automaticSavingsMinor: 1000, safetyFloorMinor: 3700 }
  assert.equal(getAutomaticSavingsSkipReason(base), '')
  assert.equal(getAutomaticSavingsSkipReason({ ...base, monthlySavedMinor: 701 }), 'monthly_cap')
  assert.equal(getAutomaticSavingsSkipReason({ ...base, safetyFloorMinor: 3701 }), 'cash_safety_floor')
  assert.equal(getAutomaticSavingsSkipReason({ ...base, amountMinor: 1001 }), 'monthly_cap')
})

test('completed low-spend days, including no-spend days, build one reward per streak', () => {
  let state = { currentStreak: 0, streakStartLocalDate: '', lastRewardedStreakStart: '' }
  for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
    state = advanceLowSpendStreak(state, day, 0, 50000, 3)
  }
  assert.equal(state.rewardDue, true)
  assert.equal(state.currentStreak, 3)
  state = advanceLowSpendStreak(state, '2026-12-04', 100, 50000, 3)
  assert.equal(state.rewardDue, false)
  assert.equal(state.currentStreak, 4)
  state = advanceLowSpendStreak(state, '2026-12-05', 60000, 50000, 3)
  assert.equal(state.currentStreak, 0)
  state = advanceLowSpendStreak(state, '2026-12-06', 0, 50000, 3)
  state = advanceLowSpendStreak(state, '2026-12-07', 0, 50000, 3)
  state = advanceLowSpendStreak(state, '2026-12-08', 0, 50000, 3)
  assert.equal(state.rewardDue, true)
  assert.equal(state.streakStartLocalDate, '2026-12-06')
})

test('calendar helpers use the configured local timezone', () => {
  const instant = new Date('2026-12-01T20:00:00.000Z')
  assert.equal(localDateKey(instant, 'Asia/Kolkata'), '2026-12-02')
  assert.equal(localMonthKey(instant, 'Asia/Kolkata'), '2026-12')
  assert.equal(nextLocalDate('2026-12-31'), '2027-01-01')
  assert.equal(localDateKey(new Date('2026-12-02T12:00:00.000Z'), 'America/Los_Angeles'), '2026-12-02')
})

test('savings rules and automatic ledger entries are owned by users and idempotency is uniquely indexed', () => {
  assert.equal(MicroSavingsRule.schema.path('userId').options.required, true)
  assert.equal(SavingsTransaction.schema.path('userId').options.required, true)
  const idempotencyIndex = SavingsTransaction.schema.indexes().find(([keys, options]) => keys.idempotencyKey === 1 && options.unique)
  assert.ok(idempotencyIndex)
  assert.equal(idempotencyIndex[1].partialFilterExpression.idempotencyKey.$gt, '')
})
