import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { getInvestmentOverview, getInvestmentRecommendation, simulateInvestment } from '../controllers/investment.controller.js'

const router = express.Router()
router.use(requireAuth)
router.get('/overview', getInvestmentOverview)
router.post('/recommend', getInvestmentRecommendation)
router.post('/simulate', simulateInvestment)

export default router
