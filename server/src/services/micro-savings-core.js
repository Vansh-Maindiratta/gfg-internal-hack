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

export function previousLocalDate(key) {
  const date = new Date(`${key}T12:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export function daysInMonthForDate(localDate) {
  const [year, month] = String(localDate || '').split('-').map(Number)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return 30
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function localMonthKey(date, timeZone) {
  return localDateKey(date, timeZone).slice(0, 7)
}

export function getAutomaticSavingsSkipReason({ amountMinor, monthlyCapMinor, monthlySavedMinor, cashBalanceMinor, manualSavingsMinor, automaticSavingsMinor, safetyFloorMinor }) {
  if (amountMinor > monthlyCapMinor || monthlySavedMinor + amountMinor > monthlyCapMinor) return 'monthly_cap'
  if (cashBalanceMinor - manualSavingsMinor - automaticSavingsMinor - amountMinor < safetyFloorMinor) return 'cash_safety_floor'
  return ''
}

export function getAutomaticSavingsSkipReasonDetailed({ amountMinor, monthlyCapMinor, monthlySavedMinor, cashBalanceMinor, manualSavingsMinor, automaticSavingsMinor, safetyFloorMinor }) {
  if (amountMinor > monthlyCapMinor || monthlySavedMinor + amountMinor > monthlyCapMinor) return 'monthly_cap'
  const availableMinor = cashBalanceMinor - manualSavingsMinor - automaticSavingsMinor
  if (availableMinor < amountMinor) return 'insufficient_balance'
  if (availableMinor - amountMinor < safetyFloorMinor) return 'cash_safety_floor'
  return ''
}

export function calculateDailySafeToSpendMinor({ localDate, profile }) {
  if (!profile) return 0
  const budgetIncomeMinor = Math.round((Number(profile.allowance || 0) + Number(profile.stipend || 0)) * 100)
  const fixedBillsMinor = Math.round(Number(profile.fixedBills || 0) * 100)
  const savingsGoalMinor = Math.round(Number(profile.savingsGoal || 0) * 100)
  let discretionaryMinor = budgetIncomeMinor - fixedBillsMinor - savingsGoalMinor
  if (discretionaryMinor <= 0 && budgetIncomeMinor > fixedBillsMinor) {
    discretionaryMinor = budgetIncomeMinor - fixedBillsMinor
  }
  if (discretionaryMinor <= 0) return 0
  return Math.round(discretionaryMinor / daysInMonthForDate(localDate))
}

export function calculateDailyThresholdMinor({ localDate, rule = {}, profile = null }) {
  if (rule.limitMode === 'custom') {
    return Math.max(0, Math.round(Number(rule.dailySpendLimit || 0) * 100))
  }
  const safeMinor = calculateDailySafeToSpendMinor({ localDate, profile })
  if (safeMinor > 0) {
    const percent = Number.isFinite(Number(rule.thresholdPercent)) ? Number(rule.thresholdPercent) : 80
    return Math.max(0, Math.round(safeMinor * (percent / 100)))
  }
  return Math.max(0, Math.round(Number(rule.dailySpendLimit || 0) * 100))
}

export function computeStreakTimeline({ today, dayRecords = [], rule = {}, profile = null }) {
  const yesterday = previousLocalDate(today)
  const requiredDays = Math.max(2, Number(rule.streakDays || 7))
  const maxDailyRewardMinor = Math.max(0, Math.round(Number(rule.streakReward || 0) * 100))
  const rewardMode = rule.rewardMode === 'milestone' ? 'milestone' : 'daily_surplus'

  const filtered = dayRecords
    .filter(item => item?.localDate && item.localDate <= today)
    .sort((a, b) => a.localDate.localeCompare(b.localDate))

  let runningStreak = 0
  let runningStart = ''
  let prevQualifiedDate = ''
  let longestStreak = 0
  let totalQualifyingDays = 0
  let lastQualifyingLocalDate = ''

  const days = filtered.map(record => {
    const spendMinor = Math.max(0, Math.round(Number(record.spendMinor || 0)))
    const hasExpenses = Boolean(record.hasExpenses)
    const finalized = Boolean(record.finalized)
    const hasEvidence = hasExpenses || finalized
    const thresholdMinor = calculateDailyThresholdMinor({ localDate: record.localDate, rule, profile })
    const qualified = hasEvidence && spendMinor <= thresholdMinor

    if (qualified) {
      totalQualifyingDays += 1
      lastQualifyingLocalDate = record.localDate
      if (prevQualifiedDate && nextLocalDate(prevQualifiedDate) === record.localDate) {
        runningStreak += 1
      } else {
        runningStreak = 1
        runningStart = record.localDate
      }
      prevQualifiedDate = record.localDate
      if (runningStreak > longestStreak) longestStreak = runningStreak
    } else {
      runningStreak = 0
      runningStart = ''
      prevQualifiedDate = ''
    }

    let eligibleSavingsMinor = 0
    if (qualified) {
      if (rewardMode === 'milestone') {
        eligibleSavingsMinor = runningStreak === requiredDays ? maxDailyRewardMinor : 0
      } else {
        const surplusMinor = Math.max(0, thresholdMinor - spendMinor)
        eligibleSavingsMinor = maxDailyRewardMinor > 0 ? Math.min(surplusMinor, maxDailyRewardMinor) : surplusMinor
      }
    }

    return {
      localDate: record.localDate,
      spendMinor,
      thresholdMinor,
      hasExpenses,
      finalized,
      hasEvidence,
      qualified,
      streakCountOnDay: qualified ? runningStreak : 0,
      streakStartOnDay: qualified ? runningStart : '',
      eligibleSavingsMinor,
      milestoneReached: qualified && runningStreak === requiredDays
    }
  })

  const todayRecord = days.find(item => item.localDate === today) || null
  let currentStreak = 0
  let streakStartLocalDate = ''
  let todayStatus = 'pending'

  if (todayRecord?.hasEvidence && !todayRecord.qualified) {
    todayStatus = 'over_limit'
  } else if (todayRecord?.qualified) {
    todayStatus = 'qualified'
    currentStreak = todayRecord.streakCountOnDay
    streakStartLocalDate = todayRecord.streakStartOnDay
  } else if (lastQualifyingLocalDate === yesterday) {
    const yesterdayRecord = days.find(item => item.localDate === yesterday)
    currentStreak = yesterdayRecord?.streakCountOnDay || 0
    streakStartLocalDate = yesterdayRecord?.streakStartOnDay || ''
  }

  const streakReset = todayStatus === 'over_limit' || (todayStatus === 'pending' && Boolean(lastQualifyingLocalDate) && lastQualifyingLocalDate < yesterday)

  return {
    days,
    currentStreak,
    longestStreak,
    streakStartLocalDate,
    lastQualifyingLocalDate,
    totalQualifyingDays,
    todayStatus,
    streakReset
  }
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
