import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import mongoose from 'mongoose'
import passport from 'passport'
import { fileURLToPath } from 'node:url'
import { Profile } from './models/Profile.js'
import { configurePassport } from './config/passport.js'
import { requireAuth } from './middleware/auth.js'
import authRoutes, { getSafeClientUrl } from './routes/auth.js'
import transactionRoutes from './routes/transactions.js'
import microSavingsRoutes from './routes/micro-savings.js'
import { getCashFlow } from './controllers/cashflow.controller.js'
import investmentRoutes from './routes/investment.js'
import guardrailsRoutes from './routes/guardrails.js'
import savingsRoutes from './routes/savings.js'
import { dashboardInsightsService } from './services/dashboard-insights.service.js'
import { transactionService } from './services/transaction.service.js'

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
  app.use('/api/savings', savingsRoutes)
  app.get('/api/dashboard/summary', requireAuth, async (request, response, next) => {
    try {
      const summary = await transactionService.summary(request.user.id, request.user.email)
      return response.json({ ...summary, ...await dashboardInsightsService.get(request.user.id, summary) })
    } catch (error) { return next(error) }
  })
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

  app.get('/api/profile/budgets', requireAuth, async (request, response) => {
    try {
      const profile = await Profile.findOne({ $or: [{ userId: request.user.id }, { email: request.user.email }] }).select('categoryBudgets budgetAlertThresholds').lean()
      const categoryBudgets = profile?.categoryBudgets instanceof Map ? Object.fromEntries(profile.categoryBudgets) : (profile?.categoryBudgets || {})
      return response.json({ categoryBudgets, alertThresholds: profile?.budgetAlertThresholds?.length ? profile.budgetAlertThresholds : [50, 75, 90] })
    } catch {
      return response.status(500).json({ message: 'Could not load category budgets.' })
    }
  })

  app.put('/api/profile/budgets', requireAuth, async (request, response) => {
    try {
      const allowed = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Other']
      const input = request.body?.categoryBudgets
      const thresholdsInput = request.body?.alertThresholds
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) {
        return response.status(400).json({ message: 'Choose supported expense categories for your monthly budgets.' })
      }
      const categoryBudgets = {}
      for (const [category, rawAmount] of Object.entries(input)) {
        const amount = Number(rawAmount)
        const amountMinor = Math.round(amount * 100)
        if (!Number.isFinite(amount) || amount < 0 || amount > 10000000 || Math.abs(amount * 100 - amountMinor) > 0.00001) {
          return response.status(400).json({ message: 'Budgets must be non-negative rupee amounts with up to two decimal places.' })
        }
        if (amountMinor > 0) categoryBudgets[category] = amountMinor / 100
      }
      if (!Array.isArray(thresholdsInput) || thresholdsInput.some(value => ![50, 75, 90].includes(Number(value)))) {
        return response.status(400).json({ message: 'Choose one or more budget alert thresholds: 50%, 75%, or 90%.' })
      }
      const alertThresholds = [...new Set(thresholdsInput.map(Number))].sort((a, b) => a - b)
      const profile = await Profile.findOneAndUpdate(
        { $or: [{ userId: request.user.id }, { email: request.user.email }] },
        { $set: { userId: request.user.id, categoryBudgets, budgetAlertThresholds: alertThresholds } },
        { new: true, runValidators: true }
      ).select('categoryBudgets budgetAlertThresholds')
      if (!profile) return response.status(404).json({ message: 'Set up your monthly profile before saving category budgets.' })
      const storedBudgets = profile.categoryBudgets instanceof Map ? Object.fromEntries(profile.categoryBudgets) : profile.categoryBudgets
      return response.json({ categoryBudgets: storedBudgets, alertThresholds: profile.budgetAlertThresholds })
    } catch (error) {
      if (error.name === 'ValidationError' || error.name === 'CastError') return response.status(400).json({ message: 'Check the category budget amounts.' })
      return response.status(500).json({ message: 'Could not save category budgets.' })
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
