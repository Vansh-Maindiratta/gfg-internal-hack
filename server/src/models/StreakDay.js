import mongoose from 'mongoose'

const streakDaySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  localDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  spendMinor: { type: Number, default: 0, min: 0 },
  thresholdMinor: { type: Number, default: 0, min: 0 },
  finalized: { type: Boolean, default: false },
  verifiedSpendMinor: { type: Number, default: null, min: 0 },
  hasExpenses: { type: Boolean, default: false },
  qualified: { type: Boolean, default: false },
  eligibleSavingsMinor: { type: Number, default: 0, min: 0 },
  savingsDepositedMinor: { type: Number, default: 0, min: 0 },
  savingsStatus: { type: String, enum: ['none', 'deposited', 'skipped', 'reversed'], default: 'none' },
  skipReason: { type: String, default: '' },
  streakCountOnDay: { type: Number, default: 0, min: 0 },
  lastEvaluatedAt: { type: Date, default: Date.now }
}, { timestamps: true })

streakDaySchema.index({ userId: 1, localDate: 1 }, { unique: true })
streakDaySchema.index({ userId: 1, qualified: 1, localDate: -1 })

export const StreakDay = mongoose.model('StreakDay', streakDaySchema)
