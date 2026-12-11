import { useId, useState } from 'react'

function MetricInfo({ title, children }) {
  const [open, setOpen] = useState(false)
  const tooltipId = useId()

  return <span className="metric-info" data-open={open}>
    <button
      type="button"
      className="metric-info-button"
      aria-label={`About ${title}`}
      aria-expanded={open}
      aria-describedby={tooltipId}
      title={children}
      onClick={() => setOpen(value => !value)}
      onBlur={() => setOpen(false)}
      onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.currentTarget.blur() } }}
    >i</button>
    <span className="metric-info-popover" id={tooltipId} role="tooltip">{children}</span>
  </span>
}

export default MetricInfo
