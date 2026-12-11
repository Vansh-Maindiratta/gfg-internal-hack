import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { SavingsTransaction } from '../src/models/SavingsTransaction.js'
import { MicroSavingsRule } from '../src/models/MicroSavingsRule.js'
import { MicroSavingsEvent } from '../src/models/MicroSavingsEvent.js'
import { StreakDay } from '../src/models/StreakDay.js'
import { Transaction } from '../src/models/Transaction.js'
import { Profile } from '../src/models/Profile.js'
import { SproutPointEvent } from '../src/models/SproutPointEvent.js'
import { transactionRepository } from '../src/repositories/transaction.repository.js'
import { microSavingsService } from '../src/services/micro-savings.service.js'
import {
  advanceLowSpendStreak,
  calculateDailySafeToSpendMinor,
  calculateDailyThresholdMinor,
  calculateRoundUpMinor,
  computeStreakTimeline,
  getAutomaticSavingsSkipReason,
  getAutomaticSavingsSkipReasonDetailed,
  isPaidExpense,
  localDateKey,
  localMonthKey,
  nextLocalDate
} from '../src/services/micro-savings-core.js'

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
  assert.equal(getAutomaticSavingsSkipReasonDetailed({ ...base, cashBalanceMinor: 1200, safetyFloorMinor: 0 }), 'insufficient_balance')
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
  assert.equal(SproutPointEvent.schema.path('userId').options.required, true)
  const idempotencyIndex = SavingsTransaction.schema.indexes().find(([keys, options]) => keys.idempotencyKey === 1 && options.unique)
  assert.ok(idempotencyIndex)
  assert.equal(idempotencyIndex[1].partialFilterExpression.idempotencyKey.$gt, '')
  const dailyStreakIndex = SavingsTransaction.schema.indexes().find(([keys, options]) => keys.localDate === 1 && options.unique)
  assert.ok(dailyStreakIndex)
  assert.equal(dailyStreakIndex[1].partialFilterExpression.source, 'streak_reward')
  assert.equal(dailyStreakIndex[1].partialFilterExpression.reversed, false)
  const pointIndex = SproutPointEvent.schema.indexes().find(([keys, options]) => keys.eventKey === 1 && options.unique)
  assert.ok(pointIndex)
})

test('calculates 80% of daily safe-to-spend threshold from profile and falls back to custom limit', () => {
  const profile = { allowance: 15500, stipend: 0, fixedBills: 3100, savingsGoal: 0 }
  // Dec has 31 days: (15500 - 3100) / 31 = 400/day -> 80% = 320/day
  assert.equal(calculateDailySafeToSpendMinor({ localDate: '2026-12-09', profile }), 40000)
  assert.equal(
    calculateDailyThresholdMinor({ localDate: '2026-12-09', rule: { limitMode: 'safe_to_spend_percent', thresholdPercent: 80, dailySpendLimit: 500 }, profile }),
    32000
  )
  assert.equal(
    calculateDailyThresholdMinor({ localDate: '2026-12-09', rule: { limitMode: 'custom', dailySpendLimit: 250 }, profile }),
    25000
  )
  // Fallback when no profile exists
  assert.equal(
    calculateDailyThresholdMinor({ localDate: '2026-12-09', rule: { limitMode: 'safe_to_spend_percent', thresholdPercent: 80, dailySpendLimit: 500 }, profile: null }),
    50000
  )
})

test('streak timeline handles consecutive days, resets, missed days, finalized days, future dates, month & year boundaries', () => {
  const rule = { limitMode: 'custom', dailySpendLimit: 400, rewardMode: 'daily_surplus', streakDays: 7, streakReward: 50 }

  // 1, 2, 3 consecutive days across month boundary (Nov 30 -> Dec 01 -> Dec 02)
  const monthCrossing = computeStreakTimeline({
    today: '2026-12-02',
    dayRecords: [
      { localDate: '2026-11-30', spendMinor: 30000, hasExpenses: true, finalized: false },
      { localDate: '2026-12-01', spendMinor: 37000, hasExpenses: true, finalized: false },
      { localDate: '2026-12-02', spendMinor: 0, hasExpenses: false, finalized: true },
      { localDate: '2026-12-03', spendMinor: 0, hasExpenses: true, finalized: true } // future date ignored
    ],
    rule
  })
  assert.equal(monthCrossing.currentStreak, 3)
  assert.equal(monthCrossing.longestStreak, 3)
  assert.equal(monthCrossing.totalQualifyingDays, 3)
  assert.equal(monthCrossing.days.length, 3)
  assert.deepEqual(monthCrossing.days.map(d => d.eligibleSavingsMinor), [5000, 3000, 5000])

  // Year boundary (Dec 31 -> Jan 01)
  const yearCrossing = computeStreakTimeline({
    today: '2026-01-01',
    dayRecords: [
      { localDate: '2025-12-31', spendMinor: 20000, hasExpenses: true, finalized: false },
      { localDate: '2026-01-01', spendMinor: 25000, hasExpenses: true, finalized: false }
    ],
    rule
  })
  assert.equal(yearCrossing.currentStreak, 2)
  assert.equal(yearCrossing.streakStartLocalDate, '2025-12-31')

  // Missed day (no expenses and not finalized) does NOT preserve streak
  const missedGap = computeStreakTimeline({
    today: '2026-12-09',
    dayRecords: [
      { localDate: '2026-12-06', spendMinor: 10000, hasExpenses: true, finalized: false },
      { localDate: '2026-12-07', spendMinor: 10000, hasExpenses: true, finalized: false }
      // 2026-12-08 missed!
    ],
    rule
  })
  assert.equal(missedGap.currentStreak, 0)
  assert.equal(missedGap.longestStreak, 2)
  assert.equal(missedGap.streakReset, true)

  // Non-qualifying day resets current streak while preserving longestStreak
  const overspent = computeStreakTimeline({
    today: '2026-12-09',
    dayRecords: [
      { localDate: '2026-12-07', spendMinor: 10000, hasExpenses: true, finalized: false },
      { localDate: '2026-12-08', spendMinor: 10000, hasExpenses: true, finalized: false },
      { localDate: '2026-12-09', spendMinor: 45000, hasExpenses: true, finalized: false }
    ],
    rule
  })
  assert.equal(overspent.currentStreak, 0)
  assert.equal(overspent.longestStreak, 2)
  assert.equal(overspent.todayStatus, 'over_limit')
  assert.equal(overspent.streakReset, true)
})

function createInMemoryStore() {
  const rules = []
  const transactions = []
  const savingsTransactions = []
  const events = []
  const points = []
  const streakDays = []
  const profiles = []

  const id = () => new mongoose.Types.ObjectId()
  const matchUser = (doc, q) => !q.userId || String(doc.userId) === String(q.userId)
  const wrapLean = rows => ({
    select: () => wrapLean(rows),
    sort: spec => {
      const [[field, dir]] = Object.entries(spec)
      const sorted = [...rows].sort((a, b) => {
        const av = a[field] instanceof Date ? a[field].getTime() : String(a[field] || '')
        const bv = b[field] instanceof Date ? b[field].getTime() : String(b[field] || '')
        return dir < 0 ? (bv > av ? 1 : bv < av ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0)
      })
      return wrapLean(sorted)
    },
    limit: n => wrapLean(rows.slice(0, n)),
    populate: () => wrapLean(rows),
    lean: async () => rows.map(r => ({ ...r }))
  })

  return {
    rules, transactions, savingsTransactions, events, points, streakDays, profiles,
    install(t) {
      t.mock.method(MicroSavingsRule, 'findOne', q => {
        const row = rules.find(r => matchUser(r, q))
        const res = row ? { ...row, toObject: () => ({ ...row }) } : null
        if (!res) return Object.assign(Promise.resolve(null), { lean: async () => null })
        return Object.assign(Promise.resolve(res), { lean: async () => ({ ...row }) })
      })
      t.mock.method(MicroSavingsRule, 'findOneAndUpdate', (q, update, opts = {}) => {
        const exec = async () => {
          let row = rules.find(r => matchUser(r, q))
          if (!row && opts.upsert) {
            row = { _id: id(), currentStreak: 0, longestStreak: 0, totalQualifyingDays: 0, totalStreakSavingsMinor: 0, monthlyAutoSavedMinor: 0, automaticSavingsBalanceMinor: 0, capMonthKey: '', ...(update.$setOnInsert || {}) }
            rules.push(row)
          }
          if (!row) return null
          if (q.$expr) {
            const incAmt = update.$inc?.monthlyAutoSavedMinor || 0
            const andConds = q.$expr.$and || []
            const capLimit = andConds[0]?.$lte?.[1]
            const cashAvailable = andConds[1]?.$gte?.[0]?.$subtract?.[0]?.$subtract?.[0]
            const floorLimit = andConds[1]?.$gte?.[1]
            if (row.monthlyAutoSavedMinor + incAmt > capLimit) return null
            if ((cashAvailable - row.automaticSavingsBalanceMinor) - incAmt < floorLimit) return null
          }
          if (update.$set) {
            for (const [key, value] of Object.entries(update.$set)) {
              const path = key.split('.')
              let target = row
              for (const part of path.slice(0, -1)) target = target[part] ||= {}
              if (path[0] === 'activeChallenge' && path.length === 1 && value && !value._id) value._id = id()
              target[path.at(-1)] = value
            }
          }
          if (update.$inc) {
            for (const [k, v] of Object.entries(update.$inc)) row[k] = (row[k] || 0) + v
          }
          return { ...row, toObject: () => ({ ...row }) }
        }
        const promise = exec()
        return Object.assign(promise, { lean: () => promise })
      })
      t.mock.method(MicroSavingsRule, 'updateOne', async (q, update) => {
        const row = rules.find(r => matchUser(r, q))
        if (!row) return { modifiedCount: 0 }
        if (update.$set) Object.assign(row, update.$set)
        if (update.$inc) for (const [k, v] of Object.entries(update.$inc)) row[k] = (row[k] || 0) + v
        return { modifiedCount: 1 }
      })
      t.mock.method(Profile, 'findOne', q => {
        const row = profiles.find(p => (!q.$or || q.$or.some(cond => (cond.userId && String(p.userId) === String(cond.userId)) || (cond.email && p.email === cond.email))))
        return { select: () => ({ lean: async () => (row ? { ...row } : null) }), lean: async () => (row ? { ...row } : null) }
      })
      t.mock.method(Transaction, 'find', q => {
        const rows = transactions.filter(tx => {
          if (!matchUser(tx, q)) return false
          if (q.type && tx.type !== q.type) return false
          if (q.category?.$ne && tx.category === q.category.$ne) return false
          if (q.transactionDate?.$lte && new Date(tx.transactionDate) > q.transactionDate.$lte) return false
          if (q.$or && !(tx.paymentStatus === 'paid' || tx.paymentStatus == null)) return false
          return true
        })
        return wrapLean(rows)
      })
      t.mock.method(transactionRepository, 'aggregate', async pipeline => {
        const match = pipeline[0]?.$match || {}
        const rows = transactions.filter(tx => matchUser(tx, match) && (tx.paymentStatus === 'paid' || tx.paymentStatus == null))
        const grouped = new Map()
        for (const row of rows) grouped.set(row.type, (grouped.get(row.type) || 0) + row.amountMinor)
        return [...grouped.entries()].map(([_id, totalMinor]) => ({ _id, totalMinor }))
      })
      t.mock.method(StreakDay, 'find', q => {
        const rows = streakDays.filter(d => matchUser(d, q) && (!q.localDate?.$lte || d.localDate <= q.localDate.$lte))
        return wrapLean(rows)
      })
      t.mock.method(StreakDay, 'findOneAndUpdate', async (q, update, opts = {}) => {
        let row = streakDays.find(d => matchUser(d, q) && d.localDate === q.localDate)
        if (!row && opts.upsert) {
          row = { _id: id(), userId: q.userId, localDate: q.localDate, spendMinor: 0, thresholdMinor: 0, finalized: false, hasExpenses: false, qualified: false, eligibleSavingsMinor: 0, savingsDepositedMinor: 0, savingsStatus: 'none', skipReason: '', streakCountOnDay: 0 }
          streakDays.push(row)
        }
        if (row && update.$set) Object.assign(row, update.$set)
        return row
      })
      t.mock.method(StreakDay, 'bulkWrite', async ops => {
        for (const op of ops) {
          const { filter, update, upsert } = op.updateOne
          let row = streakDays.find(d => matchUser(d, filter) && d.localDate === filter.localDate)
          if (!row && upsert) {
            row = { _id: id(), userId: filter.userId, localDate: filter.localDate }
            streakDays.push(row)
          }
          if (row && update.$set) Object.assign(row, update.$set)
        }
      })
      t.mock.method(SavingsTransaction, 'find', q => {
        const rows = savingsTransactions.filter(s => {
          if (!matchUser(s, q)) return false
          if (q.source && typeof q.source === 'string' && s.source !== q.source) return false
          if (q.source?.$in && !q.source.$in.includes(s.source)) return false
          if (q.linkedTransactionId && String(s.linkedTransactionId) !== String(q.linkedTransactionId)) return false
          if (q.reversed?.$ne === true && s.reversed === true) return false
          return true
        })
        return wrapLean(rows)
      })
      t.mock.method(SavingsTransaction, 'findOne', q => {
        const row = savingsTransactions.find(s => {
          if (!matchUser(s, q)) return false
          if (q.idempotencyKey && s.idempotencyKey !== q.idempotencyKey) return false
          if (q.source && s.source !== q.source) return false
          if (q.localDate && s.localDate !== q.localDate) return false
          if (q.reversed?.$ne === true && s.reversed === true) return false
          return true
        })
        return Object.assign(Promise.resolve(row || null), { lean: async () => (row ? { ...row } : null) })
      })
      t.mock.method(SavingsTransaction, 'exists', async q => {
        return Boolean(savingsTransactions.find(s => matchUser(s, q) && (!q.idempotencyKey || s.idempotencyKey === q.idempotencyKey)))
      })
      t.mock.method(SavingsTransaction, 'countDocuments', async q => {
        return savingsTransactions.filter(s => matchUser(s, q) && (!q.source || s.source === q.source) && (!q.localDate || s.localDate === q.localDate)).length
      })
      t.mock.method(SavingsTransaction, 'create', async doc => {
        if (doc.idempotencyKey && savingsTransactions.some(s => String(s.userId) === String(doc.userId) && s.idempotencyKey === doc.idempotencyKey)) {
          throw Object.assign(new Error('Duplicate key'), { code: 11000 })
        }
        if (doc.source === 'streak_reward' && !doc.reversed && doc.localDate && savingsTransactions.some(s => String(s.userId) === String(doc.userId) && s.source === 'streak_reward' && !s.reversed && s.localDate === doc.localDate)) {
          throw Object.assign(new Error('Duplicate daily streak reward'), { code: 11000 })
        }
        const saved = { _id: id(), reversed: false, bucket: 'General Savings', localDate: '', createdAt: new Date(), ...doc }
        savingsTransactions.push(saved)
        return saved
      })
      t.mock.method(SavingsTransaction, 'updateOne', async (q, update) => {
        const row = savingsTransactions.find(s => String(s._id) === String(q._id) && (!q.reversed?.$ne || s.reversed !== true))
        if (!row) return { modifiedCount: 0 }
        if (update.$set) Object.assign(row, update.$set)
        return { modifiedCount: 1 }
      })
      t.mock.method(SavingsTransaction, 'aggregate', async pipeline => {
        const match = pipeline[0]?.$match || {}
        const rows = savingsTransactions.filter(s => matchUser(s, match))
        const group = pipeline[1]?.$group || {}
        const amt = s => (s.amountMinor ?? Math.round((s.amount || 0) * 100))
        if (group._id === null && group.autoDepositsMinor) {
          return [{
            _id: null,
            autoDepositsMinor: rows.filter(s => s.type === 'deposit' && ['round_up', 'streak_reward'].includes(s.source)).reduce((a, b) => a + amt(b), 0),
            autoWithdrawalsMinor: rows.filter(s => s.type === 'withdrawal' && s.source === 'adjustment').reduce((a, b) => a + amt(b), 0),
            monthlyActiveAutoMinor: rows.filter(s => s.type === 'deposit' && ['round_up', 'streak_reward'].includes(s.source) && !s.reversed && s.monthKey === group.monthlyActiveAutoMinor.$sum.$cond[0].$and[2].$eq[1]).reduce((a, b) => a + amt(b), 0),
            streakActiveMinor: rows.filter(s => s.type === 'deposit' && s.source === 'streak_reward' && !s.reversed).reduce((a, b) => a + amt(b), 0)
          }]
        }
        if (group._id === null) {
          return [{
            _id: null,
            depositsMinor: rows.filter(s => s.type === 'deposit').reduce((a, b) => a + amt(b), 0),
            withdrawalsMinor: rows.filter(s => s.type === 'withdrawal').reduce((a, b) => a + amt(b), 0),
            manualDepositsMinor: rows.filter(s => s.type === 'deposit' && (s.source || 'manual') === 'manual').reduce((a, b) => a + amt(b), 0),
            manualWithdrawalsMinor: rows.filter(s => s.type === 'withdrawal' && (s.source || 'manual') === 'manual').reduce((a, b) => a + amt(b), 0),
            streakActiveMinor: rows.filter(s => s.type === 'deposit' && s.source === 'streak_reward' && !s.reversed).reduce((a, b) => a + amt(b), 0),
            roundUpActiveMinor: rows.filter(s => s.type === 'deposit' && s.source === 'round_up' && !s.reversed).reduce((a, b) => a + amt(b), 0)
          }]
        }
        const byBucket = new Map()
        for (const s of rows) {
          const b = s.bucket || 'General Savings'
          const cur = byBucket.get(b) || { _id: b, depositsMinor: 0, withdrawalsMinor: 0, streakMinor: 0, roundUpMinor: 0, manualMinor: 0 }
          const a = amt(s)
          if (s.type === 'deposit') {
            cur.depositsMinor += a
            if (s.source === 'streak_reward' && !s.reversed) cur.streakMinor += a
            if (s.source === 'round_up' && !s.reversed) cur.roundUpMinor += a
            if ((s.source || 'manual') === 'manual') cur.manualMinor += a
          } else {
            cur.withdrawalsMinor += a
          }
          byBucket.set(b, cur)
        }
        return [...byBucket.values()]
      })
      t.mock.method(MicroSavingsEvent, 'findOne', q => {
        const row = events.find(e => matchUser(e, q) && e.idempotencyKey === q.idempotencyKey)
        return Object.assign(Promise.resolve(row || null), { lean: async () => (row ? { ...row } : null) })
      })
      t.mock.method(MicroSavingsEvent, 'find', q => wrapLean(events.filter(e => matchUser(e, q))))
      t.mock.method(MicroSavingsEvent, 'countDocuments', async q => {
        return events.filter(e => matchUser(e, q) && (!q.eventType || e.eventType === q.eventType) && (!q.localDate || e.localDate === q.localDate)).length
      })
      t.mock.method(MicroSavingsEvent, 'create', async doc => {
        if (events.some(e => String(e.userId) === String(doc.userId) && e.idempotencyKey === doc.idempotencyKey)) {
          throw Object.assign(new Error('Duplicate event'), { code: 11000 })
        }
        const saved = { _id: id(), createdAt: new Date(), ...doc }
        events.push(saved)
        return saved
      })
      t.mock.method(SproutPointEvent, 'find', q => {
        const rows = points.filter(event => matchUser(event, q) && (!q.eventType || (q.eventType.$in ? q.eventType.$in.includes(event.eventType) : event.eventType === q.eventType)) && (!q.points?.$gt || event.points > q.points.$gt))
        return wrapLean(rows)
      })
      t.mock.method(SproutPointEvent, 'findOne', q => {
        const row = points.find(event => matchUser(event, q) && event.eventKey === q.eventKey)
        return Object.assign(Promise.resolve(row || null), { lean: async () => row ? { ...row } : null })
      })
      t.mock.method(SproutPointEvent, 'aggregate', async () => [{ _id: null, total: points.reduce((sum, event) => sum + event.points, 0) }])
      t.mock.method(SproutPointEvent, 'create', async doc => {
        if (points.some(event => String(event.userId) === String(doc.userId) && event.eventKey === doc.eventKey)) {
          throw Object.assign(new Error('Duplicate point event'), { code: 11000 })
        }
        const saved = { _id: id(), createdAt: new Date(), ...doc }
        points.push(saved)
        return saved
      })
    }
  }
}

test('end-to-end streak lifecycle: aggregation, duplicate prevention, edit/delete recalculation, persistence, and balance check', async t => {
  const store = createInMemoryStore()
  store.install(t)

  const userId = new mongoose.Types.ObjectId().toString()
  const email = 'student@example.com'
  const now = new Date('2026-12-09T12:00:00.000Z')
  store.profiles.push({ userId, email, allowance: 15500, stipend: 0, fixedBills: 3100, savingsGoal: 0, openingBalance: 5000 })

  // Enable streak rewards (80% of ₹400 daily safe-to-spend = ₹320/day, max ₹50/day into Short-Term Savings)
  await microSavingsService.updateRules(userId, {
    streakRewardsEnabled: true,
    limitMode: 'safe_to_spend_percent',
    thresholdPercent: 80,
    streakReward: 50,
    monthlyCap: 1000,
    cashSafetyFloor: 500,
    savingsBucket: 'Short-Term Savings',
    timezone: 'Asia/Kolkata'
  }, email)

  // Day 1 (2026-12-07): ₹200 expense -> Streak = 1, saves ₹50
  const tx1 = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Food', amountMinor: 20000, transactionDate: new Date('2026-12-07T10:00:00.000Z'), paymentStatus: 'paid' }
  store.transactions.push(tx1)
  await microSavingsService.onTransactionCreated(userId, email, tx1, now)
  let status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.totalQualifyingDays, 1)
  assert.equal(status.streak.totalStreakSavings, 50)
  assert.equal(status.bucketSummary.balance, 50)

  // Day 2 (2026-12-08): multiple expenses ₹150 + ₹140 = ₹290 <= ₹320 -> Streak = 2, surplus ₹30 -> saves ₹30
  const tx2a = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Food', amountMinor: 15000, transactionDate: new Date('2026-12-08T08:00:00.000Z'), paymentStatus: 'paid' }
  const tx2b = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Transport', amountMinor: 14000, transactionDate: new Date('2026-12-08T14:00:00.000Z'), paymentStatus: 'paid' }
  store.transactions.push(tx2a, tx2b)
  await microSavingsService.onTransactionCreated(userId, email, tx2a, now)
  await microSavingsService.onTransactionCreated(userId, email, tx2b, now)
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.current, 2)
  assert.equal(status.streak.totalStreakSavings, 80)

  // Day 3 (2026-12-09): explicitly finalize today as ₹0 spent -> Streak = 3, saves ₹50 (total ₹130)
  status = await microSavingsService.finalizeDay(userId, email, '2026-12-09', now)
  assert.equal(status.streak.current, 3)
  assert.equal(status.streak.longest, 3)
  assert.equal(status.streak.totalStreakSavings, 130)

  // Same day processed twice + simultaneous calls -> NO duplicate streak or savings
  await Promise.all([
    microSavingsService.finalizeDay(userId, email, '2026-12-09', now),
    microSavingsService.getStatus(userId, email, now),
    microSavingsService.getStatus(userId, email, now)
  ])
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.current, 3)
  assert.equal(status.streak.totalStreakSavings, 130)
  assert.equal(store.savingsTransactions.filter(s => s.source === 'streak_reward' && !s.reversed).length, 3)

  // Edit Day 2 expense up so Day 2 exceeds ₹320 (₹150 + ₹250 = ₹400 > ₹320) -> Day 2 disqualified, Day 2 ₹30 reversed, current streak resets to 1 (Day 3 only)
  const prev2b = { ...tx2b }
  tx2b.amountMinor = 25000
  await microSavingsService.reconcileExpense(userId, email, tx2b, prev2b, now)
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.current, 1)
  assert.equal(status.streak.longest, 1)
  assert.equal(status.streak.totalStreakSavings, 100)

  // Delete that expensive Day 2 item -> Day 2 only has ₹150 (surplus ₹170 -> capped at ₹50), streak restored to 3!
  store.transactions.splice(store.transactions.indexOf(tx2b), 1)
  await microSavingsService.reconcileExpense(userId, email, { ...tx2b, type: 'income' }, tx2b, now)
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.current, 3)
  assert.equal(status.streak.longest, 3)
  assert.equal(status.streak.totalStreakSavings, 150)

  // Insufficient balance check: drain balance so available < safety floor and log Day 0 (2026-12-06)
  store.profiles[0].openingBalance = 0
  const tx0 = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Food', amountMinor: 10000, transactionDate: new Date('2026-12-06T10:00:00.000Z'), paymentStatus: 'paid' }
  store.transactions.push(tx0)
  await microSavingsService.onTransactionCreated(userId, email, tx0, now)
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.streak.current, 4)
  // No invalid savings contribution added for 2026-12-06
  const day0 = status.streak.history.find(h => h.localDate === '2026-12-06')
  assert.equal(day0.qualified, true)
  assert.equal(day0.savingsDeposited, 0)
  assert.equal(day0.savingsStatus, 'skipped')
  assert.equal(day0.skipReason, 'insufficient_balance')

  // Deleting the only expense on an unfinalized day (2026-12-08) must NOT leave it qualified as ₹0
  store.profiles[0].openingBalance = 5000
  store.transactions.splice(store.transactions.indexOf(tx2a), 1)
  await microSavingsService.reconcileExpense(userId, email, { ...tx2a, type: 'income' }, tx2a, now)
  status = await microSavingsService.getStatus(userId, email, now)
  const day2 = status.streak.history.find(h => h.localDate === '2026-12-08')
  assert.equal(day2.qualified, false)
  assert.equal(day2.status, 'missed')
  // Current streak is now 1 (2026-12-09 only, since 2026-12-08 is unfinalized/missed)
  assert.equal(status.streak.current, 1)
  // Reloading status persists exact same state without altering savings
  const reloaded = await microSavingsService.getStatus(userId, email, now)
  assert.equal(reloaded.streak.current, 1)
  assert.equal(reloaded.streak.totalStreakSavings, status.streak.totalStreakSavings)
})

test('challenge awards verified points once, completes its goal, and keeps SP outside the savings balance', async t => {
  const store = createInMemoryStore()
  store.install(t)
  const userId = new mongoose.Types.ObjectId().toString()
  const email = 'challenge@example.com'
  store.profiles.push({ userId, email, allowance: 15500, stipend: 0, fixedBills: 3100, savingsGoal: 0, openingBalance: 5000 })

  let status = await microSavingsService.saveChallenge(userId, {
    goalName: 'New headphones',
    rewardName: 'Movie night with friends',
    durationDays: 7,
    difficulty: 'balanced',
    roundUpsEnabled: false,
    lowSpendingEnabled: true,
    dailyProgressEnabled: true
  }, email, new Date('2026-12-01T12:00:00.000Z'))

  assert.equal(status.challenge.goalName, 'New headphones')
  assert.equal(status.challenge.thresholdPercent, 80)
  assert.equal(status.challenge.progressPercent, 0)

  for (let day = 1; day <= 7; day += 1) {
    const date = `2026-12-0${day}`
    status = await microSavingsService.finalizeDay(userId, email, date, new Date(`${date}T12:00:00.000Z`))
  }
  assert.equal(status.challenge.status, 'completed')
  assert.equal(status.challenge.completedDays, 7)
  assert.equal(status.points.total, 140) // 7 daily awards + 3-day and 7-day bonuses
  assert.equal(status.savingsBalance, 0)
  assert.equal(status.points.badges.find(badge => badge.id === 'consistent-saver').unlocked, true)

  status = await microSavingsService.finalizeDay(userId, email, '2026-12-07', new Date('2026-12-07T12:00:00.000Z'))
  assert.equal(status.points.total, 140)
})

test('changing a verified expense reverses stale points and prevents backfilling a deleted no-spend day', async t => {
  const store = createInMemoryStore()
  store.install(t)
  const userId = new mongoose.Types.ObjectId().toString()
  const email = 'integrity@example.com'
  store.profiles.push({ userId, email, allowance: 15500, stipend: 0, fixedBills: 3100, savingsGoal: 0, openingBalance: 5000 })
  const now = new Date('2026-12-09T12:00:00.000Z')
  await microSavingsService.saveChallenge(userId, {
    goalName: 'Books & courses', durationDays: 7, difficulty: 'balanced',
    roundUpsEnabled: false, lowSpendingEnabled: true, dailyProgressEnabled: true
  }, email, now)
  const transaction = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Books', amountMinor: 20000, transactionDate: new Date('2026-12-09T10:00:00.000Z'), paymentStatus: 'paid' }
  store.transactions.push(transaction)
  await microSavingsService.onTransactionCreated(userId, email, transaction, now)
  let status = await microSavingsService.finalizeDay(userId, email, '2026-12-09', now)
  assert.equal(status.points.total, 10)

  const previous = { ...transaction }
  transaction.amountMinor = 50000
  await microSavingsService.reconcileExpense(userId, email, transaction, previous, now)
  status = await microSavingsService.getStatus(userId, email, now)
  assert.equal(status.points.total, 0)
  assert.ok(status.points.activity.some(event => event.eventType === 'reversal' && event.points === -10))

  store.transactions.splice(store.transactions.indexOf(transaction), 1)
  await microSavingsService.reconcileExpense(userId, email, { ...transaction, type: 'income' }, transaction, now)
  await assert.rejects(
    microSavingsService.finalizeDay(userId, email, '2026-12-09', new Date('2026-12-10T12:00:00.000Z')),
    /Past no-spend days can’t be confirmed later/
  )
})

test('a completed 30-day challenge earns its one-time bonus and reopens if a verified day changes', async t => {
  const store = createInMemoryStore()
  store.install(t)
  const userId = new mongoose.Types.ObjectId().toString()
  const email = 'thirty-day@example.com'
  store.profiles.push({ userId, email, allowance: 15500, stipend: 0, fixedBills: 3100, savingsGoal: 0, openingBalance: 5000 })
  let status = await microSavingsService.saveChallenge(userId, {
    goalName: 'Emergency savings', durationDays: 30, difficulty: 'balanced',
    roundUpsEnabled: false, lowSpendingEnabled: true, dailyProgressEnabled: true
  }, email, new Date('2026-12-01T12:00:00.000Z'))

  for (let day = 1; day <= 30; day += 1) {
    const date = `2026-12-${String(day).padStart(2, '0')}`
    status = await microSavingsService.finalizeDay(userId, email, date, new Date(`${date}T12:00:00.000Z`))
  }
  assert.equal(status.challenge.status, 'completed')
  assert.equal(status.points.total, 920) // daily points, four streak bonuses, and 300 SP challenge bonus
  assert.equal(status.points.badges.find(badge => badge.id === 'savings-champion').unlocked, true)

  const transaction = { _id: new mongoose.Types.ObjectId(), userId, type: 'expense', category: 'Food', amountMinor: 100, transactionDate: new Date('2026-12-01T10:00:00.000Z'), paymentStatus: 'paid' }
  store.transactions.push(transaction)
  await microSavingsService.onTransactionCreated(userId, email, transaction, new Date('2026-12-30T12:00:00.000Z'))
  status = await microSavingsService.getStatus(userId, email, new Date('2026-12-30T12:00:00.000Z'))
  assert.equal(status.challenge.status, 'active')
  assert.equal(status.challenge.completedDays, 29)
  assert.equal(status.points.total, 610)
})
