import { useEffect, useState } from 'react'
import { microSavingsApi } from './api.js'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const fields = [
  ['roundUpIncrement', 'Round-up increment (₹)', 2, 1000],
  ['dailySpendLimit', 'Daily low-spend limit (₹)', 0, 10000000],
  ['streakDays', 'Qualifying days for a reward', 2, 90],
  ['streakReward', 'Streak reward (₹)', 1, 1000000],
  ['monthlyCap', 'Monthly automatic-savings cap (₹)', 0, 10000000],
  ['cashSafetyFloor', 'Minimum cash safety floor (₹)', 0, 10000000]
]

function MicroSavings({ token, onBack, onSessionExpired }) {
  const [status, setStatus] = useState(null)
  const [rules, setRules] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function load(showLoading = true) {
    if (showLoading) setLoading(true)
    try {
      const response = await microSavingsApi.getRules(token)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load savings rules.')
      setStatus(result)
      setRules({ ...result.rules, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || result.rules.timezone })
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
      const response = await microSavingsApi.updateRules(token, rules)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not update savings rules.')
      setStatus(result)
      setRules({ ...result.rules, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || result.rules.timezone })
      setMessage('Your micro-savings rules are saved.')
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setSaving(false) }
  }

  async function pauseAll() {
    setRules(current => ({ ...current, roundUpsEnabled: false, streakRewardsEnabled: false }))
    setSaving(true)
    setMessage('')
    try {
      const response = await microSavingsApi.updateRules(token, { ...rules, roundUpsEnabled: false, streakRewardsEnabled: false })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not pause rules.')
      setStatus(result)
      setRules({ ...result.rules, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || result.rules.timezone })
      setMessage('Automatic savings are paused.')
    } catch (error) { setMessage(error.message) }
    finally { setSaving(false) }
  }

  if (loading) return <main className="dashboard micro-page"><p className="empty-history">Loading micro-savings…</p></main>

  return <main className="dashboard micro-page">
    <button className="back-link" type="button" onClick={onBack}>← Back to overview</button>
    <section className="dashboard-welcome micro-welcome"><div><div className="eyebrow"><span /> AUTOMATED MICRO-SAVINGS</div><h1>Little saves add up.</h1><p>Set rules for in-app savings allocations. No money moves outside Sprout.</p></div><div className="dashboard-mark">✳</div></section>
    {!status ? <p className="status" role="alert">{message || 'Could not load your micro-savings settings.'}</p> : <>
      <section className="micro-summary" aria-label="Savings status">
        <article><span>SAVINGS BALANCE</span><strong>{money(status.savingsBalance)}</strong><small>All Sprout savings deposits less withdrawals</small></article>
        <article><span>THIS MONTH’S AUTO-SAVINGS</span><strong>{money(status.monthlyAutomaticSavings)}</strong><small>{money(status.monthlyCapRemaining)} remaining under your cap</small></article>
        <article><span>LOW-SPEND STREAK</span><strong>{status.streak.current} / {status.streak.required} days</strong><small>{status.streak.rewardPending ? 'Milestone reached; reward is confirmed after today closes.' : status.streak.current >= status.streak.required ? 'Milestone reached.' : status.streak.todayQualifies ? `Today counts · ${status.streak.nextRewardIn} qualifying days to the reward` : status.streak.todayQualifies === false ? 'Today is over your low-spend limit.' : status.streak.nextRewardIn ? `${status.streak.nextRewardIn} qualifying days to the next reward` : 'Milestone reached'}</small></article>
      </section>
      <form className="form-panel micro-settings" onSubmit={save}>
        <div className="micro-settings-heading"><div><div className="eyebrow"><span /> YOUR RULES</div><h2>Choose how Sprout saves.</h2><p>Rules apply only to paid expenses. You can pause or adjust them anytime.</p></div><button type="button" className="logout-btn" onClick={pauseAll} disabled={saving}>Pause all</button></div>
        <label className="micro-toggle"><span><strong>Automatic round-ups</strong><small>Round each paid expense up to the selected increment.</small></span><input type="checkbox" checked={rules.roundUpsEnabled} onChange={event => update('roundUpsEnabled', event.target.checked)} /></label>
        <label className="micro-toggle"><span><strong>Low-spend streak rewards</strong><small>Reward completed consecutive days at or under your limit.</small></span><input type="checkbox" checked={rules.streakRewardsEnabled} onChange={event => update('streakRewardsEnabled', event.target.checked)} /></label>
        <div className="micro-fields">{fields.map(([field, label, min, max]) => <label className="field" key={field}><span>{label}</span><input type="number" min={min} max={max} step="1" value={rules[field]} onChange={event => update(field, Number(event.target.value))} required /></label>)}</div>
        <p className="micro-timezone">Streak dates use your device timezone: <strong>{rules.timezone}</strong>. Days with no recorded expenses count as low-spend days. A streak is checked after each day is complete.</p>
        <div className="form-footer"><span className="secure"><span>⌑</span> Allocations stay in your Sprout ledger</span><button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save rules'} <span>↗</span></button></div>
        {message && <p className={`status ${message.includes('saved') || message.includes('paused') ? 'success' : ''}`} role="status">{message}</p>}
      </form>
      <section className="micro-activity"><div className="history-heading"><div><div className="eyebrow"><span /> SAVINGS ACTIVITY</div><h2>Automatic deposits and skipped saves</h2></div><span>Latest 20</span></div>
        {!status.events.length ? <p className="empty-history">No automatic saves yet. Enable a rule to get started.</p> : <div className="history-list">{status.events.map(event => <article className="history-item" key={event._id}><span className={`history-icon ${event.outcome === 'deposited' ? 'deposit' : 'withdrawal'}`}>{event.outcome === 'deposited' ? '+' : event.outcome === 'reversed' ? '−' : '!'}</span><span className="history-description"><strong>{event.eventType === 'round_up' ? 'Expense round-up' : 'Low-spend streak reward'} · {event.outcome}</strong><small>{event.linkedTransactionId?.description || event.reason?.replaceAll('_', ' ') || 'Automatic savings'} · {event.localDate}</small></span>{event.outcome !== 'skipped' && <strong className={event.outcome === 'deposited' ? 'deposit' : 'withdrawal'}>{event.outcome === 'reversed' ? '−' : '+'}{money(event.amountMinor / 100)}</strong>}</article>)}</div>}
      </section>
    </>}
  </main>
}

export default MicroSavings
