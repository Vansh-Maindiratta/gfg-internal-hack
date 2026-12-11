import mongoose from 'mongoose'

const savingsChallengeSchema = new mongoose.Schema({
  goalName: { type: String, trim: true, maxlength: 80, default: 'Emergency savings' },
  rewardName: { type: String, trim: true, maxlength: 100, default: '' },
  targetAmountMinor: { type: Number, min: 0, default: 0 },
  startingSavingsMinor: { type: Number, min: 0, default: 0 },
  durationDays: { type: Number, min: 7, max: 180, default: 30 },
  difficulty: { type: String, enum: ['easy', 'balanced', 'challenging', 'custom'], default: 'balanced' },
  thresholdPercent: { type: Number, min: 10, max: 100, default: 80 },
  startDate: { type: String, default: '' },
  completedDays: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: ['active', 'paused', 'completed', 'abandoned'], default: 'active' },
  completedAt: { type: Date, default: null }
}, { _id: true })

const microSavingsRuleSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  roundUpsEnabled: { type: Boolean, default: false },
  roundUpIncrement: { type: Number, default: 10, min: 2, max: 1000 },
  streakRewardsEnabled: { type: Boolean, default: false },
  dailyProgressEnabled: { type: Boolean, default: true },
  limitMode: { type: String, enum: ['safe_to_spend_percent', 'custom'], default: 'safe_to_spend_percent' },
  thresholdPercent: { type: Number, default: 80, min: 10, max: 100 },
  dailySpendLimit: { type: Number, default: 500, min: 0, max: 10000000 },
  rewardMode: { type: String, enum: ['daily_surplus', 'milestone'], default: 'daily_surplus' },
  streakDays: { type: Number, default: 7, min: 2, max: 90 },
  streakReward: { type: Number, default: 50, min: 1, max: 1000000 },
  savingsBucket: { type: String, default: 'Short-Term Savings', trim: true, maxlength: 60 },
  monthlyCap: { type: Number, default: 1000, min: 0, max: 10000000 },
  cashSafetyFloor: { type: Number, default: 500, min: 0, max: 10000000 },
  timezone: { type: String, default: 'Asia/Kolkata', maxlength: 80 },
  capMonthKey: { type: String, default: '' },
  monthlyAutoSavedMinor: { type: Number, default: 0, min: 0 },
  automaticSavingsBalanceMinor: { type: Number, default: 0, min: 0 },
  ledgerRevision: { type: Number, default: 0, min: 0 },
  currentStreak: { type: Number, default: 0, min: 0 },
  longestStreak: { type: Number, default: 0, min: 0 },
  totalQualifyingDays: { type: Number, default: 0, min: 0 },
  totalStreakSavingsMinor: { type: Number, default: 0, min: 0 },
  lastQualifyingLocalDate: { type: String, default: '' },
  streakStartLocalDate: { type: String, default: '' },
  lastEvaluatedLocalDate: { type: String, default: '' },
  lastRewardedStreakStart: { type: String, default: '' },
  activeChallenge: { type: savingsChallengeSchema, default: null }
}, { timestamps: true })

export const MicroSavingsRule = mongoose.model('MicroSavingsRule', microSavingsRuleSchema)
