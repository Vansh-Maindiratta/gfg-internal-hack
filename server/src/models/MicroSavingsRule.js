import mongoose from 'mongoose'

const microSavingsRuleSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  roundUpsEnabled: { type: Boolean, default: false },
  roundUpIncrement: { type: Number, default: 10, min: 2, max: 1000 },
  streakRewardsEnabled: { type: Boolean, default: false },
  dailySpendLimit: { type: Number, default: 500, min: 0, max: 10000000 },
  streakDays: { type: Number, default: 7, min: 2, max: 90 },
  streakReward: { type: Number, default: 50, min: 1, max: 1000000 },
  monthlyCap: { type: Number, default: 1000, min: 0, max: 10000000 },
  cashSafetyFloor: { type: Number, default: 500, min: 0, max: 10000000 },
  timezone: { type: String, default: 'Asia/Kolkata', maxlength: 80 },
  capMonthKey: { type: String, default: '' },
  monthlyAutoSavedMinor: { type: Number, default: 0, min: 0 },
  automaticSavingsBalanceMinor: { type: Number, default: 0, min: 0 },
  currentStreak: { type: Number, default: 0, min: 0 },
  streakStartLocalDate: { type: String, default: '' },
  lastEvaluatedLocalDate: { type: String, default: '' },
  lastRewardedStreakStart: { type: String, default: '' }
}, { timestamps: true })

export const MicroSavingsRule = mongoose.model('MicroSavingsRule', microSavingsRuleSchema)
