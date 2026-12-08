import mongoose from 'mongoose'

const savingsTransactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['deposit', 'withdrawal'], required: true },
  amount: { type: Number, required: true, min: 1, max: 10000000 },
  note: { type: String, trim: true, maxlength: 120, default: '' }
}, { timestamps: true })

savingsTransactionSchema.index({ userId: 1, createdAt: -1 })

export const SavingsTransaction = mongoose.model('SavingsTransaction', savingsTransactionSchema)
