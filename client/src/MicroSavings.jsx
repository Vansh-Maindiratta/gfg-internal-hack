import { useEffect, useState } from 'react'
import { microSavingsApi } from './api.js'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const shortDate = value => {
  if (!value) return '—'
  const parsed = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(parsed.getTime())
    ? parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : value
}

const editableRulePayload = (rules, overrides = {}) => ({
  roundUpsEnabled: Boolean(rules.roundUpsEnabled),
  roundUpIncrement: Number(rules.roundUpIncrement),
  streakRewardsEnabled: Boolean(rules.streakRewardsEnabled),
  limitMode: rules.limitMode || 'safe_to_spend_percent',
  thresholdPercent: Number(rules.thresholdPercent),
  dailySpendLimit: Number(rules.dailySpendLimit),
  rewardMode: rules.rewardMode || 'daily_surplus',
  streakDays: Number(rules.streakDays),
  streakReward: Number(rules.streakReward),
  savingsBucket: String(rules.savingsBucket || 'Short-Term Savings').trim() || 'Short-Term Savings',
  monthlyCap: Number(rules.monthlyCap),
  cashSafetyFloor: Number(rules.cashSafetyFloor),
  timezone: rules.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
  ...overrides
})

function MicroSavings({ token, onBack, onSessionExpired }) {
  const [status, setStatus] = useState(null)
  const [rules, setRules] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [message, setMessage] = useState('')

  function applyResult(result) {
    setStatus(result)
    setRules({
      ...result.rules,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || result.rules.timezone
    })
  }

  async function load(showLoading = true) {
    if (showLoading) setLoading(true)
    try {
      const response = await microSavingsApi.getRules(token)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load savings rules.')
      applyResult(result)
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setLoading(false) }
  }

  useEffect(() => {
    load()
    const refresh = () => { if (document.visibilityState === 'visible') load(false) }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [token])

  function update(field, value) {
    setRules(current => ({ ...current, [field]: value }))
    setMessage('')
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setMessage('')
    try {
      const response = await microSavingsApi.updateRules(token, editableRulePayload(rules))
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not update savings rules.')
      applyResult(result)
      setMessage('Your micro-savings rules are saved.')
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setSaving(false) }
  }

  async function pauseAll() {
    setSaving(true)
    setMessage('')
    try {
      const response = await microSavingsApi.updateRules(token, editableRulePayload(rules, { roundUpsEnabled: false, streakRewardsEnabled: false }))
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not pause rules.')
      applyResult(result)
      setMessage('Automatic savings are paused.')
    } catch (error) { setMessage(error.message) }
    finally { setSaving(false) }
  }

  async function finalizeDay(localDate = '') {
    setFinalizing(true)
    setMessage('')
    try {
      const response = await microSavingsApi.finalizeDay(token, localDate)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not finalize day.')
      applyResult(result)
      setMessage(result.streak?.feedback || 'Day finalized for low-spending evaluation.')
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setFinalizing(false) }
  }

  if (loading) return <main className="dashboard micro-page"><p className="empty-history">Loading micro-savings…</p></main>

  const streak = status?.streak || {}
  const bucket = status?.bucketSummary || {}
  const recentDays = [...(streak.history || [])].reverse().slice(0, 10)
  const streakContributions = status?.streakContributions || []

  return <main className="dashboard micro-page">
    <button className="back-link" type="button" onClick={onBack}>← Back to overview</button>
    <section className="dashboard-welcome micro-welcome"><div><div className="eyebrow"><span /> AUTOMATED MICRO-SAVINGS &amp; STREAKS</div><h1>Little saves add up.</h1><p>Sweep round-ups and low-spending streak savings into your dedicated short-term bucket. No money moves outside Sprout.</p></div><div className="dashboard-mark">✳</div></section>
    {!status ? <p className="status" role="alert">{message || 'Could not load your micro-savings settings.'}</p> : <>
      <section className={`streak-feedback ${streak.todayStatus === 'qualified' ? 'qualified' : streak.streakReset ? 'reset' : ''}`} role="status">
        <div>
          <strong>{streak.todayStatus === 'qualified' ? 'Low-spend day active' : streak.streakReset ? 'Streak reset' : 'Daily streak check'}</strong>
          <p>{streak.feedback}</p>
        </div>
        {status.rules.streakRewardsEnabled && !streak.todayFinalized && (
          <button type="button" className="streak-finalize-btn" onClick={() => finalizeDay(streak.todayDate)} disabled={finalizing}>
            {finalizing ? 'Finalizing…' : streak.todayHasExpenses ? 'Finalize today' : 'Confirm ₹0 spent today'}
          </button>
        )}
      </section>

      <section className="micro-summary micro-summary-4" aria-label="Savings and streak status">
        <article>
          <span>{String(bucket.name || 'SHORT-TERM SAVINGS').toUpperCase()} BUCKET</span>
          <strong>{money(bucket.balance ?? status.savingsBalance)}</strong>
          <small>Streak savings: {money(streak.totalStreakSavings)} · Round-ups: {money(bucket.roundUpTotal)}</small>
        </article>
        <article>
          <span>CURRENT &amp; LONGEST STREAK</span>
          <strong>{streak.current} day{streak.current === 1 ? '' : 's'}</strong>
          <small>Longest: {streak.longest} days · Total qualifying days: {streak.totalQualifyingDays}</small>
        </article>
        <article>
          <span>MILESTONE PROGRESS</span>
          <strong>{streak.milestoneProgress} / {streak.required} days</strong>
          <div className="streak-progress-bar" aria-label="Milestone progress"><span style={{ width: `${streak.milestoneProgressPercent || 0}%` }} /></div>
          <small>{streak.nextRewardIn ? `${streak.nextRewardIn} more day${streak.nextRewardIn === 1 ? '' : 's'} to milestone #${Math.ceil((streak.nextMilestone || streak.required) / streak.required)}` : 'Milestone reached!'}</small>
        </article>
        <article>
          <span>TODAY VS THRESHOLD</span>
          <strong>{money(streak.todaySpend)} / {money(streak.effectiveDailyLimit)}</strong>
          <small>
            {streak.todayStatus === 'qualified'
              ? streak.todaySavingsStatus === 'skipped'
                ? `Qualified · Savings skipped (${String(streak.todaySkipReason || 'policy').replaceAll('_', ' ')})`
                : `Qualified · Saved ${money(streak.todaySavingsDeposited)} (${money(streak.todaySurplus)} under limit)`
              : streak.todayStatus === 'over_limit'
                ? 'Today exceeded your low-spend threshold.'
                : streak.dailySafeToSpend > 0
                  ? `${status.rules.thresholdPercent}% of ${money(streak.dailySafeToSpend)} safe-to-spend · ${money(status.monthlyCapRemaining)} cap left`
                  : `${money(status.monthlyCapRemaining)} remaining under monthly cap`}
          </small>
        </article>
      </section>

      <section className="micro-activity streak-calendar-panel">
        <div className="history-heading">
          <div><div className="eyebrow"><span /> 30-DAY STREAK HISTORY</div><h2>Low-spending calendar</h2></div>
          <div className="streak-legend">
            <span><i className="dot qualified" /> Qualified</span>
            <span><i className="dot over_limit" /> Over limit</span>
            <span><i className="dot missed" /> Missed / No data</span>
            <span><i className="dot pending" /> Today (pending)</span>
          </div>
        </div>
        <div className="streak-calendar-grid" aria-label="30-day low-spending streak calendar">
          {(streak.history || []).map(day => (
            <div
              key={day.localDate}
              className={`streak-day-cell ${day.status}`}
              title={`${day.localDate}: Spent ${money(day.spend)} / Limit ${money(day.threshold)} · ${day.status.replace('_', ' ')}${day.savingsDeposited > 0 ? ` · Saved ${money(day.savingsDeposited)}` : ''}`}
            >
              <span className="streak-day-num">{day.localDate.slice(8)}</span>
              <small>{day.status === 'qualified' ? (day.savingsDeposited > 0 ? `+₹${Math.round(day.savingsDeposited)}` : '✓') : day.status === 'over_limit' ? '×' : day.status === 'pending' ? '•' : '—'}</small>
            </div>
          ))}
        </div>
      </section>

      <form className="form-panel micro-settings" onSubmit={save}>
        <div className="micro-settings-heading"><div><div className="eyebrow"><span /> YOUR RULES</div><h2>Choose how Sprout saves.</h2><p>Rules evaluate valid paid expenses in your local timezone. Missing days are not counted unless finalized.</p></div><button type="button" className="logout-btn" onClick={pauseAll} disabled={saving}>Pause all</button></div>
        <label className="micro-toggle"><span><strong>Automatic round-ups</strong><small>Round each paid expense up to the selected increment.</small></span><input type="checkbox" checked={rules.roundUpsEnabled} onChange={event => update('roundUpsEnabled', event.target.checked)} /></label>
        <label className="micro-toggle"><span><strong>Low-spend streak rewards</strong><small>Track consecutive qualifying low-spending days and sweep savings into your short-term bucket.</small></span><input type="checkbox" checked={rules.streakRewardsEnabled} onChange={event => update('streakRewardsEnabled', event.target.checked)} /></label>
        <div className="micro-fields">
          <label className="field">
            <span>Threshold source</span>
            <select value={rules.limitMode || 'safe_to_spend_percent'} onChange={event => update('limitMode', event.target.value)}>
              <option value="safe_to_spend_percent">% of Daily Safe-to-Spend</option>
              <option value="custom">Custom daily spend limit</option>
            </select>
          </label>
          <label className="field">
            <span>Low-spend threshold (%)</span>
            <input type="number" min="10" max="100" step="1" value={rules.thresholdPercent ?? 80} onChange={event => update('thresholdPercent', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Custom / fallback daily limit (₹)</span>
            <input type="number" min="0" max="10000000" step="1" value={rules.dailySpendLimit} onChange={event => update('dailySpendLimit', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Streak savings mode</span>
            <select value={rules.rewardMode || 'daily_surplus'} onChange={event => update('rewardMode', event.target.value)}>
              <option value="daily_surplus">Daily surplus (up to reward cap)</option>
              <option value="milestone">Milestone bonus only</option>
            </select>
          </label>
          <label className="field">
            <span>{rules.rewardMode === 'milestone' ? 'Milestone bonus (₹)' : 'Max daily streak save (₹)'}</span>
            <input type="number" min="1" max="1000000" step="1" value={rules.streakReward} onChange={event => update('streakReward', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Milestone target (days)</span>
            <input type="number" min="2" max="90" step="1" value={rules.streakDays} onChange={event => update('streakDays', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Round-up increment (₹)</span>
            <input type="number" min="2" max="1000" step="1" value={rules.roundUpIncrement} onChange={event => update('roundUpIncrement', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Monthly auto-savings cap (₹)</span>
            <input type="number" min="0" max="10000000" step="1" value={rules.monthlyCap} onChange={event => update('monthlyCap', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Cash safety floor (₹)</span>
            <input type="number" min="0" max="10000000" step="1" value={rules.cashSafetyFloor} onChange={event => update('cashSafetyFloor', Number(event.target.value))} required />
          </label>
          <label className="field">
            <span>Short-term savings bucket</span>
            <input type="text" maxLength="60" value={rules.savingsBucket || 'Short-Term Savings'} onChange={event => update('savingsBucket', event.target.value)} required />
          </label>
        </div>
        <p className="micro-timezone">
          Streak dates use your device timezone: <strong>{rules.timezone}</strong>. Active threshold: <strong>{money(status.rules.effectiveDailyLimit)} / day</strong>
          {status.rules.limitMode === 'safe_to_spend_percent' && status.rules.dailySafeToSpend > 0 && <> ({status.rules.thresholdPercent}% of {money(status.rules.dailySafeToSpend)} daily safe-to-spend)</>}.
          {' '}Days without recorded expenses only qualify if explicitly finalized.
        </p>
        <div className="form-footer"><span className="secure"><span>⌑</span> Allocations stay in your Sprout ledger</span><button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save rules'} <span>↗</span></button></div>
        {message && <p className={`status ${/saved|paused|finalized|streak|low-spending/i.test(message) ? 'success' : ''}`} role="status">{message}</p>}
      </form>

      <div className="streak-split-grid">
        <section className="micro-activity">
          <div className="history-heading"><div><div className="eyebrow"><span /> RECENT DAYS</div><h2>Qualifying &amp; non-qualifying</h2></div><span>Last 10 days</span></div>
          <div className="history-list">
            {recentDays.map(day => (
              <article className="history-item" key={day.localDate}>
                <span className={`history-icon ${day.qualified ? 'deposit' : 'withdrawal'}`}>
                  {day.qualified ? '✓' : day.status === 'over_limit' ? '×' : day.status === 'pending' ? '•' : '−'}
                </span>
                <span className="history-description">
                  <strong>{shortDate(day.localDate)} · {day.qualified ? `Qualified (Streak #${day.streakCount})` : day.status === 'over_limit' ? 'Over threshold' : day.status === 'pending' ? 'Pending today' : 'Missed (no logged spend)'}</strong>
                  <small>Spent {money(day.spend)} / Limit {money(day.threshold)}{day.finalized ? ' · Finalized' : ''}{day.skipReason ? ` · Skipped: ${day.skipReason.replaceAll('_', ' ')}` : ''}</small>
                </span>
                {day.savingsDeposited > 0 && <strong className="deposit">+{money(day.savingsDeposited)}</strong>}
              </article>
            ))}
          </div>
        </section>

        <section className="micro-activity">
          <div className="history-heading"><div><div className="eyebrow"><span /> BUCKET CONTRIBUTIONS</div><h2>Streak-generated savings</h2></div><span>{money(streak.totalStreakSavings)} total</span></div>
          {!streakContributions.length ? (
            <p className="empty-history">No streak contributions yet. Complete a low-spending day to allocate savings to {bucket.name || 'Short-Term Savings'}.</p>
          ) : (
            <div className="history-list">
              {streakContributions.map(item => (
                <article className="history-item" key={item._id}>
                  <span className="history-icon deposit">+</span>
                  <span className="history-description">
                    <strong>Low-spending streak · {item.bucket}</strong>
                    <small>{shortDate(item.localDate)} · {item.note || 'Streak savings'}</small>
                  </span>
                  <strong className="deposit">+{money(item.amount)}</strong>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="micro-activity"><div className="history-heading"><div><div className="eyebrow"><span /> SAVINGS ACTIVITY</div><h2>Automatic deposits, adjustments &amp; skips</h2></div><span>Latest 20</span></div>
        {!status.events.length ? <p className="empty-history">No automatic saves yet. Enable a rule to get started.</p> : <div className="history-list">{status.events.map(event => <article className="history-item" key={event._id}><span className={`history-icon ${event.outcome === 'deposited' ? 'deposit' : 'withdrawal'}`}>{event.outcome === 'deposited' ? '+' : event.outcome === 'reversed' ? '−' : '!'}</span><span className="history-description"><strong>{event.eventType === 'round_up' ? 'Expense round-up' : 'Low-spend streak reward'} · {event.outcome}</strong><small>{event.linkedTransactionId?.description || event.reason?.replaceAll('_', ' ') || event.bucket || 'Automatic savings'} · {event.localDate}</small></span>{event.outcome !== 'skipped' && <strong className={event.outcome === 'deposited' ? 'deposit' : 'withdrawal'}>{event.outcome === 'reversed' ? '−' : '+'}{money(event.amountMinor / 100)}</strong>}</article>)}</div>}
      </section>
    </>}
  </main>
}

export default MicroSavings
