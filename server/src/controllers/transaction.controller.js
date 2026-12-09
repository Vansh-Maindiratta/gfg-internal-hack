import { transactionService } from '../services/transaction.service.js'

const handle = fn => async (request, response, next) => { try { await fn(request, response) } catch (error) { next(error) } }

export const listTransactions = handle(async (req, res) => res.json(await transactionService.list(req.user.id, req.query)))
export const getTransaction = handle(async (req, res) => res.json({ transaction: await transactionService.get(req.user.id, req.params.id) }))
export const createTransaction = handle(async (req, res) => res.status(201).json({ transaction: await transactionService.create(req.user.id, req.body, req.user.email) }))
export const updateTransaction = handle(async (req, res) => res.json({ transaction: await transactionService.update(req.user.id, req.params.id, req.body, req.user.email) }))
export const deleteTransaction = handle(async (req, res) => { await transactionService.remove(req.user.id, req.params.id, req.user.email); res.status(204).end() })
export const dashboardSummary = handle(async (req, res) => res.json(await transactionService.summary(req.user.id, req.user.email)))
