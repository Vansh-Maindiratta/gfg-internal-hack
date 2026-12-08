import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  passwordHash: { type: String, select: false },
  googleId: { type: String },
  providers: [{
    provider: { type: String, enum: ['local', 'google'], required: true },
    providerId: { type: String, default: '' }
  }],
  emailVerified: { type: Boolean, default: false },
  avatar: { type: String, default: '' },
  authProvider: { type: String, enum: ['local', 'google'], default: 'local', required: true }
}, { timestamps: true })

userSchema.index({ email: 1 }, { unique: true })
userSchema.index({ googleId: 1 }, { unique: true, sparse: true })

export function formatUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    avatar: user.avatar || '',
    authProvider: user.authProvider,
    providers: user.providers?.length ? user.providers.map(({ provider }) => provider) : [user.authProvider],
    createdAt: user.createdAt
  }
}

export const User = mongoose.model('User', userSchema)
