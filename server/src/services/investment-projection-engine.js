const maxAmountMinor = 1000000000
const toMinor = value => Math.round(Number(value) * 100)
const toMoney = value => Number((value / 100).toFixed(2))

function validateAmount(value, label) {
  const amount = Number(value ?? 0)
  const amountMinor = toMinor(amount)
  if (!Number.isFinite(amount) || amount < 0 || amountMinor > maxAmountMinor || Math.abs(amount * 100 - amountMinor) > 0.00001) {
    throw Object.assign(new Error(`${label} must be a non-negative amount with up to two decimal places.`), { status: 400 })
  }
  return amountMinor
}

export function projectInvestmentScenario({ initialInvestment, monthlyContribution, durationMonths, annualRate }) {
  const initialMinor = validateAmount(initialInvestment, 'Initial investment')
  const monthlyMinor = validateAmount(monthlyContribution, 'Monthly investment')
  const months = Number(durationMonths)
  const rate = Number(annualRate)
  if (!Number.isInteger(months) || months < 1 || months > 600) throw Object.assign(new Error('Investment duration must be a whole number from 1 to 600 months.'), { status: 400 })
  if (!Number.isFinite(rate) || rate < -90 || rate > 100) throw Object.assign(new Error('Assumed annual return must be between -90% and 100%.'), { status: 400 })

  const monthlyRate = rate / 1200
  let balanceMinor = initialMinor
  const projection = [{ month: 0, invested: toMoney(initialMinor), estimatedValue: toMoney(initialMinor) }]
  for (let month = 1; month <= months; month += 1) {
    // Round to paise each month; contributions enter at month end.
    balanceMinor = Math.round(balanceMinor * (1 + monthlyRate)) + monthlyMinor
    const investedMinor = initialMinor + monthlyMinor * month
    projection.push({ month, invested: toMoney(investedMinor), estimatedValue: toMoney(balanceMinor) })
  }
  const investedMinor = initialMinor + monthlyMinor * months
  return {
    annualRate: rate,
    totalInvested: toMoney(investedMinor),
    estimatedFinalValue: toMoney(balanceMinor),
    estimatedGainOrLoss: toMoney(balanceMinor - investedMinor),
    projection
  }
}
