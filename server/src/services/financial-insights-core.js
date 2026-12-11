const money = minor => Number((minor / 100).toFixed(2))
const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return 0
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const normalizedName = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const dayValue = value => new Date(value).getTime()

export function detectRecurringExpenses(transactions, now = new Date()) {
  const grouped = new Map()
  for (const row of transactions) {
    if (row.type !== 'expense' || (row.paymentStatus && row.paymentStatus !== 'paid')) continue
    const label = String(row.merchant || row.description || row.category || '').trim()
    const key = normalizedName(label)
    if (!key || !Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0) continue
    const rows = grouped.get(key) || []
    rows.push({ ...row, label })
    grouped.set(key, rows)
  }

  const recurring = []
  for (const rows of grouped.values()) {
    const sorted = rows.sort((a, b) => dayValue(a.transactionDate) - dayValue(b.transactionDate))
    if (sorted.length < 2) continue
    const last = sorted.at(-1)
    if (dayValue(now) - dayValue(last.transactionDate) > 50 * 86400000) continue
    const intervals = []
    for (let index = 1; index < sorted.length; index += 1) {
      const days = Math.round((dayValue(sorted[index].transactionDate) - dayValue(sorted[index - 1].transactionDate)) / 86400000)
      if (days >= 6 && days <= 8) intervals.push({ days, cadence: 'weekly', multiplier: 4.33 })
      else if (days >= 25 && days <= 35) intervals.push({ days, cadence: 'monthly', multiplier: 1 })
      else intervals.push(null)
    }
    const cadenceMatch = intervals.at(-1)
    if (!cadenceMatch) continue
    let occurrences = 2
    for (let index = intervals.length - 2; index >= 0 && intervals[index]?.cadence === cadenceMatch.cadence; index -= 1) occurrences += 1
    const run = sorted.slice(-occurrences)
    const typicalAmount = median(run.map(item => item.amountMinor))
    const tolerance = Math.max(500, typicalAmount * 0.1)
    if (run.some(item => Math.abs(item.amountMinor - typicalAmount) > tolerance)) continue
    const expected = new Date(last.transactionDate)
    expected.setUTCDate(expected.getUTCDate() + cadenceMatch.days)
    recurring.push({
      name: last.label,
      category: last.category,
      cadence: cadenceMatch.cadence,
      occurrences,
      confidence: occurrences >= 3 ? 'Likely recurring' : 'Possible recurring',
      typicalAmount: money(typicalAmount),
      estimatedMonthlyCost: money(Math.round(typicalAmount * cadenceMatch.multiplier)),
      lastSeen: new Date(last.transactionDate).toISOString(),
      nextExpected: expected.toISOString()
    })
  }
  return recurring.sort((a, b) => b.estimatedMonthlyCost - a.estimatedMonthlyCost).slice(0, 5)
}

export function buildSpendingPersonality({ transactions, categorySpending = [], savingsThisMonth = 0 }) {
  const totalMinor = categorySpending.reduce((sum, item) => sum + Math.round((item.amount || 0) * 100), 0)
  const foodMinor = Math.round((categorySpending.find(item => item.category === 'Food')?.amount || 0) * 100)
  const current = transactions.filter(row => row.type === 'expense' && (!row.paymentStatus || row.paymentStatus === 'paid'))
  const smallPurchases = current.filter(row => row.amountMinor <= 20000).length
  const weekendMinor = current.filter(row => [0, 6].includes(new Date(row.transactionDate).getUTCDay())).reduce((sum, row) => sum + row.amountMinor, 0)
  if (!totalMinor && !current.length) return { label: 'Just getting started', description: 'Log a few paid expenses to see patterns in your spending.' }
  if (current.length >= 8 && smallPurchases / current.length >= 0.65) return { label: 'Frequent small purchases', description: 'Many of your recorded purchases are ₹200 or less. Small amounts add up, so a quick weekly review may help.' }
  if (totalMinor > 0 && foodMinor / totalMinor >= 0.4) return { label: 'Food-focused month', description: 'Food makes up the largest share of your recorded spending this month.' }
  if (totalMinor > 0 && weekendMinor / totalMinor >= 0.4) return { label: 'Weekend spender', description: 'A larger share of your recorded spending happened on weekends this month.' }
  if (savingsThisMonth > 0 && totalMinor > 0 && savingsThisMonth >= (totalMinor / 100) * 0.1) return { label: 'Steady saver', description: 'Your savings ledger grew while you tracked everyday spending this month.' }
  return { label: 'Balanced mix', description: 'Your spending is spread across several categories this month.' }
}

export function buildBudgetAlerts({ categorySpending = [], budgets = {}, thresholds = [50, 75, 90] }) {
  const allowed = [...new Set(thresholds.filter(value => [50, 75, 90].includes(Number(value))).map(Number))].sort((a, b) => a - b)
  const configured = budgets instanceof Map ? Object.fromEntries(budgets) : (budgets || {})
  return Object.entries(configured).flatMap(([category, budgetValue]) => {
    const budget = Number(budgetValue)
    if (!Number.isFinite(budget) || budget <= 0) return []
    const spent = Number(categorySpending.find(item => item.category === category)?.amount || 0)
    const utilization = Math.round((spent / budget) * 100)
    const threshold = allowed.filter(value => utilization >= value).at(-1)
    return threshold ? [{ category, spent, budget, utilization, threshold, remaining: Number(Math.max(0, budget - spent).toFixed(2)) }] : []
  }).sort((a, b) => b.utilization - a.utilization)
}

export function buildMonthlyReport({ summary, savingsThisMonth, unusualEvents = [], now = new Date() }) {
  const top = summary.categorySpending?.[0] || null
  const outcome = Number((summary.monthlyIncome - summary.monthlyExpenses - savingsThisMonth).toFixed(2))
  return {
    month: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7),
    totalIncome: summary.monthlyIncome,
    totalSpending: summary.monthlyExpenses,
    totalSavings: savingsThisMonth,
    highestSpendingCategory: top ? { name: top.category, amount: top.amount } : null,
    savingsProgressPercent: summary.savingsGoal > 0 ? Math.max(0, Math.min(100, Math.round((savingsThisMonth / summary.savingsGoal) * 100))) : null,
    savingsGoal: summary.savingsGoal || 0,
    monthEndOutcome: outcome,
    unusualEvents
  }
}
