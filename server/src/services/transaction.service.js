import mongoose from 'mongoose'
import { transactionRepository as repository } from '../repositories/transaction.repository.js'
import { Profile } from '../models/Profile.js'
import { SavingsTransaction } from '../models/SavingsTransaction.js'
import { MicroSavingsEvent } from '../models/MicroSavingsEvent.js'
import { microSavingsService } from './micro-savings.service.js'
import { getFinancialMonthWindow } from './financial-period.js'

const allowedCategories = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Savings', 'Salary', 'Allowance', 'Scholarship', 'Gift', 'Refund', 'Other']
const roundMoney = value => Math.round(value * 100)
const formatMinor = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value / 100)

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
  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags) || input.tags.length > 8 || input.tags.some(tag => typeof tag !== 'string' || tag.trim().length > 24)) {
      throw Object.assign(new Error('Use up to 8 tags, each 24 characters or fewer.'), { status: 400 })
    }
    data.tags = [...new Set(input.tags.map(tag => tag.trim()).filter(Boolean))]
  } else if (!partial) data.tags = []
  if ((!partial || input.paymentMethod !== undefined) && input.source !== 'import' && !data.paymentMethod) {
    throw Object.assign(new Error('Payment method is required.'), { status: 400 })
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
    const ids = rows.map(row => row._id)
    const [roundUps, events] = ids.length ? await Promise.all([
      SavingsTransaction.find({ userId, linkedTransactionId: { $in: ids }, source: 'round_up' }).lean(),
      MicroSavingsEvent.find({ userId, linkedTransactionId: { $in: ids }, eventType: 'round_up' }).sort({ createdAt: -1 }).lean()
    ]) : [[], []]
    const savingsById = new Map(roundUps.map(row => [String(row.linkedTransactionId), row]))
    const eventsById = new Map()
    for (const event of events) if (!eventsById.has(String(event.linkedTransactionId))) eventsById.set(String(event.linkedTransactionId), event)
    const transactions = rows.map(row => {
      const transaction = present(row)
      const saving = savingsById.get(String(row._id))
      const event = eventsById.get(String(row._id))
      if (row.type !== 'expense' || (!saving && !event)) return transaction
      const reversed = event?.outcome === 'reversed' || saving?.reversed === true || saving?.status === 'reversed'
      const skipped = event?.outcome === 'skipped'
      const status = reversed ? 'reversed' : skipped ? 'skipped' : saving?.status || (event?.outcome === 'deposited' ? 'completed' : 'pending')
      const savedMinor = status === 'completed' ? (saving?.amountMinor ?? event?.amountMinor ?? 0) : 0
      const savedAmount = Number((savedMinor / 100).toFixed(2))
      transaction.roundUp = {
        purchaseAmount: transaction.amount,
        increment: saving?.roundUpIncrement ?? event?.roundUpIncrement ?? null,
        savedAmount,
        cashImpact: Number((transaction.amount + savedAmount).toFixed(2)),
        bucket: saving?.bucket || event?.bucket || 'Short-Term Savings',
        status,
        reason: event?.reason || '',
        label: status === 'completed' ? `${formatMinor(savedMinor)} saved automatically through Round-Ups` : status === 'reversed' ? 'Round-up reversed' : status === 'skipped' ? 'Round-up not transferred' : 'Round-up transfer pending'
      }
    })
    return { transactions, page, limit, total, pages: Math.ceil(total / limit) }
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
    await repository.remove(transaction)
    return microSavingsService.reconcileExpense(userId, email, { ...previous, type: 'income' }, previous)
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
    const now = new Date()
    const { monthStart: start, daysRemaining } = getFinancialMonthWindow(now)
    const oid = new mongoose.Types.ObjectId(userId)
    const paidFilter = { $or: [{ paymentStatus: 'paid' }, { paymentStatus: { $exists: false } }] }
    const completedSavings = { $or: [{ status: 'completed' }, { status: { $exists: false } }] }
    const [totals = [], current = [], categories = [], profile, savings = [], pendingSavings = []] = await Promise.all([
      repository.aggregate([{ $match: { userId: oid, ...paidFilter } }, { $group: { _id: '$type', total: { $sum: '$amountMinor' } } }]),
      repository.aggregate([{ $match: { userId: oid, transactionDate: { $gte: start }, ...paidFilter } }, { $group: { _id: '$type', total: { $sum: '$amountMinor' } } }]),
      repository.aggregate([{ $match: { userId: oid, type: 'expense', transactionDate: { $gte: start }, ...paidFilter } }, { $group: { _id: '$category', total: { $sum: '$amountMinor' } } }, { $sort: { total: -1 } }]),
      Profile.findOne({ $or: [{ userId: oid }, { email }] }).lean(),
      SavingsTransaction.aggregate([
        { $match: { userId: oid, ...completedSavings } },
        { $group: { _id: '$type', totalMinor: { $sum: { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] } } } }
      ]),
      SavingsTransaction.aggregate([
        { $match: { userId: oid, status: 'pending', type: 'deposit' } },
        { $group: { _id: null, totalMinor: { $sum: { $ifNull: ['$amountMinor', { $round: [{ $multiply: ['$amount', 100] }, 0] }] } } } }
      ])
    ])
    const totalOfMinor = (arr, type) => arr.find(row => row._id === type)?.total || 0
    const asMoney = value => Number((value / 100).toFixed(2))
    const openingBalanceMinor = roundMoney(profile?.openingBalance || 0)
    const lifetimeIncomeMinor = totalOfMinor(totals, 'income')
    const lifetimeExpensesMinor = totalOfMinor(totals, 'expense')
    const savingsBalanceMinor = Math.max(0, (savings.find(row => row._id === 'deposit')?.totalMinor || 0) - (savings.find(row => row._id === 'withdrawal')?.totalMinor || 0))
    const monthlyIncomeMinor = totalOfMinor(current, 'income')
    const monthlyExpensesMinor = totalOfMinor(current, 'expense')
    const budgetIncomeMinor = roundMoney(profile?.allowance || 0) + roundMoney(profile?.stipend || 0)
    const categorySpending = categories.map(row => ({ category: row._id, amount: asMoney(row.total) }))
    const fixedBillsMinor = roundMoney(profile?.fixedBills || 0)
    const savingsGoalMinor = roundMoney(profile?.savingsGoal || 0)
    const monthlyBudgetRemainingMinor = budgetIncomeMinor - fixedBillsMinor - monthlyExpensesMinor
    const openingBalance = asMoney(openingBalanceMinor)
    const savingsBalance = asMoney(savingsBalanceMinor)
    const monthlyIncome = asMoney(monthlyIncomeMinor)
    const monthlyExpenses = asMoney(monthlyExpensesMinor)
    const budgetIncome = asMoney(budgetIncomeMinor)
    const monthlyBudgetRemaining = asMoney(monthlyBudgetRemainingMinor)
    const budgetConfigured = budgetIncome > 0
    const essentialPaidMinor = categories.filter(item => ['Housing', 'Education', 'Health'].includes(item._id)).reduce((total, item) => total + item.total, 0)
    const discretionaryBudgetMinor = Math.max(0, budgetIncomeMinor - fixedBillsMinor - savingsGoalMinor)
    const discretionaryExpensesMinor = Math.max(0, monthlyExpensesMinor - essentialPaidMinor)
    const remainingDiscretionaryBudgetMinor = Math.max(0, discretionaryBudgetMinor - discretionaryExpensesMinor)
    const remainingFixedBillsMinor = Math.max(0, fixedBillsMinor - essentialPaidMinor)
    const currentBalanceMinor = openingBalanceMinor + lifetimeIncomeMinor - lifetimeExpensesMinor - savingsBalanceMinor
    const currentBalance = asMoney(currentBalanceMinor)
    const totalMoney = asMoney(currentBalanceMinor + savingsBalanceMinor)
    const dailySafeToSpend = budgetConfigured
      ? asMoney(Math.floor(Math.max(0, Math.min(remainingDiscretionaryBudgetMinor, Math.max(0, currentBalanceMinor - remainingFixedBillsMinor))) / daysRemaining))
      : null
    return { openingBalance, lifetimeIncome: asMoney(lifetimeIncomeMinor), lifetimeExpenses: asMoney(lifetimeExpensesMinor), savingsBalance, totalMoney, pendingSavings: asMoney(pendingSavings[0]?.totalMinor || 0), currentBalance, monthlyIncome, monthlyExpenses, budgetIncome, savingsGoal: asMoney(savingsGoalMinor), monthlyBudgetRemaining, budgetConfigured, dailySafeToSpend, categorySpending }
  }
}
