import { useEffect, useMemo, useState } from 'react'
import { transactionApi } from './api.js'
import { mapCsvRow } from './csvMapping.js'
import { formatMoney as money } from './financialFormat.js'

const localToday = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
const empty = { amount: '', type: 'expense', category: 'Food', description: '', merchant: '', transactionDate: localToday(), transactionTime: '', paymentMethod: '', transactionReference: '', paymentStatus: 'paid', notes: '', tags: '' }
const expenseCategories = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Savings', 'Other']
const incomeCategories = ['Salary', 'Allowance', 'Scholarship', 'Gift', 'Refund', 'Other']
const categories = [...new Set([...expenseCategories, ...incomeCategories])]
const csvFields = ['date', 'amount', 'debit', 'credit', 'type', 'description', 'merchant', 'reference', 'category', 'paymentStatus']

function Transactions({ token, onBack, onSessionExpired }) {
  const [data, setData] = useState({ transactions: [], page: 1, pages: 1, total: 0 })
  const [form, setForm] = useState(empty)
  const [mode, setMode] = useState('manual')
  const [documentInfo, setDocumentInfo] = useState(null)
  const [csvData, setCsvData] = useState(null)
  const [csvMapping, setCsvMapping] = useState({})
  const [csvSelected, setCsvSelected] = useState([])
  const [csvDuplicates, setCsvDuplicates] = useState([])
  const [checkingDuplicates, setCheckingDuplicates] = useState(false)
  const [duplicateError, setDuplicateError] = useState('')
  const [csvStatus, setCsvStatus] = useState('')
  const [csvLoading, setCsvLoading] = useState(false)
  const [editing, setEditing] = useState('')
  const [filters, setFilters] = useState({ type: '', category: '', search: '', from: '', to: '' })
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const mappedCsvRows = useMemo(() => csvData ? csvData.rows.map(row => ({ row, transaction: mapCsvRow(row, csvData.headers, csvMapping) })) : [], [csvData, csvMapping])
  const validCsvRows = mappedCsvRows.filter(({ transaction }) => transaction.amount > 0 && transaction.type && transaction.transactionDate)

  useEffect(() => {
    if (!validCsvRows.length) { setCsvDuplicates([]); setDuplicateError(''); setCheckingDuplicates(false); return }
    let cancelled = false
    setCheckingDuplicates(true); setDuplicateError('')
    transactionApi.csvDuplicates(token, validCsvRows.map(({ transaction }) => transaction)).then(async response => {
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (response.ok && !cancelled) setCsvDuplicates(result.potentialDuplicates || [])
      else if (!cancelled) setDuplicateError(result.message || 'Could not check for possible duplicates.')
    }).catch(error => { if (!cancelled) setDuplicateError(error.message || 'Could not check for possible duplicates.') }).finally(() => { if (!cancelled) setCheckingDuplicates(false) })
    return () => { cancelled = true }
  }, [token, csvData, csvMapping])

  async function loadTransactions(page = data.page) {
    setLoading(true)
    try {
      const response = await transactionApi.list(token, { ...filters, page, limit: 10 })
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not load transactions.')
      setData(result)
    } catch (error) { setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server.' : error.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { loadTransactions(1) }, [token, filters.type, filters.category, filters.search, filters.from, filters.to])
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') loadTransactions(1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [token, filters.type, filters.category, filters.search, filters.from, filters.to])

function fill(data) { setForm({ ...empty, ...data, tags: Array.isArray(data.tags) ? data.tags.join(', ') : '', amount: String(data.amount ?? ''), transactionDate: data.transactionDate ? data.transactionDate.slice(0, 10) : data.source === 'ocr' ? '' : empty.transactionDate }) }
  function change(event) { setForm(current => ({ ...current, [event.target.name]: event.target.value })); setStatus('') }

  async function extract(file) {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) { setStatus('Choose a document under 10 MB.'); return }
    setExtracting(true); setStatus('Reading document…')
    try {
      const response = await transactionApi.extract(token, file)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not read this image.')
      const extracted = result.extractedData
      setDocumentInfo(result)
      const itemsNote = extracted.items?.length ? `Items: ${extracted.items.map(item => `${item.name} ₹${item.amount}`).join(', ')}` : ''
      const invoiceNote = extracted.invoiceNumber ? `Invoice ${extracted.invoiceNumber}` : ''
      fill({ amount: extracted.amount ?? '', type: extracted.type || 'expense', category: extracted.type === 'income' ? 'Allowance' : 'Other', description: extracted.merchant, merchant: extracted.merchant, transactionDate: extracted.date || '', transactionTime: extracted.time, transactionReference: extracted.transactionReference, paymentMethod: extracted.paymentMethod, paymentStatus: extracted.paymentStatus, notes: [invoiceNote, extracted.upiId ? `UPI ID ${extracted.upiId}` : '', itemsNote].filter(Boolean).join(' · ').slice(0, 450), source: 'ocr' })
      setStatus('Document read. Review the highlighted fields before saving.')
      setMode('manual')
    } catch (error) { setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server.' : error.message) }
    finally { setExtracting(false) }
  }

  async function uploadCsv(file) {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { setCsvStatus('Choose a CSV file under 5 MB.'); return }
    setCsvLoading(true); setCsvStatus('Parsing CSV…')
    try {
      const response = await transactionApi.previewCsv(token, file)
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not parse CSV.')
      setCsvData(result); setCsvMapping(result.mapping || {}); setCsvSelected(result.rows.map(row => row.rowNumber)); setCsvDuplicates([])
      setCsvStatus(`${result.totalRows} transactions found. Review column mapping and selection.`)
    } catch (error) { setCsvStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server.' : error.message) }
    finally { setCsvLoading(false) }
  }

  async function importCsv() {
    const selected = mappedCsvRows.filter(({ row, transaction }) => csvSelected.includes(row.rowNumber) && transaction.amount > 0 && transaction.type && transaction.transactionDate)
    if (!selected.length) { setCsvStatus('Select at least one complete transaction row.'); return }
    setCsvLoading(true); setCsvStatus('Importing selected transactions…')
    try {
      const response = await transactionApi.csvImport(token, selected.map(({ transaction }) => transaction))
      const result = await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not import transactions.')
      const failures = result.results.filter(item => !item.success).slice(0, 5).map(item => `Row ${selected[item.index]?.row.rowNumber}: ${item.message}`).join(' · ')
      const importedRows = result.results.filter(item => item.success)
      const autoSaved = importedRows.filter(item => item.transaction?.microSavings?.roundUp?.outcome === 'deposited').length
      const capSkipped = importedRows.filter(item => item.transaction?.microSavings?.roundUp?.reason === 'monthly_cap').length
      const floorSkipped = importedRows.filter(item => item.transaction?.microSavings?.roundUp?.reason === 'cash_safety_floor').length
      const autoSummary = autoSaved ? ` · ${autoSaved} round-up${autoSaved === 1 ? '' : 's'} saved` : ''
      const skippedSummary = capSkipped || floorSkipped ? ` · ${capSkipped + floorSkipped} round-up${capSkipped + floorSkipped === 1 ? '' : 's'} skipped (cap ${capSkipped}, safety floor ${floorSkipped})` : ''
      setCsvStatus(`${result.imported} imported · ${result.failed} need attention.${autoSummary}${skippedSummary}${failures ? ` ${failures}` : ''}`)
      await loadTransactions(1)
    } catch (error) { setCsvStatus(error.message) }
    finally { setCsvLoading(false) }
  }

  async function submit(event) {
    event.preventDefault(); setSaving(true); setStatus('')
    try {
      const payload = { ...form, amount: Number(form.amount), tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean), source: form.source || 'manual' }
      const response = editing ? await transactionApi.update(token, editing, payload) : await transactionApi.create(token, payload)
      const result = response.status === 204 ? {} : await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not save transaction.')
      const roundUp = result.transaction?.microSavings?.roundUp
      const rewards = result.transaction?.microSavings?.streakRewards || []
      const streak = result.transaction?.microSavings?.streak
      let confirmation = editing ? 'Transaction updated.' : 'Transaction saved.'
      if (roundUp?.outcome === 'deposited') confirmation += ` Automatic round-up saved ${money(roundUp.amountMinor / 100)}.`
      else if (roundUp?.reason === 'monthly_cap') confirmation += ' Round-up skipped because the monthly cap is reached.'
      else if (roundUp?.reason === 'cash_safety_floor') confirmation += ' Round-up skipped to preserve your cash safety floor.'
      if (rewards.some(item => item.outcome === 'deposited')) {
        const totalStreakSaved = rewards.filter(item => item.outcome === 'deposited').reduce((sum, item) => sum + (item.amountMinor || 0), 0) / 100
        confirmation += ` Low-spend streak saved ${money(totalStreakSaved)}${streak?.current ? ` (streak: ${streak.current} day${streak.current === 1 ? '' : 's'})` : ''}.`
      } else if (rewards.some(item => item.outcome === 'skipped')) {
        confirmation += ' Streak savings skipped due to cap or available balance floor.'
      } else if (streak?.streakReset) {
        confirmation += ' Your low-spending streak has reset.'
      }
      setForm(empty); setEditing(''); setStatus(confirmation)
      await loadTransactions(1)
    } catch (error) { setStatus(error.message === 'Failed to fetch' ? 'Can’t reach the server.' : error.message) }
    finally { setSaving(false) }
  }

  async function remove(item) {
    if (!window.confirm('Delete this transaction?')) return
    try {
      const response = await transactionApi.remove(token, item._id)
      const result = response.status === 204 ? {} : await response.json()
      if (response.status === 401) return onSessionExpired(result.message)
      if (!response.ok) throw new Error(result.message || 'Could not delete transaction.')
      setStatus('Transaction deleted.'); await loadTransactions(Math.max(1, data.page))
    } catch (error) { setStatus(error.message) }
  }

  return <main className="dashboard transaction-page">
    <section className="dashboard-welcome transaction-welcome"><div><div className="eyebrow"><span /> YOUR FINANCIAL LEDGER</div><h1>Transactions.</h1><p>Record and review the money coming in and going out.</p></div><div className="dashboard-mark">₹</div></section>
    <section className="transaction-grid">
      <form className="form-panel transaction-form" onSubmit={submit}>
        <div className="eyebrow"><span /> {editing ? 'EDIT TRANSACTION' : 'ADD TRANSACTION'}</div><h2>{editing ? 'Update details.' : form.type === 'income' ? 'Record income.' : 'Record an expense.'}</h2>
        {!editing && <div className="transaction-types upload-modes" role="tablist" aria-label="Transaction input mode"><button type="button" className={mode === 'manual' ? 'selected' : ''} onClick={() => setMode('manual')}>Manual</button><button type="button" className={mode === 'document' ? 'selected' : ''} onClick={() => setMode('document')}>Image / PDF</button><button type="button" className={mode === 'csv' ? 'selected' : ''} onClick={() => setMode('csv')}>CSV statement</button></div>}
        {mode === 'document' && !editing && <label className="field receipt-upload"><span>Bill, invoice, or transaction screenshot</span><input type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" onChange={event => extract(event.target.files?.[0])} disabled={extracting} /><small>PNG, JPEG, WebP, or PDF · up to 10 MB. Files are processed in memory and not stored.</small>{extracting && <small>Reading document…</small>}</label>}
        {documentInfo && mode !== 'csv' && <div className={`document-review ${form.paymentStatus === 'unpaid' ? 'unpaid' : ''}`} role="status">
          <strong>{documentInfo.documentType.replace('_', ' ')} · {form.paymentStatus}</strong>
          {form.paymentStatus === 'unpaid' && <p>This document appears unpaid. Saving it records an unpaid item and does not subtract it from your available balance.</p>}
          {documentInfo.missingFields?.length > 0 && <small>Could not read: {documentInfo.missingFields.join(', ')}. Fill these fields before saving.</small>}
          {documentInfo.extractedData?.items?.length > 0 && <small>Items found: {documentInfo.extractedData.items.map(item => `${item.name} ${money(item.amount)}`).join(' · ')}</small>}
          {(documentInfo.extractedData?.subtotal != null || documentInfo.extractedData?.tax != null || documentInfo.extractedData?.discount != null) && <small>Subtotal {money(documentInfo.extractedData.subtotal)} · Tax {money(documentInfo.extractedData.tax)} · Discount {money(documentInfo.extractedData.discount)}</small>}
          {(documentInfo.extractedData?.invoiceNumber || documentInfo.extractedData?.upiId) && <small>{documentInfo.extractedData.invoiceNumber && `Invoice ${documentInfo.extractedData.invoiceNumber}`}{documentInfo.extractedData.invoiceNumber && documentInfo.extractedData.upiId && ' · '}{documentInfo.extractedData.upiId && `UPI ID ${documentInfo.extractedData.upiId}`}</small>}
          {documentInfo.extractedData?.dueDate && <small>Due date: {documentInfo.extractedData.dueDate}</small>}
        </div>}
        {mode === 'csv' ? <div className="csv-import-panel">
          <label className="field receipt-upload"><span>Bank statement CSV</span><input type="file" accept="text/csv,.csv" onChange={event => uploadCsv(event.target.files?.[0])} disabled={csvLoading} /><small>CSV only · up to 5 MB · maximum 500 transaction rows.</small></label>
          {csvStatus && <p className="status" role="status">{csvStatus}</p>}
          {csvData && <>
            <div className="csv-summary"><strong>{csvData.totalRows} rows found</strong><span>{csvSelected.length} selected · {validCsvRows.length} ready</span><span>{checkingDuplicates ? 'Checking duplicates…' : `${csvDuplicates.length} potential duplicates`}</span></div>
            {duplicateError && <p className="csv-warning">{duplicateError} Import is paused until duplicate checking succeeds.</p>}
            {csvData.ambiguous?.length > 0 && <p className="csv-warning">Several columns could match: {csvData.ambiguous.join(', ')}. Confirm each mapping.</p>}
            <div className="csv-mappings">{csvFields.map(field => <label key={field}><span>{field}</span><select value={csvMapping[field] || ''} onChange={event => setCsvMapping(current => ({ ...current, [field]: event.target.value }))}><option value="">Not mapped</option>{csvData.headers.map((header, index) => <option key={`${header}-${index}`} value={header}>{header}</option>)}</select></label>)}</div>
            <div className="csv-selection"><button type="button" className="link-btn" onClick={() => setCsvSelected(csvData.rows.map(row => row.rowNumber))}>Select all</button><button type="button" className="link-btn" onClick={() => setCsvSelected([])}>Select none</button><span>{mappedCsvRows.length - validCsvRows.length} incomplete rows</span></div>
            <div className="csv-preview"><table><thead><tr><th>Import</th><th>Row</th><th>Date</th><th>Description</th><th>Amount</th><th>Type / duplicate</th></tr></thead><tbody>{mappedCsvRows.map(({ row, transaction }) => {
              const validIndex = validCsvRows.findIndex(item => item.row.rowNumber === row.rowNumber)
              const duplicate = validIndex >= 0 && csvDuplicates.some(item => item.rowIndex === validIndex)
              const valid = transaction.amount > 0 && transaction.type && transaction.transactionDate
              return <tr key={row.rowNumber} className={duplicate ? 'duplicate-row' : ''}><td><input type="checkbox" checked={csvSelected.includes(row.rowNumber)} onChange={event => setCsvSelected(current => event.target.checked ? [...current, row.rowNumber] : current.filter(value => value !== row.rowNumber))} /></td><td>{row.rowNumber}</td><td>{transaction.transactionDate || '—'}</td><td>{transaction.description || '—'}</td><td>{transaction.amount ? money(transaction.amount) : '—'}</td><td>{valid ? transaction.type : 'Needs mapping'}{duplicate ? ' · Possible duplicate' : ''}</td></tr>
            })}</tbody></table></div>
            <button type="button" onClick={importCsv} disabled={csvLoading || checkingDuplicates || Boolean(duplicateError) || !validCsvRows.length || !csvSelected.length}>{csvLoading ? 'Working…' : `Import ${mappedCsvRows.filter(({ row, transaction }) => csvSelected.includes(row.rowNumber) && transaction.amount > 0 && transaction.type && transaction.transactionDate).length} selected`}</button>
          </>}
        </div> : <>
        <div className="transaction-types" role="group" aria-label="Choose an entry form"><button type="button" className={form.type === 'expense' ? 'selected' : ''} aria-pressed={form.type === 'expense'} onClick={() => setForm(f => ({ ...f, type: 'expense', category: expenseCategories.includes(f.category) ? f.category : 'Food' }))}>Expense</button><button type="button" className={form.type === 'income' ? 'selected' : ''} aria-pressed={form.type === 'income'} onClick={() => setForm(f => ({ ...f, type: 'income', category: incomeCategories.includes(f.category) ? f.category : 'Allowance' }))}>Income</button></div>
        <label className={`field ${documentInfo?.missingFields?.includes('amount') && !form.amount ? 'field-missing' : ''}`}><span>Amount (₹)</span><input name="amount" type="number" min="0.01" max="1000000000" step="0.01" value={form.amount} onChange={change} placeholder="e.g. 250" required /></label>
        {form.type === 'expense' ? <section className="transaction-entry-fields expense-entry" aria-label="Expense form">
          <label className="field"><span>Expense category</span><select name="category" value={form.category} onChange={change} required>{expenseCategories.map(item => <option key={item}>{item}</option>)}</select></label>
          <div className="field-row"><label className={`field ${documentInfo?.missingFields?.includes('merchant') && !form.merchant ? 'field-missing' : ''}`}><span>Merchant or store</span><input name="merchant" maxLength="120" value={form.merchant} onChange={change} placeholder="e.g. Campus café" /></label><label className="field"><span>Payment method <b aria-hidden="true">*</b></span><input name="paymentMethod" maxLength="40" value={form.paymentMethod} onChange={change} placeholder="UPI, cash, card…" required /></label></div>
          <label className="field"><span>Payment status</span><select name="paymentStatus" value={form.paymentStatus} onChange={change}><option value="paid">Paid</option><option value="unpaid">Unpaid / due</option><option value="unknown">Unknown — review needed</option></select></label>
        </section> : <section className="transaction-entry-fields income-entry" aria-label="Income form">
          <label className="field"><span>Income type</span><select name="category" value={form.category} onChange={change} required>{incomeCategories.map(item => <option key={item}>{item}</option>)}</select></label>
          <div className="field-row"><label className="field"><span>Received from</span><input name="merchant" maxLength="120" value={form.merchant} onChange={change} placeholder="e.g. University or employer" /></label><label className="field"><span>Payment method <b aria-hidden="true">*</b></span><input name="paymentMethod" maxLength="40" value={form.paymentMethod} onChange={change} placeholder="Bank transfer, cash…" required /></label></div>
          <label className="field"><span>Receipt status</span><select name="paymentStatus" value={form.paymentStatus} onChange={change}><option value="paid">Received</option><option value="unpaid">Expected / pending</option><option value="unknown">Unknown — review needed</option></select></label>
        </section>}
        <div className="field-row"><label className={`field ${documentInfo?.missingFields?.includes('date') && !form.transactionDate ? 'field-missing' : ''}`}><span>Date</span><input name="transactionDate" type="date" value={form.transactionDate} onChange={change} required /></label><label className="field"><span>Time <small>(optional)</small></span><input name="transactionTime" type="time" value={form.transactionTime} onChange={change} /></label></div>
        <label className="field"><span>Reference number <small>(optional)</small></span><input name="transactionReference" maxLength="100" value={form.transactionReference} onChange={change} placeholder="e.g. UPI transaction ID" /></label>
        <label className="field"><span>Tags <small>(optional)</small></span><input name="tags" maxLength="200" value={form.tags} onChange={change} placeholder="e.g. College, urgent, academic" /></label>
        <label className="field transaction-note"><span>Notes <small>(optional)</small></span><input name="notes" maxLength="500" value={form.notes} onChange={change} placeholder="Add a note to help you remember" /></label>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save transaction'} <span>↗</span></button>
        </>}
        {editing && <button type="button" className="back-link" onClick={() => { setEditing(''); setForm(empty) }}>Cancel edit</button>}
        {status && <p className={`status ${/saved|updated|deleted|Review every/.test(status) ? 'success' : ''}`} role="status">{status}</p>}
      </form>
      <aside className="transaction-history"><div className="history-heading"><div><div className="eyebrow"><span /></div><h2>History</h2></div><span>{data.total} total</span></div>
        <div className="history-filters"><select aria-label="Filter type" value={filters.type} onChange={e => setFilters(f => ({ ...f, type: e.target.value }))}><option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option></select><select aria-label="Filter category" value={filters.category} onChange={e => setFilters(f => ({ ...f, category: e.target.value }))}><option value="">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select><input aria-label="Search transactions" placeholder="Search merchant…" value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} /><input aria-label="From date" type="date" value={filters.from} onChange={e => setFilters(f => ({ ...f, from: e.target.value }))} /><input aria-label="To date" type="date" value={filters.to} onChange={e => setFilters(f => ({ ...f, to: e.target.value }))} /></div>
        {loading ? <p className="empty-history">Loading transactions…</p> : data.transactions.length === 0 ? <p className="empty-history">No transactions match this view.</p> : <div className="history-list">{data.transactions.map(item => <article className={`history-item ${item.roundUp ? 'has-round-up' : ''}`} key={item._id}><span className={`history-icon ${item.type}`}>{item.type === 'income' ? '+' : '−'}</span><span className="history-description"><strong>{item.merchant || item.description || item.category}</strong><small>{item.category} · {new Date(item.transactionDate).toLocaleDateString()} · {item.paymentMethod || item.source} · {item.paymentStatus}</small>{item.tags?.length > 0 && <small className="transaction-tags">{item.tags.map(tag => <span key={tag}>{tag}</span>)}</small>}{item.roundUp && <details className="roundup-details"><summary><strong>{item.roundUp.label}</strong><span>View breakdown</span></summary><dl><div><dt>Purchase amount</dt><dd>{money(item.roundUp.purchaseAmount)}</dd></div>{item.roundUp.increment && <div><dt>Round-up increment</dt><dd>₹{item.roundUp.increment}</dd></div>}<div><dt>Round-up contribution</dt><dd>{money(item.roundUp.savedAmount)}</dd></div><div><dt>Total cash impact</dt><dd>{money(item.roundUp.cashImpact)}</dd></div><div><dt>Savings destination</dt><dd>{item.roundUp.bucket}</dd></div><div><dt>Transfer status</dt><dd>{item.roundUp.status}{item.roundUp.reason ? ` · ${item.roundUp.reason.replaceAll('_', ' ')}` : ''}</dd></div></dl></details>}</span><strong className={item.type}>{item.type === 'income' ? '+' : '−'}{money(item.amount)}</strong><button className="link-btn" type="button" onClick={() => { setEditing(item._id); fill(item); setMode('manual') }}>Edit</button><button className="link-btn" type="button" onClick={() => remove(item)}>Delete</button></article>)}</div>}
        <div className="history-pagination"><button disabled={data.page <= 1} onClick={() => loadTransactions(data.page - 1)}>Previous</button><span>Page {data.page} of {Math.max(data.pages, 1)}</span><button disabled={data.page >= data.pages} onClick={() => loadTransactions(data.page + 1)}>Next</button></div>
      </aside>
    </section>
  </main>
}

export default Transactions
