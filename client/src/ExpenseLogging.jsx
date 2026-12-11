import { useEffect, useState } from 'react'
import { expenseApi } from './api.js'
import MetricInfo from './MetricInfo.jsx'
import { formatMoney as money } from './financialFormat.js'


function suggestedCategory(text) {
  const rules = [
    ['Food', /food|meal|grocery|restaurant|cafe|coffee|lunch|dinner|snack|swiggy|zomato|blinkit|zepto/],
    ['Transport', /uber|ola|metro|bus|train|cab|fuel|petrol|transport|rapido/],
    ['Shopping', /shop|clothes|fashion|amazon|flipkart|mall|purchase|shoes/],
    ['Entertainment', /movie|cinema|netflix|spotify|game|concert|entertainment/],
    ['Bills', /bill|recharge|electricity|wifi|internet|subscription/],
    ['Health', /health|medical|pharmacy|doctor|medicine/],
    ['Education', /education|book|course|college|tuition|stationery/]
  ]
  return rules.find(([, pattern]) => pattern.test(text.toLowerCase()))?.[0] || 'Other'
}

function ExpenseLogging({ token, onSessionExpired }) {
  const [expenses, setExpenses] = useState([])
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [spentAt, setSpentAt] = useState(new Date().toISOString().slice(0, 10))
  const [receipt, setReceipt] = useState(null)
  const [receiptPreview, setReceiptPreview] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const category = suggestedCategory(description)
  const impulseLikely = ['Shopping', 'Entertainment', 'Food'].includes(category) && Number(amount) >= 1000

  useEffect(() => {
    let cancelled = false
    expenseApi.list(token).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load expenses.')
      if (!cancelled) setExpenses(result.expenses)
    }).catch(error => {
      if (!cancelled) setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])

  function chooseReceipt(event) {
    const file = event.target.files?.[0]
    setStatus('')
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setStatus('Choose a JPG, PNG, or WebP image.')
      event.target.value = ''
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setStatus('Receipt images must be smaller than 5 MB.')
      event.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setReceipt({ type: file.type, data: reader.result })
      setReceiptPreview(String(reader.result))
    }
    reader.onerror = () => setStatus('Could not read this image. Choose another file.')
    reader.readAsDataURL(file)
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setStatus('')
    try {
      const response = await expenseApi.create(token, {
        amount: Number(amount), description, spentAt,
        receiptType: receipt?.type || '', receiptData: receipt?.data || ''
      })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not save expense.')
      setExpenses(current => [result.expense, ...current].slice(0, 100))
      setAmount('')
      setDescription('')
      setReceipt(null)
      setReceiptPreview('')
      setSpentAt(new Date().toISOString().slice(0, 10))
      setStatus(result.expense.impulse ? 'Expense saved. This may be an impulse purchase; consider whether it fits your plan.' : 'Expense saved.')
    } catch (error) {
      setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server. Start the server and try again.' : error.message)
    } finally {
      setSaving(false)
    }
  }

  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0)

  return <section className="expense-section">
    <div className="expense-intro"><div><div className="eyebrow"><span /> EXPENSE LOGGING & IMPULSE DETECTION</div><h2>Keep an eye on daily spending.</h2><p>Log an expense or attach a receipt image. We’ll suggest a category and flag possible impulse spending.</p></div><div className="expense-total"><span className="metric-title">RECORDED EXPENSES <MetricInfo title="Recorded expenses">Total expense value in the list currently loaded on this page. This is not necessarily your all-time expense total.</MetricInfo></span><strong>{money(total)}</strong><small>Latest {expenses.length} shown</small></div></div>
    <div className="expense-grid">
      <form className="form-panel expense-form" onSubmit={submit}>
        <h3>Log an expense</h3>
        <label className="field"><span>What did you spend on?</span><input value={description} onChange={event => setDescription(event.target.value)} placeholder="e.g. Cafe lunch, Metro, Books" maxLength="120" required /></label>
        <div className="expense-form-row"><label className="field"><span>Amount (₹)</span><input type="number" min="1" max="10000000" step="1" value={amount} onChange={event => setAmount(event.target.value)} placeholder="e.g. 250" required /></label><label className="field"><span>Date</span><input type="date" value={spentAt} onChange={event => setSpentAt(event.target.value)} required /></label></div>
        <div className="category-hint"><span>Suggested category</span><strong>{category}</strong></div>
        {impulseLikely && <p className="impulse-hint" role="status">Possible impulse trigger: this is a discretionary expense of ₹1,000 or more.</p>}
        <label className="receipt-upload"><span>Receipt image <small>Optional · JPG, PNG, WebP · up to 5 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseReceipt} />{receiptPreview && <img src={receiptPreview} alt="Receipt preview" />}</label>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save expense'} <span>↗</span></button>
        {status && <p className={`status ${status === 'Expense saved.' ? 'success' : ''}`} role="status">{status}</p>}
      </form>
      <div className="expense-history"><div className="history-heading"><div><div className="eyebrow"><span /> DAILY EXPENSES</div><h2>Recent spending</h2></div><span>Latest 100</span></div>
        {loading ? <p className="empty-history">Loading expenses…</p> : expenses.length === 0 ? <p className="empty-history">No expenses logged yet. Add your first daily expense here.</p> : <div className="history-list">{expenses.map(expense => <article className="history-item expense-item" key={expense._id}><span className="history-icon expense-icon">₹</span><span className="history-description"><strong>{expense.description}</strong><small>{expense.category} · {new Date(expense.spentAt).toLocaleDateString()}</small></span><span className="expense-amount"><strong>−{money(expense.amount)}</strong>{expense.impulse && <small>Possible impulse</small>}</span></article>)}</div>}
      </div>
    </div>
  </section>
}

export default ExpenseLogging
