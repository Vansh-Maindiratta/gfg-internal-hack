import test from 'node:test'
import assert from 'node:assert/strict'
import { getFinancialMonthWindow } from '../src/services/financial-period.js'

test('uses the India calendar month at the UTC month boundary', () => {
  const beforeLocalMidnight = getFinancialMonthWindow(new Date('2026-12-31T18:29:59.999Z'))
  const atLocalMidnight = getFinancialMonthWindow(new Date('2026-12-31T18:30:00.000Z'))
  assert.equal(beforeLocalMidnight.monthKey, '2026-12')
  assert.equal(beforeLocalMidnight.dayOfMonth, 31)
  assert.equal(beforeLocalMidnight.daysRemaining, 1)
  assert.equal(atLocalMidnight.monthKey, '2027-01')
  assert.equal(atLocalMidnight.dayOfMonth, 1)
  assert.equal(atLocalMidnight.daysRemaining, 31)
  assert.equal(atLocalMidnight.monthStart.toISOString(), '2026-12-31T18:30:00.000Z')
})

test('counts leap-year days remaining using the India local date', () => {
  const window = getFinancialMonthWindow(new Date('2028-02-28T18:30:00.000Z'))
  assert.equal(window.monthKey, '2028-02')
  assert.equal(window.dayOfMonth, 29)
  assert.equal(window.daysInMonth, 29)
  assert.equal(window.daysRemaining, 1)
})
