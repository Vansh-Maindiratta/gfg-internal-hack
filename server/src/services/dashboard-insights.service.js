import mongoose from 'mongoose'
import { Profile } from '../models/Profile.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { SproutPointEvent } from '../models/SproutPointEvent.js'
import { Transaction } from '../models/Transaction.js'
import { buildBudgetAlerts, buildMonthlyReport, buildSpendingPersonality, detectRecurringExpenses } from './financial-insights-core.js'
import { getFinancialMonthWindow } from './financial-period.js'

const amountExpr = { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] }
const completedSavings = { $or: [{ status: 'completed' }, { status: { $exists: false } }] }

function detectUnusualEvents(rows, now) {
  const baselineStart = new Date(now)
  baselineStart.setDate(baselineStart.getDate() - 180)
  const recentStart = new Date(now)
  recentStart.setDate(recentStart.getDate() - 30)
  const baselineByCategory = new Map()
  for (const row of rows) {
    const date = new Date(row.transactionDate)
    if (date < baselineStart || date >= recentStart) continue
    const list = baselineByCategory.get(row.category) || []
    list.push(row.amountMinor)
    baselineByCategory.set(row.category, list)
  }
  const result = []
  for (const row of rows) {
    if (new Date(row.transactionDate) < recentStart) continue
    const history = baselineByCategory.get(row.category) || []
    if (history.length < 4) continue
    const sorted = [...history].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    const typical = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    if (row.amountMinor < Math.max(100000, typical * 3)) continue
    result.push({
      merchant: row.merchant || row.description || row.category,
      category: row.category,
      amount: Number((row.amountMinor / 100).toFixed(2)),
      date: new Date(row.transactionDate).toISOString(),
      typicalAmount: Number((typical / 100).toFixed(2)),
      explanation: 'This paid expense is at least three times the recent median for its category.'
    })
  }
  return result.sort((a, b) => b.amount - a.amount).slice(0, 3)
}

export const dashboardInsightsService = {
  async get(userId, summary, now = new Date()) {
    const objectId = new mongoose.Types.ObjectId(userId)
    const recentStart = new Date(now)
    recentStart.setDate(recentStart.getDate() - 180)
    const { monthKey, monthStart } = getFinancialMonthWindow(now)
    const [rows, savingsRows, profile, lifetimeDeposits, priorMonths, savedBadges] = await Promise.all([
      Transaction.find({
        userId: objectId,
        transactionDate: { $gte: recentStart },
        $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }]
      }).select('type paymentStatus amountMinor category merchant description transactionDate').lean(),
      SavingsTransaction.aggregate([
        { $match: { userId: objectId, ...completedSavings, createdAt: { $gte: monthStart } } },
        { $group: { _id: '$type', amountMinor: { $sum: amountExpr } } }
      ]),
      Profile.findOne({ userId: objectId }).select('categoryBudgets budgetAlertThresholds allowance stipend fixedBills').lean(),
      SavingsTransaction.aggregate([
        { $match: { userId: objectId, type: 'deposit', ...completedSavings } },
        { $group: { _id: null, amountMinor: { $sum: amountExpr } } }
      ]),
      Transaction.aggregate([
        { $match: { userId: objectId, transactionDate: { $lt: monthStart }, type: 'expense', $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] } },
        { $group: {
          _id: { $dateToString: { date: '$transactionDate', format: '%Y-%m', timezone: 'Asia/Kolkata' } },
          expenseMinor: { $sum: '$amountMinor' }
        } }
      ]),
      SproutPointEvent.find({ userId: objectId, eventType: 'badge' }).select('badgeId').lean()
    ])
    const deposits = savingsRows.find(row => row._id === 'deposit')?.amountMinor || 0
    const withdrawals = savingsRows.find(row => row._id === 'withdrawal')?.amountMinor || 0
    const savingsThisMonth = Number((Math.max(0, deposits - withdrawals) / 100).toFixed(2))
    const currentStart = monthStart
    const currentRows = rows.filter(row => new Date(row.transactionDate) >= currentStart && row.type === 'expense')
    const budgets = profile?.categoryBudgets || {}
    const thresholds = profile?.budgetAlertThresholds?.length ? profile.budgetAlertThresholds : [50, 75, 90]
    const unusualEvents = detectUnusualEvents(rows.filter(row => row.type === 'expense'), now)
    const configuredIncome = Number(profile?.allowance || 0) + Number(profile?.stipend || 0)
    const hasCompletedBudgetMonth = configuredIncome > 0 && priorMonths.some(row => (Number(row.expenseMinor || 0) / 100) + Number(profile?.fixedBills || 0) <= configuredIncome)
    const badgeIds = new Set((savedBadges || []).map(item => item.badgeId).filter(Boolean))
    const milestoneCandidates = [
      Number(lifetimeDeposits[0]?.amountMinor || 0) >= 50000 && !badgeIds.has('first-500-saved')
        ? { badgeId: 'first-500-saved', title: 'First ₹500 saved', description: 'Your completed savings contributions have reached ₹500.' }
        : null,
      hasCompletedBudgetMonth && !badgeIds.has('first-month-within-budget')
        ? { badgeId: 'first-month-within-budget', title: 'First month within budget', description: 'A completed month’s paid spending stayed within your current plan.' }
        : null
    ].filter(Boolean)
    for (const item of milestoneCandidates) {
      try {
        await SproutPointEvent.create({ userId: objectId, eventKey: `badge:${item.badgeId}`, eventType: 'badge', points: 0, badgeId: item.badgeId, title: `${item.title} badge unlocked`, description: item.description })
        badgeIds.add(item.badgeId)
      } catch (error) { if (error.code !== 11000) throw error; badgeIds.add(item.badgeId) }
    }
    return {
      recurringExpenses: detectRecurringExpenses(rows, now),
      spendingPersonality: buildSpendingPersonality({ transactions: currentRows, categorySpending: summary.categorySpending, savingsThisMonth }),
      monthlyReport: buildMonthlyReport({ summary, savingsThisMonth, unusualEvents, now }),
      budgetAlerts: buildBudgetAlerts({ categorySpending: summary.categorySpending, budgets, thresholds }),
      budgetSettings: { categoryBudgets: budgets instanceof Map ? Object.fromEntries(budgets) : budgets, alertThresholds: thresholds },
      financialMilestones: [
        { id: 'first-500-saved', name: 'First ₹500 saved', unlocked: badgeIds.has('first-500-saved') },
        { id: 'consistent-saver', name: 'Seven-day streak', unlocked: badgeIds.has('consistent-saver') },
        { id: 'goal-getter', name: 'Savings goal completed', unlocked: badgeIds.has('goal-getter') },
        { id: 'first-month-within-budget', name: 'First month within budget', unlocked: badgeIds.has('first-month-within-budget') }
      ]
    }
  }
}
