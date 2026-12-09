import mongoose from 'mongoose'
import { MicroSavingsEvent } from '../models/MicroSavingsEvent.js'
import { MicroSavingsRule } from '../models/MicroSavingsRule.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { Transaction } from '../models/Transaction.js'
import { Profile } from '../models/Profile.js'
import { transactionRepository } from '../repositories/transaction.repository.js'
import { advanceLowSpendStreak, calculateRoundUpMinor, getAutomaticSavingsSkipReason, isPaidExpense, localDateKey, localMonthKey, nextLocalDate } from './micro-savings-core.js'

const defaults = { roundUpsEnabled: false, roundUpIncrement: 10, streakRewardsEnabled: false, dailySpendLimit: 500, streakDays: 7, streakReward: 50, monthlyCap: 1000, cashSafetyFloor: 500, timezone: 'Asia/Kolkata' }
const minor = amount => Math.round(Number(amount || 0) * 100)
const previousLocalDate = key => {
  const date = new Date(`${key}T12:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

async function getRule(userId) {
  try {
    return await MicroSavingsRule.findOneAndUpdate({ userId }, { $setOnInsert: { userId, ...defaults } }, { new: true, upsert: true, setDefaultsOnInsert: true })
  } catch (error) {
    if (error.code === 11000) return MicroSavingsRule.findOne({ userId })
    throw error
  }
}

async function savingsTotals(userId) {
  const [totals = {}] = await SavingsTransaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $group: {
      _id: null,
      depositsMinor: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }, 0] } },
      withdrawalsMinor: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }, 0] } },
      manualDepositsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $in: [{ $ifNull: ['$source', 'manual'] }, ['manual']] }] }, { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }, 0] } },
      manualWithdrawalsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'withdrawal'] }, { $in: [{ $ifNull: ['$source', 'manual'] }, ['manual']] }] }, { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }, 0] } }
    } }
  ])
  return { balanceMinor: totals.depositsMinor - totals.withdrawalsMinor, manualBalanceMinor: totals.manualDepositsMinor - totals.manualWithdrawalsMinor }
}

async function availableCashMinor(userId, email) {
  const objectId = new mongoose.Types.ObjectId(userId)
  const paid = { $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }
  const [totals = {}, profile] = await Promise.all([
    transactionRepository.aggregate([
      { $match: { userId: objectId, ...paid } },
      { $group: { _id: '$type', totalMinor: { $sum: '$amountMinor' } } }
    ]).then(rows => Object.fromEntries(rows.map(row => [row._id, row.totalMinor]))),
    Profile.findOne({ $or: [{ userId: objectId }, { email }] }).select('openingBalance').lean()
  ])
  return minor(profile?.openingBalance) + (totals.income || 0) - (totals.expense || 0)
}

async function saveEvent(event) {
  try { return await MicroSavingsEvent.create(event) }
  catch (error) {
    if (error.code === 11000) return MicroSavingsEvent.findOne({ userId: event.userId, idempotencyKey: event.idempotencyKey })
    throw error
  }
}

async function recordReversalEvent(userId, source, amountMinor, linkedTransactionId, ledgerKey) {
  const reversal = await SavingsTransaction.findOne({ userId, idempotencyKey: ledgerKey }).lean()
  if (!reversal) return
  const localDate = localDateKey(new Date(), 'UTC')
  await saveEvent({
    userId,
    eventType: source === 'streak_reward' ? 'streak_reward' : 'round_up',
    outcome: 'reversed', amountMinor, linkedTransactionId: linkedTransactionId || null,
    savingsTransactionId: reversal._id, localDate, monthKey: localDate.slice(0, 7),
    idempotencyKey: `reversal_event:${ledgerKey}`
  })
}

async function createAutomaticDeposit({ userId, email, rule, eventType, amountMinor, linkedTransactionId = null, localDate, idempotencyKey }) {
  const priorEvent = await MicroSavingsEvent.findOne({ userId, idempotencyKey }).lean()
  if (priorEvent) return { outcome: priorEvent.outcome, reason: priorEvent.reason, amountMinor: priorEvent.amountMinor, savingsTransactionId: priorEvent.savingsTransactionId }
  const existing = await SavingsTransaction.findOne({ userId, idempotencyKey, reversed: { $ne: true } })
  if (existing) {
    await saveEvent({ userId, eventType, outcome: 'deposited', amountMinor: existing.amountMinor ?? minor(existing.amount), linkedTransactionId, savingsTransactionId: existing._id, localDate, monthKey: localMonthKey(new Date(), rule.timezone), idempotencyKey })
    return { outcome: 'deposited', amountMinor: existing.amountMinor ?? minor(existing.amount), savingsTransactionId: existing._id }
  }

  const monthKey = localMonthKey(new Date(), rule.timezone)
  let currentRule = await MicroSavingsRule.findOne({ userId }).lean()
  if (!currentRule) currentRule = await getRule(userId)
  if (currentRule.capMonthKey !== monthKey) {
    await MicroSavingsRule.updateOne({ userId, capMonthKey: { $ne: monthKey } }, { $set: { capMonthKey: monthKey, monthlyAutoSavedMinor: 0 } })
    currentRule = { ...currentRule, capMonthKey: monthKey, monthlyAutoSavedMinor: 0 }
  }
  const capMinor = minor(rule.monthlyCap)
  const cashFloorMinor = minor(rule.cashSafetyFloor)
  const cash = await availableCashMinor(userId, email)
  const savings = await savingsTotals(userId)
  const amount = amountMinor
  let skipReason = getAutomaticSavingsSkipReason({ amountMinor: amount, monthlyCapMinor: capMinor, monthlySavedMinor: currentRule.monthlyAutoSavedMinor || 0, cashBalanceMinor: cash, manualSavingsMinor: savings.manualBalanceMinor, automaticSavingsMinor: Number(currentRule.automaticSavingsBalanceMinor || 0), safetyFloorMinor: cashFloorMinor })

  if (skipReason) {
    await saveEvent({ userId, eventType, outcome: 'skipped', amountMinor: amount, reason: skipReason, linkedTransactionId, localDate, monthKey, idempotencyKey })
    return { outcome: 'skipped', reason: skipReason, amountMinor: amount }
  }

  const reserved = await MicroSavingsRule.findOneAndUpdate({
    userId,
    capMonthKey: monthKey,
    $expr: {
      $and: [
        { $lte: [{ $add: ['$monthlyAutoSavedMinor', amount] }, capMinor] },
        { $gte: [{ $subtract: [{ $subtract: [cash - savings.manualBalanceMinor, '$automaticSavingsBalanceMinor'] }, amount] }, cashFloorMinor] }
      ]
    }
  }, { $inc: { monthlyAutoSavedMinor: amount, automaticSavingsBalanceMinor: amount } }, { new: true })

  if (!reserved) {
    const refreshed = await MicroSavingsRule.findOne({ userId }).lean()
    skipReason = (refreshed?.monthlyAutoSavedMinor || 0) + amount > capMinor ? 'monthly_cap' : 'cash_safety_floor'
    await saveEvent({ userId, eventType, outcome: 'skipped', amountMinor: amount, reason: skipReason, linkedTransactionId, localDate, monthKey, idempotencyKey })
    return { outcome: 'skipped', reason: skipReason, amountMinor: amount }
  }

  let saving
  try {
    saving = await SavingsTransaction.create({
      userId, type: 'deposit', amount: amount / 100, amountMinor: amount, source: eventType,
      linkedTransactionId, idempotencyKey, monthKey,
      note: eventType === 'round_up' ? 'Automatic expense round-up' : 'Low-spend streak reward'
    })
  } catch (error) {
    await MicroSavingsRule.updateOne({ userId, capMonthKey: monthKey }, { $inc: { monthlyAutoSavedMinor: -amount, automaticSavingsBalanceMinor: -amount } })
    if (error.code === 11000) {
      const duplicate = await SavingsTransaction.findOne({ userId, idempotencyKey })
      if (duplicate) {
        if (duplicate.reversed) return { outcome: 'duplicate' }
        await saveEvent({ userId, eventType, outcome: 'deposited', amountMinor: duplicate.amountMinor ?? minor(duplicate.amount), linkedTransactionId, savingsTransactionId: duplicate._id, localDate, monthKey, idempotencyKey })
        return { outcome: 'deposited', amountMinor: duplicate.amountMinor ?? minor(duplicate.amount), savingsTransactionId: duplicate._id }
      }
      return { outcome: 'duplicate' }
    }
    throw error
  }
  await saveEvent({ userId, eventType, outcome: 'deposited', amountMinor: amount, linkedTransactionId, savingsTransactionId: saving._id, localDate, monthKey, idempotencyKey })
  return { outcome: 'deposited', amountMinor: amount, savingsTransactionId: saving._id }
}

async function roundUpExpense(userId, email, rule, transaction) {
  if (!rule.roundUpsEnabled || !isPaidExpense(transaction)) return null
  const amountMinor = calculateRoundUpMinor(transaction.amountMinor, rule.roundUpIncrement)
  const localDate = localDateKey(new Date(transaction.transactionDate), rule.timezone)
  const idempotencyKey = `round_up:${transaction._id}:${transaction.__v || 0}:${new Date(transaction.updatedAt || transaction.createdAt).getTime()}:${transaction.amountMinor}:${rule.roundUpIncrement}`
  if (!amountMinor) {
    return { outcome: 'skipped', reason: 'no_round_up', amountMinor: 0 }
  }
  return createAutomaticDeposit({ userId, email, rule, eventType: 'round_up', amountMinor, linkedTransactionId: transaction._id, localDate, idempotencyKey })
}

async function reverseRoundUps(userId, transactionId, activeSavingRows) {
  for (const saving of activeSavingRows) {
    const idempotencyKey = `round_up_reversal:${saving._id}`
    const alreadyReversed = await SavingsTransaction.exists({ userId, idempotencyKey })
    if (alreadyReversed) {
      const marked = await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
      if (marked.modifiedCount) await MicroSavingsRule.updateOne({ userId }, { $inc: { automaticSavingsBalanceMinor: -(saving.amountMinor ?? minor(saving.amount)) } })
      await recordReversalEvent(userId, 'round_up', saving.amountMinor ?? minor(saving.amount), transactionId, idempotencyKey)
      continue
    }
    const amountMinor = saving.amountMinor ?? minor(saving.amount)
    try {
      const reversal = await SavingsTransaction.create({ userId, type: 'withdrawal', amount: amountMinor / 100, amountMinor, source: 'adjustment', linkedTransactionId: transactionId, idempotencyKey, monthKey: saving.monthKey || '' , note: 'Round-up reversed after expense change' })
      const marked = await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
      if (marked.modifiedCount) await MicroSavingsRule.updateOne({ userId }, { $inc: { automaticSavingsBalanceMinor: -amountMinor } })
      await recordReversalEvent(userId, 'round_up', amountMinor, transactionId, idempotencyKey)
    } catch (error) {
      if (error.code === 11000) {
        const marked = await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
        if (marked.modifiedCount) await MicroSavingsRule.updateOne({ userId }, { $inc: { automaticSavingsBalanceMinor: -(saving.amountMinor ?? minor(saving.amount)) } })
        await recordReversalEvent(userId, 'round_up', saving.amountMinor ?? minor(saving.amount), transactionId, idempotencyKey)
      } else throw error
    }
  }
}

async function reverseStreakReward(userId, saving) {
  const ledgerKey = `streak_reward_reversal:${saving._id}`
  const existing = await SavingsTransaction.exists({ userId, idempotencyKey: ledgerKey })
  const amountMinor = saving.amountMinor ?? minor(saving.amount)
  if (!existing) {
    try {
      await SavingsTransaction.create({ userId, type: 'withdrawal', amount: amountMinor / 100, amountMinor, source: 'adjustment', idempotencyKey: ledgerKey, monthKey: saving.monthKey || '', note: 'Streak reward reversed after expense change' })
    } catch (error) { if (error.code !== 11000) throw error }
  }
  const marked = await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
  if (marked.modifiedCount) await MicroSavingsRule.updateOne({ userId }, { $inc: { automaticSavingsBalanceMinor: -amountMinor } })
  await recordReversalEvent(userId, 'streak_reward', amountMinor, null, ledgerKey)
}

async function localExpenseTotals(userId, timeZone, startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00.000Z`)
  start.setUTCDate(start.getUTCDate() - 1)
  const end = new Date(`${endDate}T23:59:59.999Z`)
  end.setUTCDate(end.getUTCDate() + 1)
  const transactions = await Transaction.find({ userId, type: 'expense', category: { $ne: 'Savings' }, transactionDate: { $gte: start, $lte: end }, $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }).select('amountMinor transactionDate').lean()
  const totals = new Map()
  for (const transaction of transactions) {
    const date = localDateKey(new Date(transaction.transactionDate), timeZone)
    totals.set(date, (totals.get(date) || 0) + transaction.amountMinor)
  }
  return totals
}

async function reconcileStreakHistory(userId, email, rule, transactions = []) {
  if (!rule.streakRewardsEnabled || !rule.lastEvaluatedLocalDate) return
  const affectedDates = new Set(transactions.filter(item => item?.type === 'expense').map(item => localDateKey(new Date(item.transactionDate), rule.timezone)).filter(date => date <= rule.lastEvaluatedLocalDate))
  if (!affectedDates.size) return
  const rewards = await SavingsTransaction.find({ userId, source: 'streak_reward', reversed: { $ne: true } }).lean()
  for (const reward of rewards) {
    const [, start, milestone] = String(reward.idempotencyKey || '').match(/^streak_reward:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/) || []
    if (!start || !milestone || ![...affectedDates].some(date => date >= start && date <= milestone)) continue
    let expected = start
    for (let day = 1; day < rule.streakDays; day += 1) expected = nextLocalDate(expected)
    const totals = await localExpenseTotals(userId, rule.timezone, start, milestone)
    let date = start
    let stillQualifies = true
    for (let day = 0; day < rule.streakDays && date <= milestone; day += 1) {
      if ((totals.get(date) || 0) > minor(rule.dailySpendLimit)) stillQualifies = false
      date = nextLocalDate(date)
    }
    if (!stillQualifies || expected !== milestone || date <= milestone) await reverseStreakReward(userId, reward)
  }

  const cutoff = previousLocalDate(new Date(Date.now() - 370 * 86400000).toISOString().slice(0, 10))
  const totals = await localExpenseTotals(userId, rule.timezone, cutoff, rule.lastEvaluatedLocalDate)
  let cursor = rule.lastEvaluatedLocalDate
  let currentStreak = 0
  let streakStartLocalDate = ''
  while (cursor >= cutoff && currentStreak < 90) {
    if ((totals.get(cursor) || 0) > minor(rule.dailySpendLimit)) break
    currentStreak += 1
    streakStartLocalDate = cursor
    cursor = previousLocalDate(cursor)
  }
  const hasRewardForCurrentStreak = streakStartLocalDate && await SavingsTransaction.exists({ userId, source: 'streak_reward', idempotencyKey: { $regex: `^streak_reward:${streakStartLocalDate}:` } })
  await MicroSavingsRule.updateOne({ userId }, { $set: {
    currentStreak,
    streakStartLocalDate,
    lastRewardedStreakStart: hasRewardForCurrentStreak ? streakStartLocalDate : (rule.lastRewardedStreakStart === streakStartLocalDate ? rule.lastRewardedStreakStart : '')
  } })
}

async function reconcileExpense(userId, email, transaction, previous = null) {
  const rule = await getRule(userId)
  const oldRows = await SavingsTransaction.find({ userId, linkedTransactionId: transaction._id, source: 'round_up', reversed: { $ne: true } }).lean()
  const targetMinor = rule.roundUpsEnabled && isPaidExpense(transaction) ? calculateRoundUpMinor(transaction.amountMinor, rule.roundUpIncrement) : 0
  const keep = targetMinor ? oldRows.find(row => (row.amountMinor ?? minor(row.amount)) === targetMinor) : null
  const staleRows = oldRows.filter(row => !keep || String(row._id) !== String(keep._id))
  if (staleRows.length) await reverseRoundUps(userId, transaction._id, staleRows)
  const roundUp = targetMinor && !keep ? await roundUpExpense(userId, email, rule, transaction) : null
  if (previous) await reconcileStreakHistory(userId, email, rule, [previous, transaction])
  return roundUp
}

async function evaluateStreak(userId, email, rule, now = new Date()) {
  if (!rule.streakRewardsEnabled) return []
  const rewards = []
  const today = localDateKey(now, rule.timezone)
  const yesterday = previousLocalDate(today)
  if (!rule.lastEvaluatedLocalDate) {
    await MicroSavingsRule.updateOne({ userId, lastEvaluatedLocalDate: '' }, { $set: { lastEvaluatedLocalDate: yesterday, currentStreak: 0, streakStartLocalDate: '' } })
    return rewards
  }
  const earliest = new Date(Date.now() - 370 * 86400000)
  const expenseRows = await Transaction.find({ userId, type: 'expense', category: { $ne: 'Savings' }, transactionDate: { $gte: earliest, $lte: now }, $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }).select('amountMinor transactionDate').lean()
  const byDate = new Map()
  for (const row of expenseRows) {
    const date = localDateKey(new Date(row.transactionDate), rule.timezone)
    byDate.set(date, (byDate.get(date) || 0) + row.amountMinor)
  }

  let state = { lastEvaluatedLocalDate: rule.lastEvaluatedLocalDate, currentStreak: rule.currentStreak || 0, streakStartLocalDate: rule.streakStartLocalDate || '', lastRewardedStreakStart: rule.lastRewardedStreakStart || '' }
  let cursor = nextLocalDate(state.lastEvaluatedLocalDate)
  if (cursor < previousLocalDate(new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10))) {
    cursor = previousLocalDate(yesterday)
    state = { ...state, currentStreak: 0, streakStartLocalDate: '' }
  }
  for (let processed = 0; cursor <= yesterday && processed < 366; processed += 1) {
    state = advanceLowSpendStreak(state, cursor, byDate.get(cursor) || 0, minor(rule.dailySpendLimit), rule.streakDays)
    if (state.rewardDue) {
      const idempotencyKey = `streak_reward:${state.streakStartLocalDate}:${cursor}`
      rewards.push(await createAutomaticDeposit({ userId, email, rule, eventType: 'streak_reward', amountMinor: minor(rule.streakReward), localDate: cursor, idempotencyKey }))
    }
    const updated = await MicroSavingsRule.findOneAndUpdate({ userId, lastEvaluatedLocalDate: rule.lastEvaluatedLocalDate }, { $set: state }, { new: true })
    if (!updated) {
      rule = await MicroSavingsRule.findOne({ userId }).lean()
      return evaluateStreak(userId, email, rule, now)
    }
    rule = updated.toObject()
    state = { lastEvaluatedLocalDate: rule.lastEvaluatedLocalDate, currentStreak: rule.currentStreak, streakStartLocalDate: rule.streakStartLocalDate, lastRewardedStreakStart: rule.lastRewardedStreakStart }
    cursor = nextLocalDate(state.lastEvaluatedLocalDate)
  }
  return rewards
}

function validateSettings(input) {
  const fields = { roundUpsEnabled: value => typeof value === 'boolean', streakRewardsEnabled: value => typeof value === 'boolean', roundUpIncrement: value => Number.isInteger(value) && value >= 2 && value <= 1000, dailySpendLimit: value => Number.isFinite(value) && value >= 0 && value <= 10000000, streakDays: value => Number.isInteger(value) && value >= 2 && value <= 90, streakReward: value => Number.isFinite(value) && value >= 1 && value <= 1000000, monthlyCap: value => Number.isFinite(value) && value >= 0 && value <= 10000000, cashSafetyFloor: value => Number.isFinite(value) && value >= 0 && value <= 10000000, timezone: value => typeof value === 'string' && value.length <= 80 && (() => { try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false } })() }
  const changes = {}
  for (const [field, value] of Object.entries(input || {})) {
    if (!fields[field]) throw Object.assign(new Error(`Unsupported setting: ${field}.`), { status: 400 })
    const normalized = field === 'timezone' ? value : value
    if (!fields[field](normalized)) throw Object.assign(new Error(`Enter a valid ${field}.`), { status: 400 })
    changes[field] = normalized
  }
  return changes
}

export const microSavingsService = {
  async updateRules(userId, input, email) {
    const changes = validateSettings(input)
    const current = await getRule(userId)
    if (changes.streakRewardsEnabled && !current.streakRewardsEnabled) {
      const today = localDateKey(new Date(), changes.timezone || current.timezone)
      changes.lastEvaluatedLocalDate = previousLocalDate(today)
      changes.currentStreak = 0
      changes.streakStartLocalDate = ''
    }
    await MicroSavingsRule.findOneAndUpdate({ userId }, { $set: changes }, { new: true, runValidators: true })
    return this.getStatus(userId, email)
  },
  async onTransactionCreated(userId, email, transaction) {
    const rule = await getRule(userId)
    const [roundUp, streakRewards] = await Promise.all([
      roundUpExpense(userId, email, rule, transaction),
      evaluateStreak(userId, email, rule)
    ])
    await reconcileStreakHistory(userId, email, rule, [transaction])
    return { roundUp, streakRewards }
  },
  async reconcileExpense(userId, email, transaction, previous) { return reconcileExpense(userId, email, transaction, previous) },
  async getStatus(userId, email) {
    let rule = await getRule(userId)
    await evaluateStreak(userId, email, rule)
    rule = await MicroSavingsRule.findOne({ userId }).lean()
    const now = new Date()
    const monthKey = localMonthKey(now, rule.timezone)
    const [savings, activity, events] = await Promise.all([
      savingsTotals(userId),
      SavingsTransaction.find({ userId, source: { $in: ['round_up', 'streak_reward', 'adjustment'] } }).sort({ createdAt: -1 }).limit(20).populate('linkedTransactionId', 'description merchant transactionDate').lean(),
      MicroSavingsEvent.find({ userId }).sort({ createdAt: -1 }).limit(20).populate('linkedTransactionId', 'description merchant transactionDate').lean()
    ])
    let streak = { current: rule.currentStreak, required: rule.streakDays, startDate: rule.streakStartLocalDate, lastEvaluatedDate: rule.lastEvaluatedLocalDate }
    if (rule.streakRewardsEnabled) {
      const today = localDateKey(now, rule.timezone)
      const nearbyExpenses = await Transaction.find({
        userId, type: 'expense', category: { $ne: 'Savings' },
        transactionDate: { $gte: new Date(now.getTime() - 36 * 60 * 60 * 1000), $lte: new Date(now.getTime() + 36 * 60 * 60 * 1000) },
        $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }]
      }).select('amountMinor transactionDate').lean()
      const todaySpendMinor = nearbyExpenses.reduce((sum, item) => localDateKey(new Date(item.transactionDate), rule.timezone) === today ? sum + item.amountMinor : sum, 0)
      const todayQualifies = todaySpendMinor <= minor(rule.dailySpendLimit)
      const current = todayQualifies ? (rule.currentStreak || 0) + 1 : 0
      streak = {
        ...streak,
        current,
        nextRewardIn: Math.max(0, rule.streakDays - current),
        todaySpend: todaySpendMinor / 100,
        todayQualifies,
        rewardPending: current >= rule.streakDays && rule.lastRewardedStreakStart !== rule.streakStartLocalDate
      }
    } else {
      streak.nextRewardIn = Math.max(0, rule.streakDays - (rule.currentStreak || 0))
    }
    return {
      rules: { roundUpsEnabled: rule.roundUpsEnabled, roundUpIncrement: rule.roundUpIncrement, streakRewardsEnabled: rule.streakRewardsEnabled, dailySpendLimit: rule.dailySpendLimit, streakDays: rule.streakDays, streakReward: rule.streakReward, monthlyCap: rule.monthlyCap, cashSafetyFloor: rule.cashSafetyFloor, timezone: rule.timezone },
      savingsBalance: savings.balanceMinor / 100,
      monthlyAutomaticSavings: (rule.capMonthKey === monthKey ? rule.monthlyAutoSavedMinor : 0) / 100,
      monthlyCapRemaining: Math.max(0, minor(rule.monthlyCap) - (rule.capMonthKey === monthKey ? rule.monthlyAutoSavedMinor : 0)) / 100,
      streak,
      activity: activity.map(item => ({ ...item, amount: item.amountMinor != null ? item.amountMinor / 100 : item.amount })),
      events
    }
  }
}
