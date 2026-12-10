import { guardrailsService } from '../services/guardrails.service.js'

const handle = fn => async (request, response, next) => {
  try { await fn(request, response) } catch (error) { next(error) }
}

export const getGuardrailsOverview = handle(async (req, res) => {
  res.json(await guardrailsService.overview(req.user.id, req.user.email))
})

export const simulateGuardrails = handle(async (req, res) => {
  res.json(await guardrailsService.simulate(req.user.id, req.user.email, req.body))
})
