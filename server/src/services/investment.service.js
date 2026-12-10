import mongoose from 'mongoose'
import { Profile } from '../models/Profile.js'
import { Transaction } from '../models/Transaction.js'
import { transactionService } from './transaction.service.js'
import { predictSavings } from './investment-ml-client.js'
import { investmentCategories, recommendInvestment, simulateInvestment } from './investment-core.js'

export const investmentService = {
  async overview(userId, email) {
    const objectId = new mongoose.Types.ObjectId(userId)
    const [summary, profile, unpaidRows] = await Promise.all([
      transactionService.summary(userId, email),
      Profile.findOne({ $or: [{ userId: objectId }, { email }] }).select('allowance stipend fixedBills savingsGoal').lean(),
      Transaction.aggregate([
        { $match: { userId: objectId, type: 'expense', paymentStatus: 'unpaid' } },
        { $group: { _id: '$category', amountMinor: { $sum: '$amountMinor' } } }
      ])
    ])
    const unpaidExpenses = unpaidRows.map(row => ({ category: row._id, amount: row.amountMinor / 100 }))
    const monthlyIncome = Number(profile?.allowance || 0) + Number(profile?.stipend || 0)
    let prediction = null
    let predictionError = ''
    try {
      const result = await predictSavings({
        monthly_income: Number(profile?.allowance || 0),
        additional_income: Number(profile?.stipend || 0),
        category_spending: Object.fromEntries((summary.categorySpending || []).map(item => [item.category, item.amount]))
      })
      prediction = {
        predictedMonthlySavings: Number(result.predicted_savings),
        predictedSavingsRate: Number(result.savings_rate),
        modelVersion: result.model_version,
        evaluation: result.evaluation
      }
    } catch {
      predictionError = 'Savings prediction service is unavailable.'
    }

    const baselineMonthlySavings = Math.max(0, summary.monthlyBudgetRemaining)
    const finance = { summary, profile: profile || {}, unpaidExpenses, prediction, predictionError, baselineMonthlySavings }
    return {
      overview: {
        monthlyIncome: round(monthlyIncome),
        loggedMonthlyIncome: round(summary.monthlyIncome),
        monthlyExpenses: round(summary.monthlyExpenses),
        currentAvailableBalance: round(summary.currentBalance),
        actualSavings: round(summary.savingsBalance),
        baselineMonthlySavings: round(baselineMonthlySavings),
        actualMonthlyNetCashFlow: round(summary.monthlyIncome - summary.monthlyExpenses),
        fixedBills: round(profile?.fixedBills || 0),
        unpaidObligations: round(unpaidExpenses.reduce((sum, item) => sum + item.amount, 0)),
        monthToDateCategorySpending: summary.categorySpending || []
      },
      prediction,
      predictionError,
      model: { version: prediction?.modelVersion || 'student-savings-linear-regression-v1', evaluation: prediction?.evaluation || null },
      investmentCategories,
      _finance: finance
    }
  },

  async recommendation(userId, email, options) {
    const data = await this.overview(userId, email)
    const result = recommendInvestment(data._finance, options)
    return { recommendation: result }
  },

  simulate: input => simulateInvestment(input)
}

const round = value => Number(Number(value || 0).toFixed(2))
