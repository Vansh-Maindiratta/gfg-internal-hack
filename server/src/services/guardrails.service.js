import mongoose from 'mongoose'
import { Profile } from '../models/Profile.js'
import { Transaction } from '../models/Transaction.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { MicroSavingsRule } from '../models/MicroSavingsRule.js'
import { transactionService } from './transaction.service.js'
import { cashFlowService } from './cashflow.service.js'
import { investmentCategories } from './investment-core.js'
import { localMonthKey } from './micro-savings-core.js'
import { buildGuardrailSnapshot, evaluateGuardrailScenario } from './guardrails-core.js'

export const guardrailsService = {
  async loadContext(userId, email, now = new Date()) {
    const objectId = new mongoose.Types.ObjectId(userId)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

    const [summary, cashFlow, profile, unpaidRows, monthSavingsRows, microSavingsRule] = await Promise.all([
      transactionService.summary(userId, email),
      cashFlowService.get(userId, email, now),
      Profile.findOne({ $or: [{ userId: objectId }, { email }] })
        .select('allowance stipend fixedBills savingsGoal openingBalance')
        .lean(),
      Transaction.aggregate([
        { $match: { userId: objectId, type: 'expense', paymentStatus: 'unpaid' } },
        { $group: { _id: '$category', amountMinor: { $sum: '$amountMinor' }, count: { $sum: 1 } } }
      ]),
      SavingsTransaction.aggregate([
        {
          $match: {
            userId: objectId,
            type: 'deposit',
            reversed: { $ne: true },
            $or: [{ status: 'completed' }, { status: { $exists: false } }],
            createdAt: { $gte: monthStart }
          }
        },
        {
          $group: {
            _id: null,
            totalMinor: { $sum: { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] } }
          }
        }
      ]),
      MicroSavingsRule.findOne({ userId: objectId })
        .select('roundUpsEnabled streakRewardsEnabled monthlyCap monthlyAutoSavedMinor cashSafetyFloor capMonthKey timezone')
        .lean()
    ])

    const unpaidExpenses = unpaidRows.map(row => ({
      category: row._id,
      amount: Number(((row.amountMinor || 0) / 100).toFixed(2)),
      count: row.count || 0
    }))

    const monthSavingsDeposits = Number((((monthSavingsRows[0]?.totalMinor) || 0) / 100).toFixed(2))
    const currentMonthKey = localMonthKey(now, microSavingsRule?.timezone || 'Asia/Kolkata')
    const normalizedRule = microSavingsRule
      ? {
          ...microSavingsRule,
          monthlyAutoSavedMinor: microSavingsRule.capMonthKey === currentMonthKey
            ? microSavingsRule.monthlyAutoSavedMinor
            : 0
        }
      : null

    return buildGuardrailSnapshot({
      now,
      summary,
      profile: profile || {},
      unpaidExpenses,
      monthSavingsDeposits,
      microSavingsRule: normalizedRule,
      cashFlow
    })
  },

  async overview(userId, email) {
    const snapshot = await this.loadContext(userId, email)
    const baselineEvaluation = evaluateGuardrailScenario(snapshot, {
      monthlySaving: 0,
      monthlyInvestment: 0,
      oneTimeInvestment: 0,
      categoryId: snapshot.recommendations.saferCategory,
      horizonMonths: 12
    })

    return {
      snapshot,
      baseline: baselineEvaluation,
      investmentCategories
    }
  },

  async simulate(userId, email, input = {}) {
    const snapshot = await this.loadContext(userId, email)
    const simulation = evaluateGuardrailScenario(snapshot, input)
    return { snapshot, simulation }
  }
}
