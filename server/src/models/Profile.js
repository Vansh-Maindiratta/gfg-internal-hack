import mongoose from 'mongoose'

const profileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  allowance: { type: Number, required: true, min: 0, max: 10000000 },
  stipend: { type: Number, required: true, min: 0, max: 10000000 },
  fixedBills: { type: Number, required: true, min: 0, max: 10000000 },
  savingsGoal: { type: Number, required: true, min: 0, max: 10000000 },
  openingBalance: { type: Number, default: 0, min: 0, max: 10000000 },
  categoryBudgets: { type: Map, of: { type: Number, min: 0, max: 10000000 }, default: {} },
  budgetAlertThresholds: { type: [{ type: Number, enum: [50, 75, 90] }], default: [50, 75, 90] }
}, { timestamps: true })

profileSchema.index({ email: 1 }, { unique: true })

export const Profile = mongoose.model('Profile', profileSchema)
