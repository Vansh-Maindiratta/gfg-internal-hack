const FINANCIAL_TIME_ZONE = 'Asia/Kolkata'

function parts(date, options) {
  return Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: FINANCIAL_TIME_ZONE,
    ...options
  }).formatToParts(date).map(part => [part.type, part.value]))
}

export function getFinancialMonthWindow(now = new Date()) {
  const { year, month } = parts(now, { year: 'numeric', month: '2-digit' })
  const day = Number(parts(now, { day: '2-digit' }).day)
  const monthStart = new Date(`${year}-${month}-01T00:00:00+05:30`)
  const daysInMonth = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()
  return {
    monthKey: `${year}-${month}`,
    monthStart,
    dayOfMonth: day,
    daysInMonth,
    daysRemaining: Math.max(1, daysInMonth - day + 1)
  }
}
