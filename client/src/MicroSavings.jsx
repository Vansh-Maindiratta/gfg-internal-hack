import { useEffect, useRef, useState } from 'react'
import { microSavingsApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money } from './financialFormat.js'

const shortDate = value => {
  if (!value) return '—'
  const parsed = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(parsed.getTime())
    ? parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : value
}

const goalOptions = [
  ['headphones', '🎧', 'New headphones'], ['phone', '📱', 'New smartphone'], ['laptop', '💻', 'Laptop upgrade'],
  ['gaming', '🎮', 'Gaming accessories'], ['books', '📚', 'Books & courses'], ['trip', '🧳', 'A trip with friends'],
  ['emergency', '🛟', 'Emergency savings'], ['shopping', '🛍️', 'Personal shopping'], ['custom', '₹', 'Custom goal']
]
const durations = [7, 14, 21, 30]
const difficultyOptions = [
  { id: 'easy', label: 'Easy', pct: 90, copy: 'Room to enjoy your day · up to 90% of your daily safe-spend amount.' },
  { id: 'balanced', label: 'Balanced', pct: 80, copy: 'A steady habit · up to 80% of your daily safe-spend amount.' },
  { id: 'challenging', label: 'Challenging', pct: 70, copy: 'A focused stretch · up to 70% of your daily safe-spend amount.' },
  { id: 'custom', label: 'Custom', pct: null, copy: 'Choose your own daily spending limit.' }
]

function MicroSavings({ token, onBack, onSessionExpired }) {
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [message, setMessage] = useState('')
  const [celebratedBadges, setCelebratedBadges] = useState([])
  const [showChallengeForm, setShowChallengeForm] = useState(false)
  const [goalType, setGoalType] = useState('headphones')
  const [goalName, setGoalName] = useState('New headphones')
  const [durationDays, setDurationDays] = useState(30)
  const [difficulty, setDifficulty] = useState('balanced')
  const [customThreshold, setCustomThreshold] = useState(80)
  const [targetAmount, setTargetAmount] = useState('')
  const [rewardName, setRewardName] = useState('')
  const [roundUpsEnabled, setRoundUpsEnabled] = useState(false)
  const [roundUpIncrement, setRoundUpIncrement] = useState(10)
  const [lowSpendingEnabled, setLowSpendingEnabled] = useState(true)
  const [dailyProgressEnabled, setDailyProgressEnabled] = useState(true)
  const [selectedDay, setSelectedDay] = useState('')
  const initializedChallenge = useRef(false)

  function applyResult(result) {
    setStatus(result)
    if (!initializedChallenge.current) {
      const challenge = result.challenge
      if (challenge) {
        const preset = goalOptions.find(option => option[2] === challenge.goalName)
        setGoalType(preset?.[0] || 'custom')
        setGoalName(challenge.goalName)
        setDurationDays(challenge.durationDays)
        setDifficulty(challenge.difficulty)
        setCustomThreshold(challenge.thresholdPercent)
        setTargetAmount(challenge.targetSaved ? String(challenge.targetSaved) : '')
        setRewardName(challenge.rewardName || '')
      }
      setRoundUpsEnabled(Boolean(result.rules.roundUpsEnabled))
      setRoundUpIncrement(result.rules.roundUpIncrement || 10)
      setLowSpendingEnabled(Boolean(result.rules.streakRewardsEnabled))
      setDailyProgressEnabled(result.rules.dailyProgressEnabled !== false)
      initializedChallenge.current = true
    }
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
    return () => { window.removeEventListener('focus', refresh) }
  }, [token])

  async function saveChallenge(event) {
    event.preventDefault()
    setSaving(true)
    setMessage('')
    try {
      const replacing = status.challenge?.status === 'active'
      if (replacing && !window.confirm('Starting a new challenge will end the current one. Your savings and points stay in your history. Continue?')) return
      const response = await microSavingsApi.saveChallenge(token, {
        goalName: goalName.trim(),
        rewardName: rewardName.trim(),
        durationDays: Number(durationDays),
        difficulty,
        thresholdPercent: Number(customThreshold),
        targetAmount: Number(targetAmount || 0),
        roundUpsEnabled,
        roundUpIncrement: Number(roundUpIncrement),
        lowSpendingEnabled,
        dailyProgressEnabled,
        confirmReplace: replacing
      })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not save your challenge.')
      applyResult(result)
      setShowChallengeForm(false)
      setMessage('Your savings challenge is ready. Let’s grow that streak!')
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setSaving(false) }
  }

  async function changeChallengeStatus(nextStatus) {
    const prompts = {
      paused: 'Pause your challenge? Your progress and points will be kept. You can resume it later.',
      abandoned: 'End this challenge? Its progress and points will stay in your history.',
      active: ''
    }
    if (prompts[nextStatus] && !window.confirm(prompts[nextStatus])) return
    setSaving(true)
    setMessage('')
    try {
      const response = await microSavingsApi.challengeStatus(token, nextStatus)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not update your challenge.')
      applyResult(result)
      setMessage(nextStatus === 'paused' ? 'Challenge paused. Your progress is safe.' : nextStatus === 'abandoned' ? 'Challenge ended. Your savings and points are still yours.' : 'Challenge resumed. Keep going!')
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
      const justUnlocked = (result.points?.badges || []).filter(badge => badge.unlocked && !status?.points?.badges?.find(previous => previous.id === badge.id)?.unlocked).map(badge => badge.id)
      setCelebratedBadges(justUnlocked)
      applyResult(result)
      const challengeJustCompleted = status?.challenge?.status !== 'completed' && result.challenge?.status === 'completed'
      const awarded = (result.points?.activity || []).filter(event => event.localDate === localDate && event.points > 0).reduce((sum, event) => sum + event.points, 0)
      setMessage(challengeJustCompleted ? `Challenge complete! You reached your ${result.challenge.durationDays}-day goal. ${awarded ? `You earned ${awarded} SP today.` : ''}` : awarded ? `Lovely work — you earned ${awarded} Sprout Points today! ${result.streak?.feedback || ''}` : result.streak?.feedback || 'Day finalized for low-spending evaluation.')
    } catch (error) {
      setMessage(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally { setFinalizing(false) }
  }

  if (loading) return <main className="dashboard micro-page"><p className="empty-history">Loading micro-savings…</p></main>

  const streak = status?.streak || {}
  const bucket = status?.bucketSummary || {}
  const recentDays = [...(streak.history || [])].reverse().slice(0, 10)
  const streakContributions = status?.streakContributions || []
  const challenge = status?.challenge
  const points = status?.points || { total: 0, activity: [], badges: [] }
  const selectedDayKey = selectedDay || streak.todayDate
  const dayDetail = (streak.history || []).find(day => day.localDate === selectedDayKey)
  const dayPoints = points.activity.filter(event => event.localDate === selectedDayKey && event.points > 0).reduce((sum, event) => sum + event.points, 0)
  const goalOption = goalOptions.find(option => option[0] === goalType)

  return <main className="dashboard micro-page">
   
    <section className="dashboard-welcome micro-welcome"><div><div className="eyebrow"><span /> SPROUT SAVINGS CLUB</div><h1>Small steps. Real goals.</h1><p>Build a spending habit, see your progress, and earn Sprout Points along the way.</p></div><div className="dashboard-mark">₹</div></section>
    {!status ? <p className="status" role="alert">{message || 'Could not load your micro-savings settings.'}</p> : <>
      {challenge ? <section className={`challenge-hero ${challenge.status} ${message.startsWith('Challenge complete!') ? 'just-completed' : ''}`} aria-label="Your active savings challenge">
        <div className="challenge-hero-main">
          <div className="challenge-kicker"><span className="challenge-spark">₹</span> {challenge.status === 'active' ? 'YOUR ACTIVE CHALLENGE' : challenge.status === 'paused' ? 'CHALLENGE PAUSED' : challenge.status === 'completed' ? 'CHALLENGE COMPLETE' : 'CHALLENGE ENDED'}</div>
          <div className="challenge-headline"><div><h2>{challenge.goalName}</h2><p>{challenge.targetSaved > 0 ? `Saving ${money(challenge.targetSaved)} for ${challenge.goalName.toLowerCase()}.` : `One day at a time, you’re getting closer to ${challenge.goalName.toLowerCase()}.`}</p></div>
            {challenge.rewardName && <div className="challenge-reward-pill"><span>MY REWARD</span><strong>✦ {challenge.rewardName}</strong></div>}
          </div>
          <div className="challenge-progress-heading"><span><strong>{challenge.completedDays || 0}</strong> / {challenge.durationDays} qualifying days</span><strong>{challenge.progressPercent || 0}%</strong></div>
          <div className="challenge-progress-track" role="progressbar" aria-label="Challenge completion" aria-valuenow={challenge.progressPercent || 0} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${challenge.progressPercent || 0}%` }} /></div>
          <div className="challenge-hero-foot"><span>Today · {money(streak.todaySpend)} of {money(streak.effectiveDailyLimit)} limit</span><span>Started {shortDate(challenge.startDate)}</span></div>
        </div>
        <div className="challenge-hero-aside"><div className="challenge-ring" style={{ '--progress': `${challenge.progressPercent || 0}%` }}><div><strong>{challenge.progressPercent || 0}%</strong><small>complete</small></div></div><div className="challenge-aside-stats"><span>₹ {streak.current} day streak</span><span>✦ {points.total} Sprout Points</span></div>
          {challenge.targetSaved > 0 && <div className="challenge-savings-progress"><span>{money(challenge.savedTowardTarget)} saved toward {money(challenge.targetSaved)}</span><div><i style={{ width: `${challenge.targetProgressPercent || 0}%` }} /></div></div>}
          <div className="challenge-actions">{challenge.status === 'active' && <button type="button" onClick={() => changeChallengeStatus('paused')} disabled={saving}>Pause</button>}{challenge.status === 'paused' && <button type="button" onClick={() => changeChallengeStatus('active')} disabled={saving}>Resume challenge</button>}{['active', 'paused'].includes(challenge.status) && <button type="button" onClick={() => changeChallengeStatus('abandoned')} disabled={saving}>End challenge</button>}{challenge.status !== 'active' && <button type="button" className="challenge-new-btn" onClick={() => setShowChallengeForm(true)}>Create a new challenge</button>}</div>
        </div>
      </section> : <section className="challenge-empty"><div><div className="eyebrow"><span /> YOUR NEXT LITTLE WIN</div><h2>What would you love to save for?</h2><p>Choose a goal and a pace that feels right. Your challenge progress and points stay in Sprout.</p></div><button type="button" className="challenge-create-btn" onClick={() => setShowChallengeForm(true)}>Create my challenge <span>↗</span></button></section>}

      {showChallengeForm && <form className="challenge-builder" onSubmit={saveChallenge}>
        <div className="challenge-builder-heading"><div><div className="eyebrow"><span /> CREATE YOUR SAVINGS CHALLENGE</div><h2>Make it yours.</h2><p>Points celebrate progress. They are not money and never change your savings balance.</p></div>{challenge && <button type="button" className="challenge-close" onClick={() => setShowChallengeForm(false)} aria-label="Close challenge form">×</button>}</div>
        <fieldset className="challenge-goals"><legend>What are you saving for?</legend><div className="challenge-goal-grid">{goalOptions.map(([id, icon, label]) => <button type="button" key={id} className={goalType === id ? 'selected' : ''} onClick={() => { setGoalType(id); if (id !== 'custom') setGoalName(label) }} aria-pressed={goalType === id}><span>{icon}</span><strong>{label}</strong></button>)}</div>
          {goalType === 'custom' && <label className="field"><span>Name your goal</span><input type="text" maxLength="80" value={goalName} onChange={event => setGoalName(event.target.value)} placeholder="e.g. A new guitar" required /></label>}
          <div className="challenge-form-row"><label className="field"><span>Optional target amount (₹)</span><input type="number" min="0" max="10000000" step="1" value={targetAmount} onChange={event => setTargetAmount(event.target.value)} placeholder="e.g. 3,000" /></label><label className="field"><span>My personal reward (optional)</span><input type="text" maxLength="100" value={rewardName} onChange={event => setRewardName(event.target.value)} placeholder="e.g. A movie night with friends" /></label></div>
        </fieldset>
        <fieldset className="challenge-choice-group"><legend>How long would you like to keep it going?</legend><div className="challenge-choice-row">{durations.map(days => <button type="button" className={durationDays === days ? 'selected' : ''} onClick={() => setDurationDays(days)} key={days} aria-pressed={durationDays === days}>{days}<small>days</small></button>)}<label className="field custom-days"><span>Custom</span><input type="number" min="7" max="180" value={durations.includes(Number(durationDays)) ? '' : durationDays} placeholder="e.g. 45" onChange={event => setDurationDays(Number(event.target.value || 7))} /></label></div></fieldset>
        <fieldset className="challenge-choice-group"><legend>Choose your spending pace</legend><div className="challenge-difficulty-grid">{difficultyOptions.map(option => <button type="button" key={option.id} className={difficulty === option.id ? 'selected' : ''} onClick={() => setDifficulty(option.id)} aria-pressed={difficulty === option.id}><strong>{option.label}</strong><small>{option.copy}</small></button>)}</div>{difficulty === 'custom' && <label className="field challenge-custom-limit"><span>Your limit as a share of daily safe-spend (%)</span><input type="number" min="10" max="100" value={customThreshold} onChange={event => setCustomThreshold(Number(event.target.value))} placeholder="e.g. 80" /></label>}</fieldset>
        <fieldset className="challenge-choice-group"><legend>Choose how Sprout supports you</legend><div className="challenge-toggle-grid">
          <label className="challenge-toggle"><span><strong>Round-up savings</strong><small>Move the small difference after paid expenses into your real savings bucket.</small></span><input type="checkbox" checked={roundUpsEnabled} onChange={event => setRoundUpsEnabled(event.target.checked)} /></label>
          {roundUpsEnabled && <div className="round-up-setting"><label className="field round-up-increment"><span>Round up to</span><select value={roundUpIncrement} onChange={event => setRoundUpIncrement(Number(event.target.value))}>{[5, 10, 50, 100].map(value => <option value={value} key={value}>Next ₹{value}</option>)}</select></label><p className="round-up-explanation">After a paid purchase, Sprout can move the difference into {status?.rules?.savingsBucket || 'your savings bucket'}. A ₹87 purchase rounded to ₹{Math.ceil(87 / roundUpIncrement) * roundUpIncrement} would save ₹{(Math.ceil(87 / roundUpIncrement) * roundUpIncrement) - 87}; your available balance then falls by the purchase plus the completed transfer.</p><details className="round-up-examples"><summary>See examples</summary><span>Spend ₹86 → save ₹{(Math.ceil(86 / roundUpIncrement) * roundUpIncrement) - 86}</span><span>Spend ₹92 → save ₹{(Math.ceil(92 / roundUpIncrement) * roundUpIncrement) - 92}</span><span>Spend ₹100 → save ₹{(Math.ceil(100 / roundUpIncrement) * roundUpIncrement) - 100}</span></details></div>}
          <label className="challenge-toggle"><span><strong>Low-spending challenge &amp; points</strong><small>Earn 10 SP for a verified qualifying day, plus one-time streak bonuses.</small></span><input type="checkbox" checked={lowSpendingEnabled} onChange={event => setLowSpendingEnabled(event.target.checked)} /></label>
          <label className="challenge-toggle"><span><strong>Daily progress tracking</strong><small>Show your daily spending, limit, and completed days in the calendar.</small></span><input type="checkbox" checked={dailyProgressEnabled} onChange={event => setDailyProgressEnabled(event.target.checked)} /></label>
        </div></fieldset>
        <div className="challenge-form-footer">{message && <p className="status" role="status">{message}</p>}<button type="submit" className="challenge-create-btn" disabled={saving}>{saving ? 'Saving challenge…' : challenge?.status === 'active' ? 'Replace with this challenge' : 'Start my challenge'} <span>↗</span></button></div>
      </form>}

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

      <section className="micro-summary micro-summary-4 challenge-stats" aria-label="Savings and streak status">
        <article>
          <span className="metric-title">TOTAL SAVED <MetricInfo title="Total saved">Real money currently held across your Sprout savings buckets. Points are kept separate from this amount.</MetricInfo></span>
          <strong>{money(status.savingsBalance)}</strong>
          <small>Round-ups {money(bucket.roundUpTotal)} · Earlier streak deposits {money(streak.totalStreakSavings)}</small>
        </article>
        <article>
          <span className="metric-title">CURRENT STREAK <MetricInfo title="Current streak">Consecutive verified days where spending was at or below your selected limit. It resets when a day is missed or over limit.</MetricInfo></span>
          <strong>{streak.current} day{streak.current === 1 ? '' : 's'}</strong>
          <small>Personal best: {streak.longest} days</small>
        </article>
        <article>
          <span className="metric-title">SPROUT POINTS <MetricInfo title="Sprout Points">Points from finalized qualifying days and streak milestones. SP are personal achievements only; they are not rupees and cannot be withdrawn or invested.</MetricInfo></span>
          <strong>{points.total} SP</strong>
          <small>Earned for verified progress · never added to your money</small>
        </article>
        <article>
          <span className="metric-title">CHALLENGE PROGRESS <MetricInfo title="Challenge progress">Qualifying days completed divided by your selected challenge length. Only finalized days that meet your spending limit count.</MetricInfo></span>
          <strong>{challenge ? `${challenge.completedDays || 0} / ${challenge.durationDays} days` : 'No challenge yet'}</strong>
          <div className="streak-progress-bar" aria-label="Challenge progress"><span style={{ width: `${challenge?.progressPercent || 0}%` }} /></div>
          <small>{challenge ? `${challenge.progressPercent || 0}% complete` : 'Create a challenge to start counting days'}</small>
        </article>
      </section>

      {challenge?.targetSaved > 0 && <section className="micro-activity micro-savings-goal-progress" aria-label="Savings goal progress">
        <div><div className="eyebrow"><span /> SAVINGS GOAL</div><h2>{challenge.goalName}</h2><p>{money(challenge.savedTowardTarget)} saved toward {money(challenge.targetSaved)}</p></div>
        <div className="savings-goal-progress-track"><span style={{ width: `${challenge.targetProgressPercent || 0}%` }} /></div>
        <div className="savings-goal-progress-meta"><strong>{challenge.targetProgressPercent || 0}% complete</strong><span>{challenge.remainingToTarget > 0 ? `${money(challenge.remainingToTarget)} left` : 'Goal reached'} · {challenge.estimatedTargetDate ? `Estimated ${shortDate(challenge.estimatedTargetDate)} if your recent pace holds` : 'More savings activity is needed to estimate a date'}</span></div>
      </section>}

      <section className="micro-activity rewards-panel">
        <div className="history-heading"><div><div className="eyebrow"><span /> YOUR GOALS, YOUR REWARDS</div><h2>Give your progress a little celebration.</h2><p>Set a personal reward, collect badges, and see how your consistency adds up.</p></div><div className="points-balance"><strong>{points.total} SP</strong><small>Sprout Points</small></div></div>
        {challenge?.rewardName && <div className="personal-reward-card"><span className="reward-spark">✦</span><div><small>YOUR PERSONAL REWARD</small><strong>{challenge.rewardName}</strong><p>Keep showing up for “{challenge.goalName}” to get there.</p></div><span className="reward-progress-tag">{challenge.progressPercent || 0}% of challenge</span></div>}
        <div className="badge-grid">{points.badges.map(badge => <article key={badge.id} className={`achievement-badge ${badge.unlocked ? 'unlocked' : 'locked'} ${celebratedBadges.includes(badge.id) ? 'just-unlocked' : ''}`}><span className="badge-icon">{badge.unlocked ? '✦' : '◌'}</span><div><strong>{badge.name}</strong><small>{badge.unlocked ? badge.description : `Unlock: ${badge.requirement}`}</small></div><span className="badge-state">{badge.unlocked ? 'Unlocked' : 'Locked'}</span></article>)}</div>
      </section>

      <section className="micro-activity points-history-panel">
        <div className="history-heading"><div><div className="eyebrow"><span /> POINTS ACTIVITY</div><h2>Your Sprout Points history</h2><p>Each entry explains how points or an achievement were earned.</p></div><span>Points are not money</span></div>
        {!points.activity.length ? <p className="empty-history">Your first points appear after you finalize a qualifying low-spend day. No points have been added yet.</p> : <div className="points-activity-list">{points.activity.map(event => <article key={event._id || event.eventKey}><span className={`points-activity-icon ${event.eventType}`}>{event.eventType === 'badge' ? '✦' : event.points < 0 ? '−' : '+'}</span><div><strong>{event.title}</strong><small>{event.description || 'Verified challenge progress'} · {shortDate(event.localDate)}</small></div><b className={event.points < 0 ? 'points-reversed' : ''}>{event.eventType === 'badge' ? 'Badge' : `${event.points > 0 ? '+' : ''}${event.points} SP`}</b></article>)}</div>}
      </section>

      {status.rules.dailyProgressEnabled && <section className="micro-activity streak-calendar-panel">
        <div className="history-heading">
          <div><div className="eyebrow"><span /> YOUR DAILY WINS</div><h2>30-day challenge calendar</h2></div>
          <div className="streak-legend">
            <span><i className="dot qualified" /> Qualified day</span>
            <span><i className="dot over_limit" /> Over limit</span>
            <span><i className="dot missed" /> No data</span>
            <span><i className="dot pending" /> Today</span>
          </div>
        </div>
        <div className="streak-calendar-grid challenge-calendar" aria-label="30-day low-spending challenge calendar">
          {(streak.history || []).map(day => (
            <button
              type="button"
              key={day.localDate}
              className={`streak-day-cell ${day.status} ${day.localDate === streak.todayDate ? 'today' : ''} ${selectedDayKey === day.localDate ? 'selected' : ''}`}
              onClick={() => setSelectedDay(day.localDate)}
              aria-pressed={selectedDayKey === day.localDate}
              aria-label={`${shortDate(day.localDate)}: ${day.status.replace('_', ' ')}`}
            >
              <span className="streak-day-month">{new Date(`${day.localDate}T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}</span>
              <span className="streak-day-num">{day.localDate.slice(8)}</span>
              <small>{day.status === 'qualified' ? '✓' : day.status === 'over_limit' ? '×' : day.localDate === streak.todayDate ? 'Today' : '·'}</small>
            </button>
          ))}
        </div>
        {dayDetail && <div className="challenge-day-detail" aria-live="polite"><div className={`day-detail-mark ${dayDetail.status}`}>{dayDetail.qualified ? '✓' : dayDetail.status === 'over_limit' ? '×' : '·'}</div><div className="day-detail-date"><strong>{shortDate(dayDetail.localDate)}{dayDetail.localDate === streak.todayDate ? ' · Today' : ''}</strong><small>{dayDetail.qualified ? 'You stayed within your limit.' : dayDetail.status === 'over_limit' ? 'Spending went above your limit.' : dayDetail.status === 'pending' ? 'Today is still in progress.' : 'No expense data was recorded for this day.'}</small></div><div className="day-detail-number"><span>Total spent</span><strong>{money(dayDetail.spend)}</strong></div><div className="day-detail-number"><span>Daily limit</span><strong>{money(dayDetail.threshold)}</strong></div><div className="day-detail-number"><span>Points earned</span><strong>{dayPoints ? `+${dayPoints} SP` : '—'}</strong></div>{dayDetail.localDate <= streak.todayDate && !dayDetail.finalized && dayDetail.status !== 'over_limit' && (dayDetail.localDate === streak.todayDate || dayDetail.hasExpenses) && <button type="button" className="day-finalize-btn" onClick={() => finalizeDay(dayDetail.localDate)} disabled={finalizing}>{finalizing ? 'Checking…' : 'Finalize day'}</button>}</div>}
      </section>}

      {message && !showChallengeForm && <p className={`status ${/earned|ready|paused|resumed|ended|finalized|Great/i.test(message) ? 'success' : ''}`} role="status">{message}</p>}

      <div className="streak-split-grid">
        {status.rules.dailyProgressEnabled && <section className="micro-activity">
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
        </section>}

        <section className="micro-activity">
          <div className="history-heading"><div><div className="eyebrow"><span /> PAST BUCKET CONTRIBUTIONS</div><h2>Earlier real-money streak deposits</h2></div><span>{money(streak.totalStreakSavings)} total</span></div>
          {!streakContributions.length ? (
            <p className="empty-history">No legacy streak deposits yet. Your new challenge awards points; enabled round-ups are what move money into {bucket.name || 'Short-Term Savings'}.</p>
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
