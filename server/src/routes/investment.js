import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { getInvestmentOverview, getInvestmentRecommendation, getInvestmentScenarios, simulateInvestment } from '../controllers/investment.controller.js'

const router = express.Router()
router.use(requireAuth)
router.get('/overview', getInvestmentOverview)
router.get('/scenarios', getInvestmentScenarios)
router.post('/recommend', getInvestmentRecommendation)
router.post('/simulate', simulateInvestment)

export default router
