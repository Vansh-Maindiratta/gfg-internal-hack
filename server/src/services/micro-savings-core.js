export function calculateRoundUpMinor(expenseAmountMinor, incrementRupees) {
  const incrementMinor = Math.round(Number(incrementRupees) * 100)
  if (!Number.isSafeInteger(expenseAmountMinor) || expenseAmountMinor <= 0 || !Number.isSafeInteger(incrementMinor) || incrementMinor <= 0) return 0
  return (incrementMinor - (expenseAmountMinor % incrementMinor)) % incrementMinor
}

export function isPaidExpense(transaction) {
  return transaction?.type === 'expense' && transaction.category !== 'Savings' && (transaction.paymentStatus === 'paid' || transaction.paymentStatus == null)
}

export function localDateKey(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

export function nextLocalDate(key) {
  const date = new Date(`${key}T12:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function localMonthKey(date, timeZone) {
  return localDateKey(date, timeZone).slice(0, 7)
}

export function getAutomaticSavingsSkipReason({ amountMinor, monthlyCapMinor, monthlySavedMinor, cashBalanceMinor, manualSavingsMinor, automaticSavingsMinor, safetyFloorMinor }) {
  if (amountMinor > monthlyCapMinor || monthlySavedMinor + amountMinor > monthlyCapMinor) return 'monthly_cap'
  if (cashBalanceMinor - manualSavingsMinor - automaticSavingsMinor - amountMinor < safetyFloorMinor) return 'cash_safety_floor'
  return ''
}

export function advanceLowSpendStreak(state, date, dailySpendMinor, limitMinor, requiredDays) {
  let currentStreak = state.currentStreak || 0
  let streakStartLocalDate = state.streakStartLocalDate || ''
  if (dailySpendMinor <= limitMinor) {
    if (currentStreak === 0) streakStartLocalDate = date
    currentStreak += 1
  } else {
    currentStreak = 0
    streakStartLocalDate = ''
  }
  const rewardDue = currentStreak >= requiredDays && streakStartLocalDate && state.lastRewardedStreakStart !== streakStartLocalDate
  return {
    currentStreak,
    streakStartLocalDate,
    lastEvaluatedLocalDate: date,
    lastRewardedStreakStart: rewardDue ? streakStartLocalDate : (state.lastRewardedStreakStart || ''),
    rewardDue
  }
}
