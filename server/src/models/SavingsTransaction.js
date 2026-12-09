import mongoose from 'mongoose'

const savingsTransactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['deposit', 'withdrawal'], required: true },
  amount: { type: Number, required: true, min: 0.01, max: 10000000 },
  amountMinor: { type: Number, min: 1 },
  note: { type: String, trim: true, maxlength: 120, default: '' },
  source: { type: String, enum: ['manual', 'round_up', 'streak_reward', 'adjustment'], default: 'manual' },
  bucket: { type: String, trim: true, maxlength: 60, default: 'General Savings' },
  localDate: { type: String, default: '' },
  linkedTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
  idempotencyKey: { type: String, default: '' },
  monthKey: { type: String, default: '' },
  reversed: { type: Boolean, default: false }
}, { timestamps: true })

savingsTransactionSchema.index({ userId: 1, createdAt: -1 })
savingsTransactionSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } })
savingsTransactionSchema.index({ userId: 1, localDate: 1 }, { unique: true, partialFilterExpression: { source: 'streak_reward', reversed: false, localDate: { $type: 'string', $gt: '' } } })
savingsTransactionSchema.index({ userId: 1, linkedTransactionId: 1, source: 1 })

export const SavingsTransaction = mongoose.model('SavingsTransaction', savingsTransactionSchema)
