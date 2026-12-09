import mongoose from 'mongoose'
import { Profile } from '../models/Profile.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { transactionRepository } from '../repositories/transaction.repository.js'
import { transactionService } from './transaction.service.js'
import { calculateCashFlow } from './cashflow-calculator.js'

export const cashFlowService = {
  async get(userId, email, now = new Date()) {
    const summary = await transactionService.summary(userId, email)
    const objectId = new mongoose.Types.ObjectId(userId)
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const start = new Date(today.getTime() - 29 * 86400000)
    const tomorrow = new Date(today.getTime() + 86400000)
    const paidFilter = { $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }
    const [transactions, profile, savingsTransactions] = await Promise.all([
      transactionRepository.aggregate([
        { $match: { userId: objectId, transactionDate: { $gte: start, $lt: tomorrow }, ...paidFilter } },
        { $project: { type: 1, amountMinor: 1, transactionDate: 1, category: 1 } },
        { $sort: { transactionDate: 1 } }
      ]),
      Profile.findOne({ $or: [{ userId: objectId }, { email }] }).select('allowance stipend fixedBills savingsGoal').lean(),
      SavingsTransaction.find({ userId: objectId, createdAt: { $gte: start, $lt: tomorrow } }).select('type amount amountMinor createdAt').lean()
    ])
    return calculateCashFlow({ now, summary, profile: profile || {}, transactions, savingsTransactions })
  }
}
