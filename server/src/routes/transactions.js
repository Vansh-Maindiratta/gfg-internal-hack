import express from 'express'
import multer from 'multer'
import { requireAuth } from '../middleware/auth.js'
import { createTransaction, deleteTransaction, getTransaction, listTransactions, updateTransaction } from '../controllers/transaction.controller.js'
import { checkImportDuplicates, extractDocument, importTransactions, previewCsv } from '../controllers/document.controller.js'

const router = express.Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter: (_req, file, done) => {
    const name = file.originalname.toLowerCase()
    const supported = /\.(png|jpe?g|webp|pdf|csv)$/.test(name)
    const knownMime = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/csv', 'application/vnd.ms-excel', 'text/plain', 'application/octet-stream'].includes(file.mimetype)
    if (!supported || !knownMime) return done(Object.assign(new Error('Upload a PNG, JPEG, WebP, PDF, or CSV file.'), { status: 400 }))
    done(null, true)
  }
})

function detectFormat(file) {
  const name = file.originalname.toLowerCase()
  const buffer = file.buffer
  if (/\.pdf$/.test(name)) return buffer.subarray(0, 5).toString() === '%PDF-' && ['application/pdf', 'application/octet-stream'].includes(file.mimetype) ? 'pdf' : ''
  if (/\.png$/.test(name)) return buffer[0] === 0x89 && buffer.subarray(1, 4).toString() === 'PNG' && ['image/png', 'application/octet-stream'].includes(file.mimetype) ? 'image' : ''
  if (/\.jpe?g$/.test(name)) return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff && ['image/jpeg', 'application/octet-stream'].includes(file.mimetype) ? 'image' : ''
  if (/\.webp$/.test(name)) return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP' && ['image/webp', 'application/octet-stream'].includes(file.mimetype) ? 'image' : ''
  if (/\.csv$/.test(name) && ['text/csv', 'application/vnd.ms-excel', 'text/plain', 'application/octet-stream'].includes(file.mimetype)) return 'csv'
  return ''
}

const validateDocument = (req, res, next) => {
  if (!req.file) return res.status(400).json({ message: 'Choose a supported document file.' })
  const kind = detectFormat(req.file)
  if (!kind) return res.status(400).json({ message: 'File type, extension, and contents do not match. Upload a valid PNG, JPEG, WebP, PDF, or CSV.' })
  if (kind === 'csv' && req.file.buffer.length > 5 * 1024 * 1024) return res.status(413).json({ message: 'CSV files are limited to 5 MB.' })
  req.documentKind = kind
  next()
}

router.use(requireAuth)
router.post('/extract', upload.single('file'), validateDocument, (req, res, next) => req.documentKind === 'csv' ? res.status(415).json({ message: 'Use the CSV preview endpoint for statements.' }) : extractDocument(req, res, next))
router.post('/csv/preview', upload.single('file'), validateDocument, (req, res, next) => req.documentKind === 'csv' ? previewCsv(req, res, next) : res.status(415).json({ message: 'Upload a CSV statement.' }))
router.post('/csv/duplicates', checkImportDuplicates)
router.post('/csv/import', importTransactions)
router.get('/', listTransactions)
router.post('/', createTransaction)
router.get('/:id', getTransaction)
router.patch('/:id', updateTransaction)
router.delete('/:id', deleteTransaction)

export default router
