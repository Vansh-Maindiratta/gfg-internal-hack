import mongoose from 'mongoose'
import { MicroSavingsEvent } from '../models/MicroSavingsEvent.js'
import { MicroSavingsRule } from '../models/MicroSavingsRule.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { StreakDay } from '../models/StreakDay.js'
import { Transaction } from '../models/Transaction.js'
import { Profile } from '../models/Profile.js'
import { transactionRepository } from '../repositories/transaction.repository.js'
import {
  calculateDailySafeToSpendMinor,
  calculateDailyThresholdMinor,
  calculateRoundUpMinor,
  computeStreakTimeline,
  getAutomaticSavingsSkipReasonDetailed,
  isPaidExpense,
  localDateKey,
  localMonthKey,
  previousLocalDate
} from './micro-savings-core.js'

const defaults = {
  roundUpsEnabled: false,
  roundUpIncrement: 10,
  streakRewardsEnabled: false,
  limitMode: 'safe_to_spend_percent',
  thresholdPercent: 80,
  dailySpendLimit: 500,
  rewardMode: 'daily_surplus',
  streakDays: 7,
  streakReward: 50,
  savingsBucket: 'Short-Term Savings',
  monthlyCap: 1000,
  cashSafetyFloor: 500,
  timezone: 'Asia/Kolkata'
}

const minor = amount => Math.round(Number(amount || 0) * 100)
const userLocks = new Map()

async function withUserLock(userId, fn) {
  const key = String(userId)
  const prev = userLocks.get(key) || Promise.resolve()
  let release
  const current = new Promise(resolve => { release = resolve })
  const chained = prev.catch(() => {}).then(() => current)
  userLocks.set(key, chained)
  await prev.catch(() => {})
  try {
    return await fn()
  } finally {
    release()
    if (userLocks.get(key) === chained) userLocks.delete(key)
  }
}

async function getRule(userId) {
  try {
    return await MicroSavingsRule.findOneAndUpdate(
      { userId },
      { $setOnInsert: { userId, ...defaults } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    )
  } catch (error) {
    if (error.code === 11000) return MicroSavingsRule.findOne({ userId })
    throw error
  }
}

async function savingsTotals(userId) {
  const oid = new mongoose.Types.ObjectId(userId)
  const amtExpr = { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }
  const [totals = {}, bucketRows = []] = await Promise.all([
    SavingsTransaction.aggregate([
      { $match: { userId: oid } },
      {
        $group: {
          _id: null,
          depositsMinor: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, amtExpr, 0] } },
          withdrawalsMinor: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, amtExpr, 0] } },
          manualDepositsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $in: [{ $ifNull: ['$source', 'manual'] }, ['manual']] }] }, amtExpr, 0] } },
          manualWithdrawalsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'withdrawal'] }, { $in: [{ $ifNull: ['$source', 'manual'] }, ['manual']] }] }, amtExpr, 0] } },
          streakActiveMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: ['$source', 'streak_reward'] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } },
          roundUpActiveMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: ['$source', 'round_up'] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } }
        }
      }
    ]).then(rows => rows[0] || {}),
    SavingsTransaction.aggregate([
      { $match: { userId: oid } },
      {
        $group: {
          _id: { $ifNull: ['$bucket', 'General Savings'] },
          depositsMinor: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, amtExpr, 0] } },
          withdrawalsMinor: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, amtExpr, 0] } },
          streakMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: ['$source', 'streak_reward'] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } },
          roundUpMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: ['$source', 'round_up'] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } },
          manualMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: [{ $ifNull: ['$source', 'manual'] }, 'manual'] }] }, amtExpr, 0] } }
        }
      }
    ])
  ])

  const depositsMinor = totals.depositsMinor || 0
  const withdrawalsMinor = totals.withdrawalsMinor || 0
  const manualDepositsMinor = totals.manualDepositsMinor || 0
  const manualWithdrawalsMinor = totals.manualWithdrawalsMinor || 0

  return {
    balanceMinor: Math.max(0, depositsMinor - withdrawalsMinor),
    manualBalanceMinor: Math.max(0, manualDepositsMinor - manualWithdrawalsMinor),
    streakActiveMinor: totals.streakActiveMinor || 0,
    roundUpActiveMinor: totals.roundUpActiveMinor || 0,
    buckets: bucketRows.map(row => ({
      name: row._id || 'General Savings',
      balanceMinor: Math.max(0, (row.depositsMinor || 0) - (row.withdrawalsMinor || 0)),
      streakMinor: row.streakMinor || 0,
      roundUpMinor: row.roundUpMinor || 0,
      manualMinor: row.manualMinor || 0
    }))
  }
}

async function syncRuleBalances(userId, monthKey) {
  const oid = new mongoose.Types.ObjectId(userId)
  const amtExpr = { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }
  const [agg = {}] = await SavingsTransaction.aggregate([
    { $match: { userId: oid } },
    {
      $group: {
        _id: null,
        autoDepositsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $in: ['$source', ['round_up', 'streak_reward']] }] }, amtExpr, 0] } },
        autoWithdrawalsMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'withdrawal'] }, { $eq: ['$source', 'adjustment'] }] }, amtExpr, 0] } },
        monthlyActiveAutoMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $in: ['$source', ['round_up', 'streak_reward']] }, { $eq: ['$monthKey', monthKey] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } },
        streakActiveMinor: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'deposit'] }, { $eq: ['$source', 'streak_reward'] }, { $ne: ['$reversed', true] }] }, amtExpr, 0] } }
      }
    }
  ])

  const automaticSavingsBalanceMinor = Math.max(0, (agg.autoDepositsMinor || 0) - (agg.autoWithdrawalsMinor || 0))
  const monthlyAutoSavedMinor = Math.max(0, agg.monthlyActiveAutoMinor || 0)
  const totalStreakSavingsMinor = Math.max(0, agg.streakActiveMinor || 0)

  await MicroSavingsRule.updateOne(
    { userId },
    {
      $set: {
        capMonthKey: monthKey,
        automaticSavingsBalanceMinor,
        monthlyAutoSavedMinor,
        totalStreakSavingsMinor
      }
    }
  )

  return { automaticSavingsBalanceMinor, monthlyAutoSavedMinor, totalStreakSavingsMinor }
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
  try {
    return await MicroSavingsEvent.create(event)
  } catch (error) {
    if (error.code === 11000) {
      return MicroSavingsEvent.findOne({ userId: event.userId, idempotencyKey: event.idempotencyKey })
    }
    throw error
  }
}

async function recordReversalEvent(userId, source, amountMinor, linkedTransactionId, ledgerKey, localDateOverride = '', bucket = '') {
  const reversal = await SavingsTransaction.findOne({ userId, idempotencyKey: ledgerKey }).lean()
  if (!reversal) return
  const localDate = localDateOverride || localDateKey(new Date(), 'UTC')
  await saveEvent({
    userId,
    eventType: source === 'streak_reward' ? 'streak_reward' : 'round_up',
    outcome: 'reversed',
    amountMinor,
    bucket,
    linkedTransactionId: linkedTransactionId || null,
    savingsTransactionId: reversal._id,
    localDate,
    monthKey: localDate.slice(0, 7),
    idempotencyKey: `reversal_event:${ledgerKey}`
  })
}

async function evaluateSkipReason({ userId, email, rule, amountMinor, monthKey }) {
  const synced = await syncRuleBalances(userId, monthKey)
  const capMinor = minor(rule.monthlyCap)
  const cashFloorMinor = minor(rule.cashSafetyFloor)
  const [cash, savings] = await Promise.all([
    availableCashMinor(userId, email),
    savingsTotals(userId)
  ])
  const automaticSavingsMinor = synced.automaticSavingsBalanceMinor
  return {
    skipReason: getAutomaticSavingsSkipReasonDetailed({
      amountMinor,
      monthlyCapMinor: capMinor,
      monthlySavedMinor: synced.monthlyAutoSavedMinor,
      cashBalanceMinor: cash,
      manualSavingsMinor: savings.manualBalanceMinor,
      automaticSavingsMinor,
      safetyFloorMinor: cashFloorMinor
    }),
    cash,
    savings,
    capMinor,
    cashFloorMinor
  }
}

async function createAutomaticDeposit({ userId, email, rule, eventType, amountMinor, linkedTransactionId = null, localDate, idempotencyKey, bucket = '', note = '', now = new Date() }) {
  const priorEvent = await MicroSavingsEvent.findOne({ userId, idempotencyKey }).lean()
  if (priorEvent) {
    return {
      outcome: priorEvent.outcome,
      reason: priorEvent.reason,
      amountMinor: priorEvent.amountMinor,
      savingsTransactionId: priorEvent.savingsTransactionId
    }
  }
  const existing = await SavingsTransaction.findOne({ userId, idempotencyKey, reversed: { $ne: true } })
  const monthKey = localMonthKey(now, rule.timezone)
  const targetBucket = bucket || rule.savingsBucket || 'Short-Term Savings'

  if (existing) {
    await saveEvent({
      userId,
      eventType,
      outcome: 'deposited',
      amountMinor: existing.amountMinor ?? minor(existing.amount),
      bucket: existing.bucket || targetBucket,
      linkedTransactionId,
      savingsTransactionId: existing._id,
      localDate,
      monthKey,
      idempotencyKey
    })
    return { outcome: 'deposited', amountMinor: existing.amountMinor ?? minor(existing.amount), savingsTransactionId: existing._id }
  }

  const { skipReason, cash, savings, capMinor, cashFloorMinor } = await evaluateSkipReason({
    userId,
    email,
    rule,
    amountMinor,
    monthKey
  })

  if (skipReason) {
    await saveEvent({
      userId,
      eventType,
      outcome: 'skipped',
      amountMinor,
      reason: skipReason,
      bucket: targetBucket,
      linkedTransactionId,
      localDate,
      monthKey,
      idempotencyKey
    })
    return { outcome: 'skipped', reason: skipReason, amountMinor }
  }

  const reserved = await MicroSavingsRule.findOneAndUpdate(
    {
      userId,
      capMonthKey: monthKey,
      $expr: {
        $and: [
          { $lte: [{ $add: ['$monthlyAutoSavedMinor', amountMinor] }, capMinor] },
          { $gte: [{ $subtract: [{ $subtract: [cash - savings.manualBalanceMinor, '$automaticSavingsBalanceMinor'] }, amountMinor] }, cashFloorMinor] }
        ]
      }
    },
    { $inc: { monthlyAutoSavedMinor: amountMinor, automaticSavingsBalanceMinor: amountMinor } },
    { new: true }
  )

  if (!reserved) {
    const fallback = await evaluateSkipReason({ userId, email, rule, amountMinor, monthKey })
    const reason = fallback.skipReason || 'cash_safety_floor'
    await saveEvent({
      userId,
      eventType,
      outcome: 'skipped',
      amountMinor,
      reason,
      bucket: targetBucket,
      linkedTransactionId,
      localDate,
      monthKey,
      idempotencyKey
    })
    return { outcome: 'skipped', reason, amountMinor }
  }

  let saving
  try {
    saving = await SavingsTransaction.create({
      userId,
      type: 'deposit',
      amount: Number((amountMinor / 100).toFixed(2)),
      amountMinor,
      source: eventType,
      bucket: targetBucket,
      localDate,
      linkedTransactionId,
      idempotencyKey,
      monthKey,
      note: note || (eventType === 'round_up' ? 'Automatic expense round-up' : `Low-spending streak savings (${localDate})`)
    })
  } catch (error) {
    await syncRuleBalances(userId, monthKey)
    if (error.code === 11000) {
      const duplicate = eventType === 'streak_reward'
        ? await SavingsTransaction.findOne({ userId, source: 'streak_reward', localDate, reversed: { $ne: true } })
        : await SavingsTransaction.findOne({ userId, idempotencyKey })
      if (duplicate && !duplicate.reversed) {
        await saveEvent({
          userId,
          eventType,
          outcome: 'deposited',
          amountMinor: duplicate.amountMinor ?? minor(duplicate.amount),
          bucket: duplicate.bucket || targetBucket,
          linkedTransactionId,
          savingsTransactionId: duplicate._id,
          localDate,
          monthKey,
          idempotencyKey
        })
        return { outcome: 'deposited', amountMinor: duplicate.amountMinor ?? minor(duplicate.amount), savingsTransactionId: duplicate._id }
      }
      return { outcome: 'duplicate' }
    }
    throw error
  }

  await syncRuleBalances(userId, monthKey)
  await saveEvent({
    userId,
    eventType,
    outcome: 'deposited',
    amountMinor,
    bucket: targetBucket,
    linkedTransactionId,
    savingsTransactionId: saving._id,
    localDate,
    monthKey,
    idempotencyKey
  })
  return { outcome: 'deposited', amountMinor, savingsTransactionId: saving._id }
}

async function roundUpExpense(userId, email, rule, transaction) {
  if (!rule.roundUpsEnabled || !isPaidExpense(transaction)) return null
  const amountMinor = calculateRoundUpMinor(transaction.amountMinor, rule.roundUpIncrement)
  const localDate = localDateKey(new Date(transaction.transactionDate), rule.timezone)
  const idempotencyKey = `round_up:${transaction._id}:${transaction.__v || 0}:${new Date(transaction.updatedAt || transaction.createdAt).getTime()}:${transaction.amountMinor}:${rule.roundUpIncrement}`
  if (!amountMinor) {
    return { outcome: 'skipped', reason: 'no_round_up', amountMinor: 0 }
  }
  return createAutomaticDeposit({
    userId,
    email,
    rule,
    eventType: 'round_up',
    amountMinor,
    linkedTransactionId: transaction._id,
    localDate,
    idempotencyKey,
    bucket: rule.savingsBucket || 'Short-Term Savings'
  })
}

async function reverseRoundUps(userId, transactionId, activeSavingRows, rule) {
  const monthKey = localMonthKey(new Date(), rule?.timezone || 'Asia/Kolkata')
  for (const saving of activeSavingRows) {
    const idempotencyKey = `round_up_reversal:${saving._id}`
    const alreadyReversed = await SavingsTransaction.exists({ userId, idempotencyKey })
    const amountMinor = saving.amountMinor ?? minor(saving.amount)
    if (!alreadyReversed) {
      try {
        await SavingsTransaction.create({
          userId,
          type: 'withdrawal',
          amount: Number((amountMinor / 100).toFixed(2)),
          amountMinor,
          source: 'adjustment',
          bucket: saving.bucket || rule?.savingsBucket || 'Short-Term Savings',
          localDate: saving.localDate || '',
          linkedTransactionId: transactionId,
          idempotencyKey,
          monthKey: saving.monthKey || '',
          note: 'Round-up reversed after expense change'
        })
      } catch (error) {
        if (error.code !== 11000) throw error
      }
    }
    await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
    await recordReversalEvent(userId, 'round_up', amountMinor, transactionId, idempotencyKey, saving.localDate || '', saving.bucket || '')
  }
  await syncRuleBalances(userId, monthKey)
}

async function reverseStreakReward(userId, saving, rule) {
  const ledgerKey = `streak_reward_reversal:${saving._id}`
  const existing = await SavingsTransaction.exists({ userId, idempotencyKey: ledgerKey })
  const amountMinor = saving.amountMinor ?? minor(saving.amount)
  const monthKey = localMonthKey(new Date(), rule?.timezone || 'Asia/Kolkata')
  if (!existing) {
    try {
      await SavingsTransaction.create({
        userId,
        type: 'withdrawal',
        amount: Number((amountMinor / 100).toFixed(2)),
        amountMinor,
        source: 'adjustment',
        bucket: saving.bucket || rule?.savingsBucket || 'Short-Term Savings',
        localDate: saving.localDate || '',
        idempotencyKey: ledgerKey,
        monthKey: saving.monthKey || '',
        note: 'Streak reward adjusted after expense change'
      })
    } catch (error) {
      if (error.code !== 11000) throw error
    }
  }
  await SavingsTransaction.updateOne({ _id: saving._id, reversed: { $ne: true } }, { $set: { reversed: true } })
  await recordReversalEvent(userId, 'streak_reward', amountMinor, null, ledgerKey, saving.localDate || '', saving.bucket || '')
  await syncRuleBalances(userId, monthKey)
}

function extractSavingLocalDate(saving) {
  if (saving.localDate) return saving.localDate
  const match = String(saving.idempotencyKey || '').match(/^streak_(?:reward|daily):(?:\d{4}-\d{2}-\d{2}:)?(\d{4}-\d{2}-\d{2})/)
  return match?.[1] || ''
}

async function syncStreakStateLocked(userId, email, now = new Date()) {
  const oid = new mongoose.Types.ObjectId(userId)
  const rule = await getRule(userId)
  const timeZone = rule.timezone || 'Asia/Kolkata'
  const today = localDateKey(now, timeZone)
  const monthKey = localMonthKey(now, timeZone)
  const queryCutoff = new Date(now.getTime() + 36 * 3600 * 1000)

  const [expenseRows, existingStreakDays, profile] = await Promise.all([
    Transaction.find({
      userId: oid,
      type: 'expense',
      category: { $ne: 'Savings' },
      transactionDate: { $lte: queryCutoff },
      $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }]
    }).select('amountMinor transactionDate').lean(),
    StreakDay.find({ userId: oid }).lean(),
    Profile.findOne({ $or: [{ userId: oid }, { email }] }).select('allowance stipend fixedBills savingsGoal openingBalance').lean()
  ])

  const spendByDate = new Map()
  const hasExpensesDates = new Set()
  for (const row of expenseRows) {
    if (!Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0) continue
    const d = localDateKey(new Date(row.transactionDate), timeZone)
    if (d > today) continue
    hasExpensesDates.add(d)
    spendByDate.set(d, (spendByDate.get(d) || 0) + row.amountMinor)
  }

  const existingByDate = new Map(existingStreakDays.map(item => [item.localDate, item]))
  const candidateDates = new Set([...hasExpensesDates])
  for (const item of existingStreakDays) {
    if (item.localDate <= today && item.finalized) candidateDates.add(item.localDate)
  }

  const dayRecords = [...candidateDates].map(localDate => ({
    localDate,
    spendMinor: spendByDate.get(localDate) || 0,
    hasExpenses: hasExpensesDates.has(localDate),
    finalized: Boolean(existingByDate.get(localDate)?.finalized)
  }))

  const timeline = computeStreakTimeline({ today, dayRecords, rule, profile })

  if (!rule.streakRewardsEnabled) {
    return { rule: rule.toObject ? rule.toObject() : rule, timeline, profile, rewards: [] }
  }

  const rewards = []
  const timelineMap = new Map(timeline.days.map(day => [day.localDate, day]))

  // 1. Reverse stale or invalidated streak rewards
  const activeDeposits = await SavingsTransaction.find({ userId: oid, source: 'streak_reward', reversed: { $ne: true } }).lean()
  for (const saving of activeDeposits) {
    const dayKey = extractSavingLocalDate(saving)
    const day = timelineMap.get(dayKey)
    const existingAmt = saving.amountMinor ?? minor(saving.amount)
    if (!day || !day.qualified || day.eligibleSavingsMinor === 0 || existingAmt !== day.eligibleSavingsMinor) {
      await reverseStreakReward(userId, saving, rule)
    }
  }

  // 2. Reconcile deposits & StreakDay documents
  const remainingActive = await SavingsTransaction.find({ userId: oid, source: 'streak_reward', reversed: { $ne: true } }).lean()
  const activeByDate = new Map()
  for (const saving of remainingActive) {
    const dayKey = extractSavingLocalDate(saving)
    if (dayKey) activeByDate.set(dayKey, saving)
  }

  const bulkOps = []
  for (const day of timeline.days) {
    const existingDay = existingByDate.get(day.localDate)
    const activeSaving = activeByDate.get(day.localDate)
    let savingsDepositedMinor = 0
    let savingsStatus = 'none'
    let skipReason = ''

    if (day.eligibleSavingsMinor > 0) {
      if (activeSaving) {
        savingsDepositedMinor = activeSaving.amountMinor ?? minor(activeSaving.amount)
        savingsStatus = 'deposited'
      } else {
        const { skipReason: previewSkip } = await evaluateSkipReason({
          userId,
          email,
          rule,
          amountMinor: day.eligibleSavingsMinor,
          monthKey
        })
        if (
          previewSkip &&
          existingDay?.savingsStatus === 'skipped' &&
          existingDay?.eligibleSavingsMinor === day.eligibleSavingsMinor &&
          existingDay?.skipReason === previewSkip
        ) {
          savingsStatus = 'skipped'
          skipReason = previewSkip
        } else {
          const priorCount = await SavingsTransaction.countDocuments({ userId: oid, source: 'streak_reward', localDate: day.localDate })
          const priorSkipCount = await MicroSavingsEvent.countDocuments({ userId: oid, eventType: 'streak_reward', localDate: day.localDate })
          const revision = priorCount + priorSkipCount + 1
          const idempotencyKey = `streak_daily:${day.localDate}:v${revision}`
          const result = await createAutomaticDeposit({
            userId,
            email,
            rule,
            eventType: 'streak_reward',
            amountMinor: day.eligibleSavingsMinor,
            localDate: day.localDate,
            idempotencyKey,
            bucket: rule.savingsBucket || 'Short-Term Savings',
            note: `Low-spending streak savings (${day.localDate})`,
            now
          })
          rewards.push({ localDate: day.localDate, ...result })
          if (result.outcome === 'deposited') {
            savingsDepositedMinor = result.amountMinor
            savingsStatus = 'deposited'
          } else if (result.outcome === 'skipped') {
            savingsStatus = 'skipped'
            skipReason = result.reason || ''
          }
        }
      }
    } else if (day.qualified && day.eligibleSavingsMinor === 0) {
      skipReason = rule.rewardMode === 'milestone' ? '' : 'zero_surplus'
    } else if (existingDay?.savingsDepositedMinor > 0) {
      savingsStatus = 'reversed'
    }

    bulkOps.push({
      updateOne: {
        filter: { userId: oid, localDate: day.localDate },
        update: {
          $set: {
            spendMinor: day.spendMinor,
            thresholdMinor: day.thresholdMinor,
            finalized: day.finalized,
            hasExpenses: day.hasExpenses,
            qualified: day.qualified,
            eligibleSavingsMinor: day.eligibleSavingsMinor,
            savingsDepositedMinor,
            savingsStatus,
            skipReason,
            streakCountOnDay: day.streakCountOnDay,
            lastEvaluatedAt: now
          }
        },
        upsert: true
      }
    })
  }

  // Clear unfinalized StreakDay entries whose expenses were completely removed
  for (const staleDay of existingStreakDays) {
    if (staleDay.localDate <= today && !timelineMap.has(staleDay.localDate)) {
      bulkOps.push({
        updateOne: {
          filter: { userId: oid, localDate: staleDay.localDate },
          update: {
            $set: {
              spendMinor: 0,
              hasExpenses: false,
              qualified: false,
              eligibleSavingsMinor: 0,
              savingsDepositedMinor: 0,
              savingsStatus: staleDay.savingsDepositedMinor > 0 ? 'reversed' : 'none',
              skipReason: '',
              streakCountOnDay: 0,
              lastEvaluatedAt: now
            }
          }
        }
      })
    }
  }

  if (bulkOps.length) await StreakDay.bulkWrite(bulkOps)

  const synced = await syncRuleBalances(userId, monthKey)
  const updatedRule = await MicroSavingsRule.findOneAndUpdate(
    { userId: oid },
    {
      $set: {
        currentStreak: timeline.currentStreak,
        longestStreak: timeline.longestStreak,
        streakStartLocalDate: timeline.streakStartLocalDate,
        lastQualifyingLocalDate: timeline.lastQualifyingLocalDate,
        lastEvaluatedLocalDate: today,
        totalQualifyingDays: timeline.totalQualifyingDays,
        totalStreakSavingsMinor: synced.totalStreakSavingsMinor
      }
    },
    { new: true }
  ).lean()

  return { rule: updatedRule, timeline, profile, rewards }
}

function validateSettings(input) {
  const validTimezone = value => typeof value === 'string' && value.length > 0 && value.length <= 80 && (() => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
  })()

  const fields = {
    roundUpsEnabled: value => typeof value === 'boolean',
    streakRewardsEnabled: value => typeof value === 'boolean',
    roundUpIncrement: value => Number.isInteger(value) && value >= 2 && value <= 1000,
    limitMode: value => ['safe_to_spend_percent', 'custom'].includes(value),
    thresholdPercent: value => Number.isFinite(value) && value >= 10 && value <= 100,
    dailySpendLimit: value => Number.isFinite(value) && value >= 0 && value <= 10000000,
    rewardMode: value => ['daily_surplus', 'milestone'].includes(value),
    streakDays: value => Number.isInteger(value) && value >= 2 && value <= 90,
    streakReward: value => Number.isFinite(value) && value >= 1 && value <= 1000000,
    savingsBucket: value => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 60,
    monthlyCap: value => Number.isFinite(value) && value >= 0 && value <= 10000000,
    cashSafetyFloor: value => Number.isFinite(value) && value >= 0 && value <= 10000000,
    timezone: validTimezone
  }
  const changes = {}
  for (const [field, value] of Object.entries(input || {})) {
    if (!fields[field]) throw Object.assign(new Error(`Unsupported setting: ${field}.`), { status: 400 })
    const normalized = field === 'savingsBucket' && typeof value === 'string' ? value.trim() : value
    if (!fields[field](normalized)) throw Object.assign(new Error(`Enter a valid ${field}.`), { status: 400 })
    changes[field] = normalized
  }
  return changes
}

function buildFeedback({ rule, timeline, todayDay, effectiveDailyLimit }) {
  if (!rule.streakRewardsEnabled) {
    return 'Enable low-spend streak rewards to start tracking qualifying days and automatic savings.'
  }
  if (timeline.todayStatus === 'qualified') {
    const parts = ['Great! You completed a low-spending day.']
    if (timeline.currentStreak >= 2) parts.push(`Your current low-spending streak is ${timeline.currentStreak} days!`)
    if (todayDay?.savingsDepositedMinor > 0) {
      parts.push(`You saved ₹${Number((todayDay.savingsDepositedMinor / 100).toFixed(2))} through your low-spending streak.`)
    } else if (todayDay?.savingsStatus === 'skipped' && todayDay?.skipReason) {
      parts.push(`Savings skipped (${todayDay.skipReason.replaceAll('_', ' ')}).`)
    }
    return parts.join(' ')
  }
  if (timeline.streakReset) {
    return 'Your streak has reset. Start a new one today!'
  }
  if (timeline.currentStreak > 0) {
    return `Your current low-spending streak is ${timeline.currentStreak} day${timeline.currentStreak === 1 ? '' : 's'}! Spend ₹${effectiveDailyLimit.toLocaleString('en-IN', { maximumFractionDigits: 2 })} or less today (or finalize today) to extend it.`
  }
  return `Stay at or under ₹${effectiveDailyLimit.toLocaleString('en-IN', { maximumFractionDigits: 2 })} today to start a low-spending streak.`
}

export const microSavingsService = {
  async updateRules(userId, input, email) {
    await withUserLock(userId, async () => {
      const changes = validateSettings(input)
      await getRule(userId)
      await MicroSavingsRule.findOneAndUpdate({ userId }, { $set: changes }, { new: true, runValidators: true })
      await syncStreakStateLocked(userId, email)
    })
    return this.getStatus(userId, email)
  },

  async finalizeDay(userId, email, localDateInput = '', now = new Date()) {
    await withUserLock(userId, async () => {
      const rule = await getRule(userId)
      const timeZone = rule.timezone || 'Asia/Kolkata'
      const today = localDateKey(now, timeZone)
      const targetDate = localDateInput ? String(localDateInput).trim() : today
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        throw Object.assign(new Error('Enter a valid date in YYYY-MM-DD format.'), { status: 400 })
      }
      if (targetDate > today) {
        throw Object.assign(new Error('Future dates cannot be finalized.'), { status: 400 })
      }
      await StreakDay.findOneAndUpdate(
        { userId, localDate: targetDate },
        { $set: { finalized: true, lastEvaluatedAt: now } },
        { upsert: true, new: true }
      )
      await syncStreakStateLocked(userId, email, now)
    })
    return this.getStatus(userId, email, now)
  },

  async onTransactionCreated(userId, email, transaction, now = new Date()) {
    return withUserLock(userId, async () => {
      const rule = await getRule(userId)
      const roundUp = await roundUpExpense(userId, email, rule, transaction)
      const streakSync = await syncStreakStateLocked(userId, email, now)
      return {
        roundUp,
        streakRewards: streakSync.rewards,
        streak: {
          current: streakSync.timeline.currentStreak,
          longest: streakSync.timeline.longestStreak,
          todayStatus: streakSync.timeline.todayStatus,
          streakReset: streakSync.timeline.streakReset
        }
      }
    })
  },

  async reconcileExpense(userId, email, transaction, previous = null, now = new Date()) {
    return withUserLock(userId, async () => {
      const rule = await getRule(userId)
      let roundUp = null
      if (transaction?._id) {
        const oldRows = await SavingsTransaction.find({ userId, linkedTransactionId: transaction._id, source: 'round_up', reversed: { $ne: true } }).lean()
        const targetMinor = rule.roundUpsEnabled && isPaidExpense(transaction) ? calculateRoundUpMinor(transaction.amountMinor, rule.roundUpIncrement) : 0
        const keep = targetMinor ? oldRows.find(row => (row.amountMinor ?? minor(row.amount)) === targetMinor) : null
        const staleRows = oldRows.filter(row => !keep || String(row._id) !== String(keep._id))
        if (staleRows.length) await reverseRoundUps(userId, transaction._id, staleRows, rule)
        roundUp = targetMinor && !keep ? await roundUpExpense(userId, email, rule, transaction) : null
      }
      const streakSync = await syncStreakStateLocked(userId, email, now)
      return {
        roundUp,
        streakRewards: streakSync.rewards,
        streak: {
          current: streakSync.timeline.currentStreak,
          longest: streakSync.timeline.longestStreak,
          todayStatus: streakSync.timeline.todayStatus,
          streakReset: streakSync.timeline.streakReset
        }
      }
    })
  },

  async getStatus(userId, email, now = new Date()) {
    return withUserLock(userId, async () => {
      const oid = new mongoose.Types.ObjectId(userId)
      const { rule, timeline, profile } = await syncStreakStateLocked(userId, email, now)
      const timeZone = rule.timezone || 'Asia/Kolkata'
      const today = localDateKey(now, timeZone)
      const monthKey = localMonthKey(now, timeZone)

      const [savings, streakDayRows, activity, events, streakContributions] = await Promise.all([
        savingsTotals(userId),
        StreakDay.find({ userId: oid, localDate: { $lte: today } }).sort({ localDate: -1 }).limit(60).lean(),
        SavingsTransaction.find({ userId: oid, source: { $in: ['round_up', 'streak_reward', 'adjustment'] } })
          .sort({ createdAt: -1 }).limit(20).populate('linkedTransactionId', 'description merchant transactionDate').lean(),
        MicroSavingsEvent.find({ userId: oid }).sort({ createdAt: -1 }).limit(20)
          .populate('linkedTransactionId', 'description merchant transactionDate').lean(),
        SavingsTransaction.find({ userId: oid, source: 'streak_reward', reversed: { $ne: true } })
          .sort({ createdAt: -1 }).limit(20).lean()
      ])

      const safeTodayMinor = calculateDailySafeToSpendMinor({ localDate: today, profile })
      const effectiveThresholdMinor = calculateDailyThresholdMinor({ localDate: today, rule, profile })
      const effectiveDailyLimit = Number((effectiveThresholdMinor / 100).toFixed(2))
      const dailySafeToSpend = Number((safeTodayMinor / 100).toFixed(2))

      const dayMap = new Map(streakDayRows.map(item => [item.localDate, item]))
      const todayDay = dayMap.get(today) || null
      const todaySpendMinor = todayDay?.spendMinor || 0
      const todaySurplusMinor = Math.max(0, effectiveThresholdMinor - todaySpendMinor)
      const maxRewardMinor = minor(rule.streakReward)
      const todayPotentialSavingsMinor = rule.rewardMode === 'milestone'
        ? (timeline.currentStreak + (todayDay?.qualified ? 0 : 1) >= rule.streakDays ? maxRewardMinor : 0)
        : (maxRewardMinor > 0 ? Math.min(todaySurplusMinor, maxRewardMinor) : todaySurplusMinor)

      // Build 30-day calendar history ending today
      const history = []
      let cursor = today
      for (let i = 0; i < 30; i += 1) {
        const record = dayMap.get(cursor)
        const threshold = record?.thresholdMinor ?? calculateDailyThresholdMinor({ localDate: cursor, rule, profile })
        const spend = record?.spendMinor || 0
        const hasExpenses = Boolean(record?.hasExpenses)
        const finalized = Boolean(record?.finalized)
        const hasEvidence = hasExpenses || finalized
        const qualified = Boolean(record?.qualified)
        const status = qualified
          ? 'qualified'
          : hasEvidence
            ? 'over_limit'
            : cursor === today
              ? 'pending'
              : 'missed'

        history.unshift({
          localDate: cursor,
          spend: Number((spend / 100).toFixed(2)),
          threshold: Number((threshold / 100).toFixed(2)),
          hasExpenses,
          finalized,
          qualified,
          status,
          streakCount: record?.streakCountOnDay || 0,
          savingsDeposited: Number(((record?.savingsDepositedMinor || 0) / 100).toFixed(2)),
          savingsStatus: record?.savingsStatus || 'none',
          skipReason: record?.skipReason || ''
        })
        cursor = previousLocalDate(cursor)
      }

      const requiredDays = rule.streakDays || 7
      const currentStreak = rule.streakRewardsEnabled ? timeline.currentStreak : (rule.currentStreak || 0)
      const longestStreak = rule.streakRewardsEnabled ? timeline.longestStreak : (rule.longestStreak || 0)
      const totalQualifyingDays = rule.streakRewardsEnabled ? timeline.totalQualifyingDays : (rule.totalQualifyingDays || 0)
      const nextMilestoneDays = currentStreak === 0 ? requiredDays : (Math.floor(currentStreak / requiredDays) + 1) * requiredDays
      const progressIntoMilestone = currentStreak === 0 ? 0 : (currentStreak % requiredDays || requiredDays)
      const bucketName = rule.savingsBucket || 'Short-Term Savings'
      const activeBucket = savings.buckets.find(item => item.name === bucketName) || {
        name: bucketName,
        balanceMinor: 0,
        streakMinor: 0,
        roundUpMinor: 0,
        manualMinor: 0
      }

      const monthlyAutoSavedMinor = rule.capMonthKey === monthKey ? (rule.monthlyAutoSavedMinor || 0) : 0
      const feedback = buildFeedback({ rule, timeline, todayDay, effectiveDailyLimit })

      return {
        rules: {
          roundUpsEnabled: rule.roundUpsEnabled,
          roundUpIncrement: rule.roundUpIncrement,
          streakRewardsEnabled: rule.streakRewardsEnabled,
          limitMode: rule.limitMode || 'safe_to_spend_percent',
          thresholdPercent: rule.thresholdPercent ?? 80,
          dailySpendLimit: rule.dailySpendLimit,
          effectiveDailyLimit,
          dailySafeToSpend,
          rewardMode: rule.rewardMode || 'daily_surplus',
          streakDays: requiredDays,
          streakReward: rule.streakReward,
          savingsBucket: bucketName,
          monthlyCap: rule.monthlyCap,
          cashSafetyFloor: rule.cashSafetyFloor,
          timezone: timeZone
        },
        savingsBalance: Number((savings.balanceMinor / 100).toFixed(2)),
        bucketSummary: {
          name: activeBucket.name,
          balance: Number((activeBucket.balanceMinor / 100).toFixed(2)),
          streakTotal: Number((activeBucket.streakMinor / 100).toFixed(2)),
          roundUpTotal: Number((activeBucket.roundUpMinor / 100).toFixed(2)),
          manualTotal: Number((activeBucket.manualMinor / 100).toFixed(2)),
          allBuckets: savings.buckets.map(item => ({
            name: item.name,
            balance: Number((item.balanceMinor / 100).toFixed(2)),
            streakTotal: Number((item.streakMinor / 100).toFixed(2)),
            roundUpTotal: Number((item.roundUpMinor / 100).toFixed(2)),
            manualTotal: Number((item.manualMinor / 100).toFixed(2))
          }))
        },
        monthlyAutomaticSavings: Number((monthlyAutoSavedMinor / 100).toFixed(2)),
        monthlyCapRemaining: Number((Math.max(0, minor(rule.monthlyCap) - monthlyAutoSavedMinor) / 100).toFixed(2)),
        streak: {
          current: currentStreak,
          longest: longestStreak,
          required: requiredDays,
          nextMilestone: nextMilestoneDays,
          nextRewardIn: Math.max(0, requiredDays - progressIntoMilestone),
          milestoneProgress: progressIntoMilestone,
          milestoneProgressPercent: Math.min(100, Math.round((progressIntoMilestone / requiredDays) * 100)),
          startDate: timeline.streakStartLocalDate,
          lastQualifyingDate: timeline.lastQualifyingLocalDate,
          lastEvaluatedDate: today,
          totalQualifyingDays,
          totalStreakSavings: Number(((savings.streakActiveMinor || 0) / 100).toFixed(2)),
          todayDate: today,
          todaySpend: Number((todaySpendMinor / 100).toFixed(2)),
          effectiveDailyLimit,
          dailySafeToSpend,
          todayQualifies: timeline.todayStatus === 'qualified',
          todayStatus: timeline.todayStatus,
          todayFinalized: Boolean(todayDay?.finalized),
          todayHasExpenses: Boolean(todayDay?.hasExpenses),
          todaySurplus: Number((todaySurplusMinor / 100).toFixed(2)),
          todayPotentialSavings: Number((todayPotentialSavingsMinor / 100).toFixed(2)),
          todaySavingsDeposited: Number(((todayDay?.savingsDepositedMinor || 0) / 100).toFixed(2)),
          todaySavingsStatus: todayDay?.savingsStatus || 'none',
          todaySkipReason: todayDay?.skipReason || '',
          streakReset: timeline.streakReset,
          feedback,
          history
        },
        streakContributions: streakContributions.map(item => ({
          _id: item._id,
          amount: item.amountMinor != null ? item.amountMinor / 100 : item.amount,
          bucket: item.bucket || bucketName,
          localDate: item.localDate || localDateKey(new Date(item.createdAt), timeZone),
          source: item.source,
          note: item.note,
          createdAt: item.createdAt
        })),
        activity: activity.map(item => ({
          ...item,
          amount: item.amountMinor != null ? item.amountMinor / 100 : item.amount
        })),
        events
      }
    })
  }
}
