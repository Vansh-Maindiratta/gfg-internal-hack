import mongoose from 'mongoose'

const microSavingsEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  eventType: { type: String, enum: ['round_up', 'streak_reward'], required: true },
  outcome: { type: String, enum: ['deposited', 'skipped', 'reversed'], required: true },
  amountMinor: { type: Number, required: true, min: 0 },
  roundUpIncrement: { type: Number, min: 2, max: 1000, default: null },
  reason: { type: String, enum: ['monthly_cap', 'cash_safety_floor', 'insufficient_balance', 'no_round_up', 'zero_surplus', 'duplicate', ''], default: '' },
  bucket: { type: String, default: '' },
  linkedTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
  savingsTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsTransaction', default: null },
  localDate: { type: String, required: true },
  monthKey: { type: String, required: true },
  idempotencyKey: { type: String, required: true }
}, { timestamps: true })

microSavingsEventSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true })
microSavingsEventSchema.index({ userId: 1, createdAt: -1 })

export const MicroSavingsEvent = mongoose.model('MicroSavingsEvent', microSavingsEventSchema)
