import mongoose from 'mongoose'
import { MicroSavingsRule } from '../models/MicroSavingsRule.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { Transaction } from '../models/Transaction.js'
import { guardrailsService } from './guardrails.service.js'
import { transactionService } from './transaction.service.js'
import { buildWithdrawalProposal } from './savings-liquidity-core.js'

const completedFilter = { $or: [{ status: 'completed' }, { status: { $exists: false } }] }
const amountExpr = { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }
const money = minor => Number((minor / 100).toFixed(2))

function validateIdempotencyKey(value) {
  const key = String(value || '').trim()
  if (!/^[a-zA-Z0-9:_-]{8,100}$/.test(key)) throw Object.assign(new Error('A valid withdrawal confirmation key is required.'), { status: 400 })
  return `consented_withdrawal:${key}`
}

async function readBuckets(userId, session = null) {
  const aggregate = SavingsTransaction.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), ...completedFilter } },
    { $group: {
      _id: { $ifNull: ['$bucket', 'General Savings'] },
      depositsMinor: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, amountExpr, 0] } },
      withdrawalsMinor: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, amountExpr, 0] } }
    } }
  ])
  if (session) aggregate.session(session)
  const rows = await aggregate
  return rows.map(row => ({ name: row._id || 'General Savings', balanceMinor: Math.max(0, (row.depositsMinor || 0) - (row.withdrawalsMinor || 0)) }))
}

function currentProposal(snapshot, buckets, bucketName = '') {
  return buildWithdrawalProposal({
    availableBalanceMinor: Math.round(Number(snapshot.balances.currentBalance || 0) * 100),
    requiredAmountMinor: Math.round(Number(snapshot.obligations.upcomingExpenses || 0) * 100),
    buckets,
    bucketName
  })
}

function presentProposal(proposal) {
  return {
    availableBalance: money(proposal.availableBalanceMinor),
    requiredAmount: money(proposal.requiredAmountMinor),
    shortfall: money(proposal.cashShortfallMinor),
    savingsBucket: proposal.savingsBucket,
    availableSavings: money(proposal.bucketBalanceMinor),
    proposedWithdrawal: money(proposal.withdrawalMinor),
    remainingSavings: money(proposal.remainingSavingsMinor),
    remainingShortfall: money(proposal.remainingShortfallMinor),
    canWithdraw: proposal.canWithdraw
  }
}

export const savingsLiquidityService = {
  async overview(userId, email) {
    const [snapshot, buckets, summary] = await Promise.all([
      guardrailsService.loadContext(userId, email),
      readBuckets(userId),
      transactionService.summary(userId, email)
    ])
    const suggestedBucket = buckets.find(bucket => bucket.balanceMinor > 0)
    const proposal = currentProposal(snapshot, buckets, suggestedBucket?.name || '')
    return {
      availableBalance: summary.currentBalance,
      totalSavings: summary.savingsBalance,
      totalMoney: summary.totalMoney,
      pendingSavings: summary.pendingSavings,
      buckets: buckets.map(bucket => ({ name: bucket.name, balance: money(bucket.balanceMinor) })),
      proposal: proposal.cashShortfallMinor > 0 ? presentProposal(proposal) : null
    }
  },

  async confirm(userId, email, input = {}) {
    if (input.consent !== true) throw Object.assign(new Error('Confirm this exact withdrawal before continuing.'), { status: 400 })
    const idempotencyKey = validateIdempotencyKey(input.idempotencyKey)
    const bucketName = String(input.bucket || '').trim()
    if (!bucketName || bucketName.length > 60) throw Object.assign(new Error('Choose the savings bucket to use.'), { status: 400 })
    const expectedMinor = Number(input.amountMinor)
    if (!Number.isSafeInteger(expectedMinor) || expectedMinor < 1) throw Object.assign(new Error('Confirm a valid withdrawal amount.'), { status: 400 })
    const relatedExpenseId = input.relatedExpenseId && mongoose.isValidObjectId(input.relatedExpenseId) ? input.relatedExpenseId : null

    const session = await mongoose.startSession()
    let transaction
    try {
      await session.withTransaction(async () => {
        const prior = await SavingsTransaction.findOne({ userId, idempotencyKey }).session(session).lean()
        if (prior) {
          if (prior.status === 'completed' && prior.consentStatus === 'accepted') { transaction = prior; return }
          throw Object.assign(new Error('This withdrawal confirmation was already used.'), { status: 409 })
        }

        let rule = await MicroSavingsRule.findOne({ userId }).session(session).lean()
        if (!rule) {
          rule = await MicroSavingsRule.findOneAndUpdate(
            { userId }, { $setOnInsert: { userId, ledgerRevision: 0 } },
            { upsert: true, new: true, session, setDefaultsOnInsert: true }
          ).lean()
        }
        const revision = Number.isSafeInteger(rule.ledgerRevision) ? rule.ledgerRevision : 0
        const revisionFilter = rule.ledgerRevision == null
          ? { $or: [{ ledgerRevision: { $exists: false } }, { ledgerRevision: 0 }] }
          : { ledgerRevision: revision }
        const locked = await MicroSavingsRule.findOneAndUpdate(
          { userId, ...revisionFilter }, { $inc: { ledgerRevision: 1 } }, { new: true, session }
        ).lean()
        if (!locked) throw Object.assign(new Error('Your savings changed. Review the updated withdrawal amount.'), { status: 409 })

        const [snapshot, buckets] = await Promise.all([
          guardrailsService.loadContext(userId, email),
          readBuckets(userId, session)
        ])
        const proposal = currentProposal(snapshot, buckets, bucketName)
        if (proposal.withdrawalMinor !== expectedMinor || !proposal.canWithdraw) {
          throw Object.assign(new Error('Your cash need or savings balance changed. Review the updated amount before confirming.'), { status: 409 })
        }
        if (relatedExpenseId) {
          const relatedExpense = await Transaction.exists({ _id: relatedExpenseId, userId, type: 'expense' }).session(session)
          if (!relatedExpense) throw Object.assign(new Error('The related expense could not be found.'), { status: 400 })
        }

        const [created] = await SavingsTransaction.create([{
          userId,
          type: 'withdrawal',
          amount: money(proposal.withdrawalMinor),
          amountMinor: proposal.withdrawalMinor,
          status: 'completed',
          consentStatus: 'accepted',
          consentAt: new Date(),
          source: 'consented_withdrawal',
          bucket: proposal.savingsBucket,
          idempotencyKey,
          liquidityEventId: idempotencyKey,
          relatedExpenseId,
          note: 'Savings withdrawal confirmed by the user'
        }], { session })
        transaction = created.toObject()
      })
      return transaction
    } catch (error) {
      if (error.code === 11000) {
        const prior = await SavingsTransaction.findOne({ userId, idempotencyKey }).lean()
        if (prior?.status === 'completed' && prior.consentStatus === 'accepted') return prior
      }
      if (error.status == null || error.status >= 500) {
        const prior = await SavingsTransaction.findOne({ userId, idempotencyKey }).lean().catch(() => null)
        if (!prior) {
          await SavingsTransaction.create({
            userId,
            type: 'withdrawal',
            amount: money(expectedMinor),
            amountMinor: expectedMinor,
            status: 'failed',
            consentStatus: 'accepted',
            consentAt: new Date(),
            source: 'consented_withdrawal',
            bucket: bucketName,
            idempotencyKey,
            liquidityEventId: idempotencyKey,
            relatedExpenseId,
            note: 'Confirmed withdrawal did not complete; balances were not changed'
          }).catch(() => {})
        }
      }
      throw error
    } finally {
      await session.endSession()
    }
  },

  async decline(userId, email, input = {}) {
    const idempotencyKey = validateIdempotencyKey(input.idempotencyKey)
    const bucketName = String(input.bucket || '').trim()
    const [snapshot, buckets] = await Promise.all([
      guardrailsService.loadContext(userId, email),
      readBuckets(userId)
    ])
    const proposal = currentProposal(snapshot, buckets, bucketName)
    if (!proposal.cashShortfallMinor) return { declined: true, recorded: false, message: 'There is no current shortfall to review.' }
    if (!proposal.canWithdraw) return { declined: true, recorded: false, message: 'There are no savings available for a withdrawal.' }
    const existing = await SavingsTransaction.findOne({ userId, idempotencyKey }).lean()
    if (existing) return { declined: true, recorded: true, transaction: existing }
    const transaction = await SavingsTransaction.create({
      userId,
      type: 'withdrawal',
      amount: money(proposal.withdrawalMinor),
      amountMinor: proposal.withdrawalMinor,
      status: 'declined',
      consentStatus: 'declined',
      consentAt: new Date(),
      source: 'consented_withdrawal',
      bucket: proposal.savingsBucket,
      idempotencyKey,
      liquidityEventId: idempotencyKey,
      note: 'User declined the proposed savings withdrawal'
    })
    return { declined: true, recorded: true, transaction }
  },

  async history(userId) {
    const [transactions, buckets, rows] = await Promise.all([
      SavingsTransaction.find({ userId }).sort({ createdAt: -1 }).limit(100).lean(),
      readBuckets(userId),
      SavingsTransaction.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(userId), ...completedFilter } },
        { $group: { _id: '$type', amountMinor: { $sum: amountExpr } } }
      ])
    ])
    const balanceMinor = Math.max(0, (rows.find(row => row._id === 'deposit')?.amountMinor || 0) - (rows.find(row => row._id === 'withdrawal')?.amountMinor || 0))
    const pending = transactions.filter(row => row.status === 'pending' && row.type === 'deposit').reduce((sum, row) => sum + (row.amountMinor || 0), 0)
    return { balance: money(balanceMinor), pendingSavings: money(pending), buckets: buckets.map(bucket => ({ name: bucket.name, balance: money(bucket.balanceMinor) })), transactions }
  },

  async deposit(userId, input = {}) {
    const type = String(input.type || '')
    if (type === 'withdrawal') throw Object.assign(new Error('Savings withdrawals need an individual consent confirmation.'), { status: 403 })
    if (type !== 'deposit') throw Object.assign(new Error('Choose a savings deposit.'), { status: 400 })
    const amount = Number(input.amount)
    const amountMinor = Math.round(amount * 100)
    const note = String(input.note || '').trim()
    const bucket = String(input.bucket || 'General Savings').trim() || 'General Savings'
    if (!Number.isFinite(amount) || amountMinor < 1 || amount > 10000000 || Math.abs(amount * 100 - amountMinor) > 0.00001) throw Object.assign(new Error('Enter a deposit up to ₹10,000,000 with no more than two decimal places.'), { status: 400 })
    if (note.length > 120) throw Object.assign(new Error('Notes must be 120 characters or fewer.'), { status: 400 })
    if (bucket.length > 60) throw Object.assign(new Error('Bucket name must be 60 characters or fewer.'), { status: 400 })
    const transaction = await SavingsTransaction.create({ userId, type, amount: money(amountMinor), amountMinor, status: 'completed', note, bucket })
    await MicroSavingsRule.updateOne({ userId }, { $inc: { ledgerRevision: 1 } }, { upsert: true })
    return transaction
  }
}

export { presentProposal }
