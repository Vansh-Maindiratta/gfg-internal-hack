import mongoose from 'mongoose'

const sproutPointEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  eventKey: { type: String, required: true, maxlength: 180 },
  eventType: { type: String, enum: ['daily', 'milestone', 'challenge', 'badge', 'reversal'], required: true },
  points: { type: Number, required: true, min: -100000, max: 100000 },
  title: { type: String, required: true, maxlength: 100 },
  description: { type: String, default: '', maxlength: 240 },
  localDate: { type: String, default: '' },
  badgeId: { type: String, default: '' },
  sourceEventKey: { type: String, default: '' }
}, { timestamps: true })

sproutPointEventSchema.index({ userId: 1, eventKey: 1 }, { unique: true })
sproutPointEventSchema.index({ userId: 1, createdAt: -1 })

export const SproutPointEvent = mongoose.model('SproutPointEvent', sproutPointEventSchema)
