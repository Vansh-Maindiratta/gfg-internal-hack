import { useEffect, useState } from 'react'
import { transactionApi } from './api.js'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN')}`

function Transactions({ token, onBack, onSessionExpired }) {
  const [data, setData] = useState({ balance: 0, transactions: [] })
  const [type, setType] = useState('deposit')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  async function loadTransactions() {
    setLoading(true)
    try {
      const response = await transactionApi.list(token)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message)
      setData(result)
    } catch (error) {
      setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadTransactions() }, [token])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setStatus('')
    try {
      const response = await transactionApi.create(token, { type, amount: Number(amount), note })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not save transaction.')
      setData(current => ({ balance: result.balance, transactions: [result.transaction, ...current.transactions].slice(0, 100) }))
      setAmount('')
      setNote('')
      setStatus(type === 'deposit' ? 'Money added to your savings.' : 'Money removed from your savings.')
    } catch (error) {
      setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setSaving(false)
    }
  }

  return <main className="dashboard transaction-page">
    <button className="back-link" type="button" onClick={onBack}>← Back to overview</button>
    <section className="dashboard-welcome transaction-welcome">
      <div><div className="eyebrow"><span /> SAVINGS ACTIVITY</div><h1>Your transactions.</h1><p>Add money to savings or record a withdrawal.</p></div>
      <div className="dashboard-mark">₹</div>
    </section>
    <section className="transaction-grid">
      <div className="balance-card"><span>YOUR SAVINGS BALANCE</span><strong>{money(data.balance)}</strong><small>Based on your recorded transactions</small></div>
      <form className="form-panel transaction-form" onSubmit={submit}>
        <div className="eyebrow"><span /> NEW TRANSACTION</div>
        <h2>Update your savings.</h2>
        <div className="transaction-types" role="group" aria-label="Transaction type">
          <button type="button" className={type === 'deposit' ? 'selected' : ''} onClick={() => { setType('deposit'); setStatus('') }}>Add money</button>
          <button type="button" className={type === 'withdrawal' ? 'selected' : ''} onClick={() => { setType('withdrawal'); setStatus('') }}>Remove money</button>
        </div>
        <label className="field"><span>Amount (₹)</span><input type="number" min="1" max="10000000" step="1" value={amount} onChange={event => setAmount(event.target.value)} placeholder="e.g. 500" required /></label>
        <label className="field transaction-note"><span>Note <small>(optional)</small></span><input maxLength="120" value={note} onChange={event => setNote(event.target.value)} placeholder="What was this for?" /></label>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : type === 'deposit' ? 'Add to savings' : 'Remove from savings'} <span>↗</span></button>
        {status && <p className={`status ${status.includes('added') || status.includes('removed') ? 'success' : ''}`} role="status">{status}</p>}
      </form>
    </section>
    <section className="transaction-history">
      <div className="history-heading"><div><div className="eyebrow"><span /> RECENT ACTIVITY</div><h2>Transaction history</h2></div><span>Latest 100</span></div>
      {loading ? <p className="empty-history">Loading transactions…</p> : data.transactions.length === 0 ? <p className="empty-history">No transactions yet. Add money to start your savings record.</p> : <div className="history-list">{data.transactions.map(item => <article className="history-item" key={item._id}><span className={`history-icon ${item.type}`}>{item.type === 'deposit' ? '+' : '−'}</span><span className="history-description"><strong>{item.type === 'deposit' ? 'Added to savings' : 'Removed from savings'}</strong><small>{item.note || 'Savings transaction'} · {new Date(item.createdAt).toLocaleString()}</small></span><strong className={item.type}>{item.type === 'deposit' ? '+' : '−'}{money(item.amount)}</strong></article>)}</div>}
    </section>
  </main>
}

export default Transactions
