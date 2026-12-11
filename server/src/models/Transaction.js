import mongoose from 'mongoose'

const transactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amountMinor: { type: Number, required: true, min: 1, max: 100000000000 },
  type: { type: String, enum: ['income', 'expense'], required: true },
  paymentStatus: { type: String, enum: ['paid', 'unpaid', 'unknown'], default: 'paid' },
  category: { type: String, required: true, trim: true, maxlength: 50 },
  description: { type: String, trim: true, maxlength: 120, default: '' },
  merchant: { type: String, trim: true, maxlength: 120, default: '' },
  transactionDate: { type: Date, required: true },
  transactionTime: { type: String, trim: true, maxlength: 8, default: '' },
  paymentMethod: { type: String, trim: true, maxlength: 40, default: '' },
  transactionReference: { type: String, trim: true, maxlength: 100, default: '' },
  source: { type: String, enum: ['manual', 'ocr', 'import'], default: 'manual' },
  notes: { type: String, trim: true, maxlength: 500, default: '' },
  tags: { type: [{ type: String, trim: true, maxlength: 24 }], default: [] }
}, { timestamps: true })

transactionSchema.index({ userId:  1, transactionDate: -1, _id: -1 })
transactionSchema.index({ userId: 1, transactionReference: 1 }, { unique: true, partialFilterExpression: { transactionReference: { $type: 'string', $gt: '' } } })

export const Transaction = mongoose.model('Transaction', transactionSchema)
