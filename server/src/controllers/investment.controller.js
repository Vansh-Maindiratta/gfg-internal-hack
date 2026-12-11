import { investmentService } from '../services/investment.service.js'

const handle = fn => async (request, response, next) => {
  try { await fn(request, response) } catch (error) { next(error) }
}

export const getInvestmentOverview = handle(async (req, res) => {
  const { _finance, ...result } = await investmentService.overview(req.user.id, req.user.email)
  res.json(result)
})

export const getInvestmentScenarios = handle(async (_req, res) => {
  res.json(investmentService.scenarios())
})

export const getInvestmentRecommendation = handle(async (req, res) => {
  res.json(await investmentService.recommendation(req.user.id, req.user.email, req.body))
})

export const simulateInvestment = handle(async (req, res) => {
  res.json({ simulation: investmentService.simulate(req.body) })
})
