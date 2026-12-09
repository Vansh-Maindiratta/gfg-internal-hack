import mongoose from 'mongoose'

const expenseSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  amount: { type: Number, required: true, min: 1, max: 10000000 },
  description: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, enum: ['Food', 'Transport', 'Shopping', 'Entertainment', 'Bills', 'Health', 'Education', 'Other'], default: 'Other' },
  impulse: { type: Boolean, default: false },
  receiptData: { type: String, default: '' },
  receiptType: { type: String, default: '' },
  spentAt: { type: Date, required: true, default: Date.now }
}, { timestamps: true })

expenseSchema.index({ userId:  1, spentAt: -1 })

export const Expense = mongoose.model('Expense', expenseSchema)
