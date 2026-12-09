import mongoose from 'mongoose'
import { transactionRepository as repository } from '../repositories/transaction.repository.js'
import { Profile } from '../models/Profile.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { microSavingsService } from './micro-savings.service.js'

const allowedCategories = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Savings', 'Salary', 'Allowance', 'Other']
const roundMoney = value => Math.round(value * 100)

function normalize(input, partial = false) {
  const data = {}
  if (!partial || input.amount !== undefined) {
    const amount = Number(input.amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) throw Object.assign(new Error('Amount must be a positive value up to ₹1,000,000,000.'), { status: 400 })
    data.amountMinor = roundMoney(amount)
  }
  for (const key of ['type', 'category']) {
    if (input[key] !== undefined) data[key] = String(input[key]).trim()
    else if (!partial) data[key] = ''
  }
  if (data.type && !['income', 'expense'].includes(data.type)) throw Object.assign(new Error('Choose income or expense.'), { status: 400 })
  if (input.paymentStatus !== undefined) {
    data.paymentStatus = String(input.paymentStatus)
    if (!['paid', 'unpaid', 'unknown'].includes(data.paymentStatus)) throw Object.assign(new Error('Choose paid, unpaid, or unknown status.'), { status: 400 })
  } else if (!partial) data.paymentStatus = 'paid'
  if (data.category && !allowedCategories.includes(data.category)) throw Object.assign(new Error('Choose a supported category.'), { status: 400 })
  const stringFields = { description: 120, merchant: 120, transactionTime: 8, paymentMethod: 40, transactionReference: 100, notes: 500 }
  for (const [key, max] of Object.entries(stringFields)) {
    if (input[key] !== undefined) {
      data[key] = String(input[key] || '').trim()
      if (data[key].length > max) throw Object.assign(new Error(`${key} is too long.`), { status: 400 })
    } else if (!partial) data[key] = ''
  }
  if (input.transactionDate !== undefined) {
    const dateInput = String(input.transactionDate)
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateInput) ? new Date(`${dateInput}T12:00:00.000Z`) : new Date(dateInput)
    if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 86400000) throw Object.assign(new Error('Enter a valid transaction date.'), { status: 400 })
    data.transactionDate = date
  } else if (!partial) data.transactionDate = new Date()
  if (input.source !== undefined && ['manual', 'ocr', 'import'].includes(input.source)) data.source = input.source
  if (!partial && (!data.type || !data.category)) throw Object.assign(new Error('Transaction type and category are required.'), { status: 400 })
  return data
}

function present(transaction) {
  return { ...transaction, amount: Number((transaction.amountMinor / 100).toFixed(2)) }
}

export const transactionService = {
  async list(userId, query) {
    const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1)
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || '20', 10) || 20))
    const filter = { userId }
    if (['income', 'expense'].includes(query.type)) filter.type = query.type
    if (allowedCategories.includes(query.category)) filter.category = query.category
    if (query.from || query.to) {
      filter.transactionDate = {}
      if (query.from) {
        const from = new Date(`${query.from}T00:00:00.000Z`)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(query.from) || !Number.isFinite(from.getTime())) throw Object.assign(new Error('Enter a valid start date.'), { status: 400 })
        filter.transactionDate.$gte = from
      }
      if (query.to) {
        const to = new Date(`${query.to}T23:59:59.999Z`)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(query.to) || !Number.isFinite(to.getTime())) throw Object.assign(new Error('Enter a valid end date.'), { status: 400 })
        filter.transactionDate.$lte = to
      }
      if (filter.transactionDate.$gte && filter.transactionDate.$lte && filter.transactionDate.$gte > filter.transactionDate.$lte) throw Object.assign(new Error('Start date must be before end date.'), { status: 400 })
    }
    if (query.search) filter.$or = ['merchant', 'description', 'notes'].map(field => ({ [field]: { $regex: String(query.search).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }))
    const [rows, total] = await Promise.all([repository.list(filter, page, limit), repository.count(filter)])
    return { transactions: rows.map(present), page, limit, total, pages: Math.ceil(total / limit) }
  },
  async get(userId, id) {
    if (!mongoose.isValidObjectId(id)) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    const transaction = await repository.find({ userId }, id)
    if (!transaction) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    return present(transaction.toObject())
  },
  async create(userId, input, email = null) {
    const data = normalize(input)
    data.userId = userId
    try {
      const transaction = (await repository.create(data)).toObject()
      let microSavings = null
      try { microSavings = await microSavingsService.onTransactionCreated(userId, email, transaction) }
      catch (error) { console.error('Micro-savings processing failed:', error.message); microSavings = { warning: 'Transaction saved, but automatic savings could not be processed.' } }
      return { ...present(transaction), ...(microSavings ? { microSavings } : {}) }
    }
    catch (error) { if (error.code === 11000) throw Object.assign(new Error('This transaction reference already exists.'), { status: 409 }); throw error }
  },
  async update(userId, id, input, email = null) {
    if (!mongoose.isValidObjectId(id)) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    const transaction = await repository.find({ userId }, id)
    if (!transaction) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    const previous = transaction.toObject()
    try {
      const updated = (await repository.update(transaction, normalize(input, true))).toObject()
      const microSavings = await microSavingsService.reconcileExpense(userId, email, updated, previous)
      return { ...present(updated), ...(microSavings ? { microSavings } : {}) }
    }
    catch (error) { if (error.code === 11000) throw Object.assign(new Error('This transaction reference already exists.'), { status: 409 }); throw error }
  },
  async remove(userId, id, email = null) {
    if (!mongoose.isValidObjectId(id)) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    const transaction = await repository.find({ userId }, id)
    if (!transaction) throw Object.assign(new Error('Transaction not found.'), { status: 404 })
    const previous = transaction.toObject()
    await microSavingsService.reconcileExpense(userId, email, { ...previous, type: 'income' }, previous)
    await repository.remove(transaction)
    await microSavingsService.reconcileExpense(userId, email, { ...previous, type: 'income' }, previous)
  },
  async potentialDuplicates(userId, inputs) {
    if (!Array.isArray(inputs) || inputs.length > 500) throw Object.assign(new Error('Check up to 500 rows at a time.'), { status: 400 })
    const results = []
    for (let index = 0; index < inputs.length; index += 1) {
      try {
        const data = normalize(inputs[index])
        const day = new Date(data.transactionDate); day.setUTCHours(0, 0, 0, 0)
        const nextDay = new Date(day); nextDay.setUTCDate(nextDay.getUTCDate() + 1)
        const baseFilter = { userId, type: data.type, amountMinor: data.amountMinor, transactionDate: { $gte: day, $lt: nextDay } }
        const filter = data.transactionReference ? { userId, $or: [baseFilter, { transactionReference: data.transactionReference }] } : baseFilter
        const candidates = await repository.potentialDuplicates(filter)
        const merchant = String(data.merchant || data.description || '').trim().toLowerCase()
        const matched = candidates.filter(item => {
          if (data.transactionReference && item.transactionReference === data.transactionReference) return true
          const existingMerchant = String(item.merchant || item.description || '').trim().toLowerCase()
          return !merchant || !existingMerchant || merchant === existingMerchant
        })
        if (matched.length) results.push({ rowIndex: index, candidates: matched.map(item => ({ id: item._id, merchant: item.merchant || item.description, amount: item.amountMinor / 100, date: item.transactionDate, reference: item.transactionReference })) })
      } catch { /* Invalid/incomplete rows remain visible in the CSV preview for correction. */ }
    }
    return results
  },
  async createMany(userId, inputs, email = null) {
    if (!Array.isArray(inputs) || inputs.length > 500) throw Object.assign(new Error('Import up to 500 transactions at a time.'), { status: 400 })
    const results = []
    for (let index = 0; index < inputs.length; index += 1) {
      try { results.push({ index, success: true, transaction: await this.create(userId, { ...inputs[index], source: 'import' }, email) }) }
      catch (error) { results.push({ index, success: false, message: error.message }) }
    }
    return { results, imported: results.filter(item => item.success).length, failed: results.filter(item => !item.success).length }
  },
  async summary(userId, email) {
    const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0)
    const oid = new mongoose.Types.ObjectId(userId)
    const paidFilter = { $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }
    const [totals = {}, current = {}, categories = [], profile, savings = []] = await Promise.all([
      repository.aggregate([{ $match: { userId: oid, ...paidFilter } }, { $group: { _id: '$type', total: { $sum: '$amountMinor' } } }]),
      repository.aggregate([{ $match: { userId: oid, transactionDate: { $gte: start }, ...paidFilter } }, { $group: { _id: '$type', total: { $sum: '$amountMinor' } } }]),
      repository.aggregate([{ $match: { userId: oid, type: 'expense', transactionDate: { $gte: start }, ...paidFilter } }, { $group: { _id: '$category', total: { $sum: '$amountMinor' } } }, { $sort: { total: -1 } }]),
      Profile.findOne({ $or: [{ userId: oid }, { email }] }).lean(),
      SavingsTransaction.aggregate([
        { $match: { userId: oid } },
        { $group: { _id: '$type', totalMinor: { $sum: { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] } } } }
      ])
    ])
    const totalOf = (arr, type) => (arr.find(row => row._id === type)?.total || 0) / 100
    const openingBalance = Number(profile?.openingBalance || 0)
    const savingsBalance = ((savings.find(row => row._id === 'deposit')?.totalMinor || 0) - (savings.find(row => row._id === 'withdrawal')?.totalMinor || 0)) / 100
    const monthlyIncome = totalOf(current, 'income')
    const monthlyExpenses = totalOf(current, 'expense')
    const budgetIncome = Number(profile?.allowance || 0) + Number(profile?.stipend || 0)
    const monthlyBudgetRemaining = budgetIncome - Number(profile?.fixedBills || 0) - monthlyExpenses
    const daysRemaining = Math.max(1, new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate() - new Date().getDate() + 1)
    return { openingBalance, lifetimeIncome: totalOf(totals, 'income'), lifetimeExpenses: totalOf(totals, 'expense'), savingsBalance, currentBalance: openingBalance + totalOf(totals, 'income') - totalOf(totals, 'expense') - savingsBalance, monthlyIncome, monthlyExpenses, budgetIncome, monthlyBudgetRemaining, dailySafeToSpend: Math.max(0, monthlyBudgetRemaining) / daysRemaining, categorySpending: categories.map(row => ({ category: row._id, amount: row.total / 100 })) }
  }
}
