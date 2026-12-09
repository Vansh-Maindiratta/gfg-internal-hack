import { documentService } from '../services/document.service.js'
import { parseCsvStatement } from '../services/csv.service.js'
import { transactionService } from '../services/transaction.service.js'

const handle = fn => async (request, response, next) => { try { await fn(request, response) } catch (error) { next(error) } }

export const extractDocument = handle(async (req, res) => {
  const file = req.file
  if (!file) return res.status(400).json({ message: 'Choose an image or PDF document.' })
  const kind = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image'
  res.json({ success: true, ...(await documentService.extract({ buffer: file.buffer, kind })) })
})

export const previewCsv = handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Choose a CSV statement.' })
  res.json(parseCsvStatement(req.file.buffer))
})

export const checkImportDuplicates = handle(async (req, res) => {
  res.json({ potentialDuplicates: await transactionService.potentialDuplicates(req.user.id, req.body.transactions) })
})

export const importTransactions = handle(async (req, res) => {
  res.status(200).json(await transactionService.createMany(req.user.id, req.body.transactions, req.user.email))
})
