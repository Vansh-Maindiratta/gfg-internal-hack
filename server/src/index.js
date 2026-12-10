import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import mongoose from 'mongoose'
import passport from 'passport'
import { fileURLToPath } from 'node:url'
import { Profile } from './models/Profile.js'
import { SavingsTransaction } from './models/SavingsTransaction.js'
import { configurePassport } from './config/passport.js'
import { requireAuth } from './middleware/auth.js'
import authRoutes, { getSafeClientUrl } from './routes/auth.js'
import transactionRoutes from './routes/transactions.js'
import microSavingsRoutes from './routes/micro-savings.js'
import { dashboardSummary } from './controllers/transaction.controller.js'
import { getCashFlow } from './controllers/cashflow.controller.js'
import investmentRoutes from './routes/investment.js'
import guardrailsRoutes from './routes/guardrails.js'

export function createApp() {
  const app = express()

  app.use(cors({
    origin: getSafeClientUrl(),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }))
  app.use(express.json({ limit: '2mb' }))

  configurePassport(passport)
  app.use(passport.initialize())

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' })
  })

  app.use('/api/auth', authRoutes)
  app.use('/api/transactions', transactionRoutes)
  app.use('/api/micro-savings', microSavingsRoutes)
  app.use('/api/investment', investmentRoutes)
  app.use('/api/guardrails', guardrailsRoutes)
  app.get('/api/dashboard/summary', requireAuth, dashboardSummary)
  app.get('/api/finance/cash-flow', requireAuth, getCashFlow)

  app.get('/api/profile', requireAuth, async (request, response) => {
    try {
      const profile = await Profile.findOne({
        $or: [{ userId: request.user.id }, { email: request.user.email }]
      })
      return response.status(200).json({ profile: profile || null })
    } catch {
      return response.status(500).json({ message: 'Could not load your profile.' })
    }
  })

  app.post('/api/profile', requireAuth, async (request, response) => {
    try {
      const { name, allowance, stipend = 0, fixedBills, savingsGoal } = request.body
      const email = request.user.email
      const profileName = String(name || request.user.name || '').trim()

      const profile = await Profile.findOneAndUpdate(
        { email },
        {
          userId: request.user.id,
          name: profileName,
          email,
          allowance,
          stipend,
          fixedBills,
          savingsGoal,
          openingBalance: Number(request.body.openingBalance || 0)
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      )
      return response.status(200).json({ message: 'Profile saved', profile })
    } catch (error) {
      if (error.name === 'ValidationError' || error.name === 'CastError') {
        return response.status(400).json({ message: 'Check the profile details and enter valid values.' })
      }
      return response.status(500).json({ message: 'Could not save the profile.' })
    }
  })

  app.get('/api/savings', requireAuth, async (request, response) => {
    try {
      const oid = new mongoose.Types.ObjectId(request.user.id)
      const [transactions, totals, bucketRows] = await Promise.all([
        SavingsTransaction.find({ userId: request.user.id }).sort({ createdAt: -1 }).limit(100),
        SavingsTransaction.aggregate([
          { $match: { userId: oid } },
          { $group: {
            _id: null,
            deposits: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, '$amount', 0] } },
            withdrawals: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, '$amount', 0] } }
          } }
        ]).then(rows => rows[0] || {}),
        SavingsTransaction.aggregate([
          { $match: { userId: oid } },
          { $group: {
            _id: { $ifNull: ['$bucket', 'General Savings'] },
            deposits: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, '$amount', 0] } },
            withdrawals: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, '$amount', 0] } }
          } }
        ])
      ])
      const buckets = bucketRows.map(row => ({ name: row._id || 'General Savings', balance: Math.max(0, Number(((row.deposits || 0) - (row.withdrawals || 0)).toFixed(2))) }))
      return response.json({ balance: Math.max(0, Number(((totals?.deposits || 0) - (totals?.withdrawals || 0)).toFixed(2))), buckets, transactions })
    } catch {
      return response.status(500).json({ message: 'Could not load your savings transactions.' })
    }
  })

  app.post('/api/savings', requireAuth, async (request, response) => {
    try {
      const type = String(request.body.type || '')
      const amount = Number(request.body.amount)
      const note = String(request.body.note || '').trim()
      const bucket = String(request.body.bucket || 'General Savings').trim() || 'General Savings'
      if (!['deposit', 'withdrawal'].includes(type) || !Number.isFinite(amount) || amount < 1 || amount > 10000000 || !Number.isInteger(amount)) {
        return response.status(400).json({ message: 'Choose add or remove and enter a whole rupee amount from ₹1 to ₹10,000,000.' })
      }
      if (note.length > 120) return response.status(400).json({ message: 'Notes must be 120 characters or fewer.' })
      if (bucket.length > 60) return response.status(400).json({ message: 'Bucket name must be 60 characters or fewer.' })

      const [totals] = await SavingsTransaction.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(request.user.id) } },
        { $group: {
          _id: null,
          deposits: { $sum: { $cond: [{ $eq: ['$type', 'deposit'] }, '$amount', 0] } },
          withdrawals: { $sum: { $cond: [{ $eq: ['$type', 'withdrawal'] }, '$amount', 0] } }
        } }
      ])
      const balance = (totals?.deposits || 0) - (totals?.withdrawals || 0)
      if (type === 'withdrawal' && amount > balance) {
        return response.status(400).json({ message: 'There is not enough money in savings for that withdrawal.' })
      }
      const transaction = await SavingsTransaction.create({ userId: request.user.id, type, amount, amountMinor: amount * 100, note, bucket })
      return response.status(201).json({ transaction, balance: balance + (type === 'deposit' ? amount : -amount) })
    } catch (error) {
      if (error.name === 'ValidationError' || error.name === 'CastError') {
        return response.status(400).json({ message: 'Check the transaction details and try again.' })
      }
      return response.status(500).json({ message: 'Could not save your transaction.' })
    }
  })

  app.use((_request, response) => response.status(404).json({ message: 'Route not found.' }))

  app.use((error, _request, response, _next) => {
    const status = error.status || (error.code === 'LIMIT_FILE_SIZE' ? 413 : error instanceof mongoose.Error.ValidationError || error.name === 'MulterError' ? 400 : 500)
    if (status >= 500) console.error('Request failed:', error.message)
    response.status(status).json({ message: status >= 500 ? 'The request could not be completed.' : (error.code === 'LIMIT_FILE_SIZE' ? 'Uploaded file exceeds the 10 MB limit.' : error.message) })
  })

  return app
}

async function start() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing. Add it to server/.env.')
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is missing. Add it to server/.env.')

  const port = process.env.PORT || 5000
  const app = createApp()

  await mongoose.connect(process.env.MONGODB_URI)
  app.listen(port, () => console.log(`Server running at http://localhost:${port}`))
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isEntryPoint) {
  start().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
