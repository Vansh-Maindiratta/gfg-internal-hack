const DAY_MS = 86400000
const MIN_HISTORY_DAYS = 7
const CAUTION_UTILIZATION = 0.8
const ESSENTIAL_CATEGORIES = new Set(['Housing', 'Education', 'Health'])
const toMinor = value => Math.round((Number(value) || 0) * 100)
const toMajor = value => Number((value / 100).toFixed(2))
const isoDate = date => date.toISOString().slice(0, 10)

export function calculateCashFlow({ now = new Date(), summary, profile = {}, transactions = [], savingsTransactions = [] }) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const monthDays = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate()
  const daysRemaining = Math.max(0, monthDays - today.getUTCDate() + 1)
  const daysAfterToday = Math.max(0, daysRemaining - 1)
  const availableMinor = toMinor(summary.currentBalance)
  const currentMonthIncomeMinor = toMinor(summary.monthlyIncome)
  const currentMonthExpensesMinor = toMinor(summary.monthlyExpenses)
  const fixedBillsMinor = toMinor(profile.fixedBills)
  const essentialPaidMinor = (summary.categorySpending || [])
    .filter(item => ESSENTIAL_CATEGORIES.has(item.category))
    .reduce((total, item) => total + toMinor(item.amount), 0)
  const reservedExpensesMinor = Math.max(0, fixedBillsMinor - essentialPaidMinor)
  const afterReservationsMinor = availableMinor - reservedExpensesMinor

  const todayTransactions = transactions.filter(item => isoDate(new Date(item.transactionDate)) === isoDate(today))
  const spentTodayMinor = todayTransactions.filter(item => item.type === 'expense').reduce((total, item) => total + item.amountMinor, 0)
  const incomeTodayMinor = todayTransactions.filter(item => item.type === 'income').reduce((total, item) => total + item.amountMinor, 0)

  const firstTransactionDate = transactions.length ? new Date(transactions[0].transactionDate) : null
  const lookbackStart = new Date(today.getTime() - 29 * DAY_MS)
  const firstObservedDay = firstTransactionDate ? new Date(Date.UTC(firstTransactionDate.getUTCFullYear(), firstTransactionDate.getUTCMonth(), firstTransactionDate.getUTCDate())) : null
  const observedDays = firstObservedDay ? Math.min(30, Math.max(1, Math.floor((today - (firstObservedDay < lookbackStart ? lookbackStart : firstObservedDay)) / DAY_MS) + 1)) : 0
  const historyExpenseMinor = transactions.filter(item => item.type === 'expense').reduce((total, item) => total + item.amountMinor, 0)
  const sufficientHistory = observedDays >= MIN_HISTORY_DAYS && historyExpenseMinor > 0
  const averageDailyExpenseMinor = sufficientHistory ? Math.round(historyExpenseMinor / observedDays) : null

  const budgetIncomeMinor = toMinor(Number(profile.allowance || 0) + Number(profile.stipend || 0))
  const budgetConfigured = budgetIncomeMinor > 0
  const discretionaryBudgetMinor = Math.max(0, budgetIncomeMinor - fixedBillsMinor - toMinor(profile.savingsGoal))
  const discretionaryExpensesMinor = Math.max(0, currentMonthExpensesMinor - essentialPaidMinor)
  const remainingDiscretionaryBudgetMinor = Math.max(0, discretionaryBudgetMinor - discretionaryExpensesMinor)
  const budgetUtilization = discretionaryBudgetMinor > 0 ? discretionaryExpensesMinor / discretionaryBudgetMinor : null
  const dailySafeMinor = budgetConfigured && daysRemaining > 0
    ? Math.min(remainingDiscretionaryBudgetMinor, Math.max(0, afterReservationsMinor)) / daysRemaining
    : null
  const remainingTodayMinor = dailySafeMinor == null ? null : Math.max(0, dailySafeMinor - spentTodayMinor)
  const overBudget = budgetConfigured && (budgetUtilization != null ? budgetUtilization >= 1 : discretionaryExpensesMinor > 0)

  const projectedRemainingExpensesMinor = sufficientHistory ? averageDailyExpenseMinor * daysAfterToday : null
  const confirmedUpcomingIncomeMinor = 0
  const projectedMonthEndMinor = projectedRemainingExpensesMinor == null ? null : availableMinor + confirmedUpcomingIncomeMinor - projectedRemainingExpensesMinor
  const runwayBalanceMinor = Math.max(0, afterReservationsMinor)
  const runwayDays = sufficientHistory && averageDailyExpenseMinor > 0 ? Math.max(0, runwayBalanceMinor / averageDailyExpenseMinor) : null
  const runoutDate = runwayDays == null ? null : isoDate(new Date(today.getTime() + Math.ceil(runwayDays) * DAY_MS))

  let health = 'insufficient'
  let healthMessage = 'Add at least a week of dated spending to generate a reliable forecast.'
  if (availableMinor < 0) {
    health = 'critical'
    healthMessage = 'Your recorded expenses and savings are greater than your available money. Review your transactions and bills.'
  } else if (!budgetConfigured) {
    health = 'budget_not_set'
    healthMessage = 'Set a monthly income plan to get a personalized daily spending limit.'
  } else if (overBudget) {
    health = 'critical'
    healthMessage = 'Recorded flexible spending has reached or passed your monthly plan.'
  } else if (sufficientHistory) {
    const critical = projectedMonthEndMinor < 0 || (runwayDays != null && runwayDays < daysAfterToday)
    const caution = !critical && (budgetUtilization >= CAUTION_UTILIZATION || projectedMonthEndMinor <= Math.max(50000, currentMonthExpensesMinor * 0.15))
    health = critical ? 'critical' : caution ? 'caution' : 'healthy'
    healthMessage = critical
      ? 'Your current spending pattern may use up available money before month-end.'
      : caution ? 'Spending is getting close to your monthly plan.' : 'Spending is within your configured monthly plan.'
  }

  const actual = []
  const netByDay = new Map()
  const cashFlowByDay = new Map()
  let netLookbackMinor = 0
  for (const item of transactions) {
    const day = isoDate(new Date(item.transactionDate))
    const delta = item.type === 'income' ? item.amountMinor : -item.amountMinor
    netByDay.set(day, (netByDay.get(day) || 0) + delta)
    const dayTotals = cashFlowByDay.get(day) || { incomeMinor: 0, expenseMinor: 0 }
    if (item.type === 'income') dayTotals.incomeMinor += item.amountMinor
    else dayTotals.expenseMinor += item.amountMinor
    cashFlowByDay.set(day, dayTotals)
    netLookbackMinor += delta
  }
  for (const item of savingsTransactions) {
    const day = isoDate(new Date(item.createdAt))
    const amountMinor = item.amountMinor ?? toMinor(item.amount)
    const delta = item.type === 'deposit' ? -amountMinor : amountMinor
    netByDay.set(day, (netByDay.get(day) || 0) + delta)
    netLookbackMinor += delta
  }
  let historicalBalanceMinor = availableMinor - netLookbackMinor
  for (let offset = 0; offset < 30; offset += 1) {
    const date = new Date(lookbackStart.getTime() + offset * DAY_MS)
    historicalBalanceMinor += netByDay.get(isoDate(date)) || 0
    if (date <= today) actual.push({ date: isoDate(date), balance: toMajor(historicalBalanceMinor) })
  }
  const dailyCashFlow = transactions.length ? Array.from({ length: 30 }, (_, offset) => {
    const date = new Date(lookbackStart.getTime() + offset * DAY_MS)
    const totals = cashFlowByDay.get(isoDate(date)) || { incomeMinor: 0, expenseMinor: 0 }
    return { date: isoDate(date), income: toMajor(totals.incomeMinor), expenses: toMajor(totals.expenseMinor) }
  }).filter(item => item.date <= isoDate(today)) : []
  const projected = sufficientHistory ? [{ date: isoDate(today), balance: toMajor(availableMinor) }, ...Array.from({ length: 30 }, (_, index) => {
    const date = new Date(today.getTime() + (index + 1) * DAY_MS)
    return { date: isoDate(date), balance: toMajor(availableMinor - averageDailyExpenseMinor * (index + 1)) }
  })] : []

  return {
    generatedAt: now.toISOString(),
    period: { month: `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}`, daysRemaining, daysAfterToday },
    overview: {
      availableBalance: toMajor(availableMinor),
      monthlyIncome: toMajor(currentMonthIncomeMinor),
      monthlyExpenses: toMajor(currentMonthExpensesMinor),
      monthlyNetCashFlow: toMajor(currentMonthIncomeMinor - currentMonthExpensesMinor),
      reservedExpenses: toMajor(reservedExpensesMinor),
      remainingBalanceAfterReservations: toMajor(afterReservationsMinor),
      averageDailySpending: averageDailyExpenseMinor == null ? null : toMajor(averageDailyExpenseMinor),
      currentMonthRemainingBudget: budgetConfigured ? toMajor(remainingDiscretionaryBudgetMinor) : null,
      budgetConfigured,
      budgetUtilization: budgetUtilization == null ? null : Number((budgetUtilization * 100).toFixed(1))
    },
    daily: {
      safeToSpend: dailySafeMinor == null ? null : toMajor(Math.round(dailySafeMinor)),
      spentToday: toMajor(spentTodayMinor),
      remainingToday: remainingTodayMinor == null ? null : toMajor(Math.round(remainingTodayMinor)),
      withinLimit: dailySafeMinor == null ? null : spentTodayMinor <= dailySafeMinor,
      incomeToday: toMajor(incomeTodayMinor)
    },
    forecast: {
      sufficientHistory,
      historyDays: observedDays,
      hasExpenseHistory: historyExpenseMinor > 0,
      projectedRemainingExpenses: projectedRemainingExpensesMinor == null ? null : toMajor(projectedRemainingExpensesMinor),
      confirmedUpcomingIncome: toMajor(confirmedUpcomingIncomeMinor),
      projectedMonthEndBalance: projectedMonthEndMinor == null ? null : toMajor(projectedMonthEndMinor),
      runwayDays: runwayDays == null ? null : Number(runwayDays.toFixed(1)),
      estimatedRunoutDate: runoutDate
    },
    health: { status: health, message: healthMessage, overBudget },
    chart: { actual: sufficientHistory ? actual : [], projected, dailyCashFlow }
  }
}
