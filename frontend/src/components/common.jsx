import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { displayValue, labelOf, recordName, time } from '../utils'
import { Icon } from './Icon'
import { Lottie } from './Lottie'
import { meterEmpty } from './lottieData'

export function Panel({ title, sub, actions, children, className = '' }) {
  return (
    <section className={'panel ' + className}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {actions && <div className="panel-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

// Badge plus plain reason for an integration that is not switched on
// yet. Renders a test-mode badge when available in test mode, and
// nothing when fully available or status is still loading.
export function ComingSoon({ feature }) {
  if (!feature) return null
  if (feature.status === 'coming_soon') {
    return (
      <p className="coming-soon" role="status">
        <span className="coming-soon-badge"><Icon name="clock" size={12} /> Coming soon</span>
        <span>{feature.reason}</span>
      </p>
    )
  }
  if (feature.mode === 'test') {
    return (
      <p className="coming-soon" role="status">
        <span className="coming-soon-badge test">Test mode</span>
        <span>{feature.reason}</span>
      </p>
    )
  }
  return null
}

export function Skeleton({ rows = 4, label = 'Loading' }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-row" style={{ width: (92 - (i % 3) * 14) + '%' }} />
      ))}
    </div>
  )
}

export function EmptyState({ icon = 'info', title, copy, action, lottie = true }) {
  return (
    <div className="empty-state">
      {lottie
        ? <Lottie data={meterEmpty} className="empty-lottie" label="Meter gauge animation" />
        : <span className="empty-icon"><Icon name={icon} size={26} /></span>}
      <h3>{title}</h3>
      {copy && <p>{copy}</p>}
      {action}
    </div>
  )
}

// Scroll reveal wrapper: content rises and fades in when it enters the
// viewport. Reduced motion renders it plainly.
export function Reveal({ children, delay = 0, className = '' }) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 26 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.55, delay, type: 'spring', stiffness: 120, damping: 20 }}
    >
      {children}
    </motion.div>
  )
}

// Gradient range bar with a dot marker at the value, paired with a
// status pill. percent is 0..100 along the track.
export function RangeBar({ percent, label, pill }) {
  const clamped = Math.max(0, Math.min(100, percent ?? 0))
  return (
    <div>
      <div className="range-bar" role="img" aria-label={label}>
        <span className="range-dot" style={{ left: clamped + '%' }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <span className="loss-label" style={{ marginTop: 0 }}>{label}</span>
        {pill}
      </div>
    </div>
  )
}

export function State({ loading, error, status, empty, emptyText, emptyTitle, emptyIcon, reload, children }) {
  if (loading) return <Skeleton rows={5} />
  if (error) {
    return (
      <div className="panel-body">
        <p role="alert" className="error">
          {status === 403 ? 'Permission denied. ' : ''}{error}
        </p>
        {reload && (
          <button type="button" className="btn" onClick={reload}><Icon name="refresh" size={15} /> Try again</button>
        )}
      </div>
    )
  }
  if (empty) {
    return <EmptyState icon={emptyIcon || 'info'} title={emptyTitle || 'Nothing here yet'} copy={emptyText || 'Nothing here yet.'} />
  }
  // #12 skeleton blur crossfade: real content blurs in over the
  // skeleton's place instead of snapping.
  return <div className="blur-in">{children}</div>
}

// #7 success check: the check draws itself with weight. Circle draws,
// tick follows, badge thumps as the stroke lands. pathLength=100 keeps
// the dash math in CSS. Reduced motion collapses the draw to instant.
export function DrawnCheck({ size = 18 }) {
  return (
    <span className="dc-badge" aria-hidden="true">
      <svg className="drawn-check" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle className="dc-circle" cx="12" cy="12" r="9" pathLength="100" transform="rotate(-90 12 12)" />
        <path className="dc-tick" d="m8 12.6 2.8 2.8L16.4 9.4" pathLength="100" />
      </svg>
    </span>
  )
}

// #17 toast asymmetry: arrives as an event (350ms spring rise), leaves
// as housekeeping (160ms ease-in). #7 drawn check on success.
export function Notice({ status }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence>
      {status?.text && (
        <motion.p
          key={status.text}
          role={status.failed ? 'alert' : 'status'}
          className={'notice ' + (status.failed ? 'notice-error' : 'notice-ok')}
          initial={reduce ? false : { opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4, transition: { duration: 0.16, ease: 'easeIn' } }}
          transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 26, duration: 0.35 }}
        >
          {status.failed ? <Icon name="alert" size={16} /> : <DrawnCheck size={18} />}
          <span>{status.text}</span>
        </motion.p>
      )}
    </AnimatePresence>
  )
}

// #6 icon swap: outgoing icon scales down and blurs while the incoming
// one springs in. Both icons stay mounted, stacked in one grid cell.
export function IconSwap({ active, iconOff, iconOn, size = 18 }) {
  return (
    <span className="icon-swap js" aria-hidden="true">
      <Icon name={iconOff} size={size} className={active ? 'off' : ''} />
      <Icon name={iconOn} size={size} className={active ? '' : 'off'} />
    </span>
  )
}

// #3 text state swap: the new text blurs in with a small rise instead
// of hard-cutting. Keyed by text so each change replays the swap.
export function SwapText({ text, className = '' }) {
  return (
    <span key={text} className={'swap-text ' + className}>{text}</span>
  )
}

// #2 number pop-in: digits pop in staggered with a spring overshoot.
// On later ticks only the digits that changed re-pop. The wrapper
// carries the full value for screen readers; digits are decorative.
export function PopNumber({ value, format }) {
  const reduce = useReducedMotion()
  const formatted = format(value)
  const prevRef = useRef('')
  const prev = prevRef.current
  useEffect(() => { prevRef.current = formatted }, [formatted])
  const chars = [...formatted]
  const prevChars = [...prev]
  return (
    <span className="pop-num" role="img" aria-label={formatted}>
      <span aria-hidden="true">
        {chars.map((ch, i) => {
          const fromRight = chars.length - 1 - i
          const changed = prevChars[prevChars.length - 1 - fromRight] !== ch
          return (
            <span
              key={formatted + '-' + i}
              className={'digit' + (!reduce && changed ? ' pop' : '')}
              style={{ animationDelay: (i * 40) + 'ms' }}
            >
              {ch}
            </span>
          )
        })}
      </span>
    </span>
  )
}

export function useNotice() {
  const [status, setStatus] = useState(null)
  const timer = useRef(null)
  function set(next) {
    setStatus(next)
    if (timer.current) clearTimeout(timer.current)
    if (next && !next.failed) timer.current = setTimeout(() => setStatus(null), 6000)
  }
  return [status, {
    ok: text => set({ text, failed: false }),
    fail: err => set({ text: typeof err === 'string' ? err : err.message, failed: true }),
    clear: () => set(null),
  }]
}

export function Pagination({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize))
  const from = total ? (page - 1) * pageSize + 1 : 0
  const to = Math.min(total || 0, page * pageSize)
  return (
    <div className="pagination">
      <span>{total ? 'Showing ' + from + ' to ' + to + ' of ' + total : '0 records'} | Page {page} of {pages}</span>
      <button type="button" className="btn btn-small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button type="button" className="btn btn-small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  )
}

export function Pill({ tone = 'muted', icon, children, title }) {
  return (
    <span className={'pill pill-' + tone} title={title}>
      {icon ? <Icon name={icon} size={13} /> : <span className="pill-dot" aria-hidden="true" />}
      {children}
    </span>
  )
}

export function statusPill(status) {
  const value = String(status || '').toLowerCase()
  if (['active', 'approved', 'available', 'resolved', 'online', 'confirmed', 'balanced'].includes(value)) return 'ok'
  if (['pending', 'warning', 'test', 'unconfirmed', 'low'].includes(value)) return 'warn'
  if (['rejected', 'critical', 'offline', 'revoked', 'failed', 'unbalanced', 'suspended'].includes(value)) return 'bad'
  if (['coming_soon', 'coming soon'].includes(value)) return 'accent'
  return 'muted'
}

// Generic table over record objects. columns: array of keys, or
// { key, label, numeric, render } objects, or null for all keys.
export function RecordTable({ items, columns, onSelect, selectedId, actions, className }) {
  if (!items.length) return null
  const cols = (columns || Object.keys(items[0]).filter(key => typeof items[0][key] !== 'object' || items[0][key] === null))
    .map(col => (typeof col === 'string' ? { key: col } : col))
  return (
    <div className="table-scroll">
      <table className={className}>
        <thead>
          <tr>
            {cols.map(col => <th key={col.key} className={col.numeric ? 'num' : ''}>{col.label || labelOf(col.key)}</th>)}
            {actions && <th className="num">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id ?? item.reference ?? index} className={selectedId != null && String(item.id) === String(selectedId) ? 'selected' : ''}>
              {cols.map((col, colIndex) => (
                <td key={col.key} className={col.numeric || typeof item[col.key] === 'number' ? 'numeric' : ''}>
                  {col.render ? col.render(item) : colIndex === 0 && onSelect ? (
                    <button type="button" className="meter-link" onClick={() => onSelect(item)}>{displayValue(col.key, item[col.key])}</button>
                  ) : displayValue(col.key, item[col.key])}
                </td>
              ))}
              {actions && <td className="num"><div className="row-actions">{actions(item)}</div></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function KeyValues({ record, keys, labels }) {
  if (!record) return <p className="empty">No details available.</p>
  const list = keys || Object.keys(record)
  return (
    <dl className="kv">
      {list.map(key => (
        <div key={key}>
          <dt>{labels?.[key] || labelOf(key)}</dt>
          <dd>{displayValue(key, record[key])}</dd>
        </div>
      ))}
    </dl>
  )
}

// Select populated from a list endpoint. Never falls back to a raw ID
// input: when the list is empty or still loading the select explains why.
export function IdSelect({ name, label, items, required, allowBlank = true, blankLabel = 'None', helper, defaultValue, loading }) {
  const empty = !items?.length
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="select-wrap">
        <select name={name} required={required} defaultValue={defaultValue ?? ''} disabled={empty && (required || loading)}>
          {allowBlank && <option value="">{loading && empty ? 'Loading options...' : blankLabel}</option>}
          {empty && !allowBlank && <option value="">{loading ? 'Loading options...' : 'No options available yet'}</option>}
          {(items || []).map(item => <option key={item.id} value={item.id}>{recordName(item)}</option>)}
        </select>
        <Icon name="chevronDown" size={15} className="select-chevron" />
      </span>
      {empty && !loading && <span className="field-helper">No {label.toLowerCase()} records exist yet. Create one first, then come back.</span>}
      {!empty && helper && <span className="field-helper">{helper}</span>}
    </label>
  )
}

export function Field({ label, helper, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {helper && <span className="field-helper">{helper}</span>}
    </label>
  )
}

export function SelectField({ label, name, helper, children, ...props }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="select-wrap">
        <select name={name} {...props}>{children}</select>
        <Icon name="chevronDown" size={15} className="select-chevron" />
      </span>
      {helper && <span className="field-helper">{helper}</span>}
    </label>
  )
}

export function SearchInput({ value, onChange, placeholder, label, name }) {
  return (
    <span className="search-input">
      <Icon name="search" size={16} />
      <input name={name} type="search" aria-label={label || placeholder} placeholder={placeholder} value={value} onChange={onChange} />
    </span>
  )
}

export function CountUp({ value, format }) {
  const reduce = useReducedMotion()
  const spring = useSpring(0, { stiffness: 90, damping: 20 })
  const text = useTransform(spring, v => format(v))
  const [display, setDisplay] = useState(() => format(0))
  useEffect(() => {
    if (reduce) { setDisplay(format(value)); return undefined }
    spring.set(value)
    const unsub = text.on('change', v => setDisplay(v))
    return unsub
  }, [value, reduce]) // eslint-disable-line react-hooks/exhaustive-deps
  return <span className="count-up">{display}</span>
}

export function StatCard({ label, value, detail, icon, children, tone }) {
  return (
    <section className={'stat-card' + (tone ? ' stat-' + tone : '')}>
      <div className="stat-top">
        <h2>{label}</h2>
        {icon && <span className="stat-icon"><Icon name={icon} size={18} /></span>}
      </div>
      <strong className="stat-value">{value}</strong>
      {detail && <p className="stat-detail">{detail}</p>}
      {children}
    </section>
  )
}

export function Stats({ entries }) {
  return (
    <div className="stats">
      {entries.map(([label, value, detail]) => (
        <StatCard key={label} label={label} value={value} detail={detail} />
      ))}
    </div>
  )
}

export function ConfirmDialog({ open, title, copy, confirmLabel, cancelLabel = 'Cancel', danger, busy, onConfirm, onCancel }) {
  const confirmRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    confirmRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])
  if (!open) return null
  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <div className="modal modal-small" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={e => e.stopPropagation()}>
        <h2 id="confirm-title">{title}</h2>
        {copy && <p>{copy}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" ref={confirmRef} className={'btn ' + (danger ? 'btn-danger' : 'btn-primary')} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CredentialModal({ credential, onClose }) {
  const [copied, setCopied] = useState('')
  const closeRef = useRef(null)
  useEffect(() => {
    if (!credential) return undefined
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [credential, onClose])
  if (!credential) return null
  const fields = [
    ['Meter ID', credential.meter_id],
    ['HMAC key', credential.hmac_key],
    ['MQTT username', credential.mqtt_username],
    ['MQTT password', credential.mqtt_password],
  ].filter(([, value]) => value !== undefined && value !== null)
  async function copy(label, value) {
    try {
      await navigator.clipboard.writeText(String(value))
      setCopied(label + ' copied.')
    } catch {
      setCopied('Copy failed. Select the text and copy it manually.')
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="credential-title">
        <h2 id="credential-title"><Icon name="key" size={20} /> Meter credentials, shown once</h2>
        <p className="error" role="alert">
          Copy these credentials now and store them somewhere safe. They are shown only once and cannot be
          retrieved again. If you lose them, rotate the credentials to get a new set.
        </p>
        <dl className="kv">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="secret">
                <code>{String(value)}</code>
                <button type="button" className="btn btn-small" onClick={() => copy(label, value)}><Icon name="copy" size={14} /> Copy</button>
              </dd>
            </div>
          ))}
        </dl>
        {copied && <p role="status">{copied}</p>}
        <button type="button" ref={closeRef} className="btn btn-primary" onClick={onClose}>I have copied these credentials</button>
      </div>
    </div>
  )
}

// Right slide-over drawer with backdrop, Esc to close and focus return.
export function Drawer({ open, title, sub, onClose, children, wide }) {
  const reduce = useReducedMotion()
  const closeRef = useRef(null)
  const returnRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    returnRef.current = document.activeElement
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      returnRef.current?.focus?.()
    }
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            className={'drawer' + (wide ? ' drawer-wide' : '')}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={reduce ? { opacity: 0 } : { x: 48, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: 48, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          >
            <div className="drawer-head">
              <div>
                <h2>{title}</h2>
                {sub && <p>{sub}</p>}
              </div>
              <button type="button" ref={closeRef} className="icon-btn" aria-label="Close panel" onClick={onClose}>
                <Icon name="close" size={19} />
              </button>
            </div>
            <div className="drawer-body">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}

// v3 is light only. The theme toggle and dark tokens were removed with
// the redesign; there is no theme state left to manage.

// Poll a reload function while the tab is visible. Pauses when hidden.
export function useLiveReload(reload, ms = 16000) {
  const [updatedAt, setUpdatedAt] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        reload()
        setUpdatedAt(new Date())
      }
    }, ms)
    return () => clearInterval(timer)
  }, [reload, ms])
  return updatedAt
}

export function LiveBadge({ updatedAt }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  const stamp = updatedAt || now
  return (
    <span className="live-badge" role="status" aria-label={'Live data, updated ' + time.format(stamp) + ' WAT'}>
      <span className="live-dot" aria-hidden="true" />
      Live | Updated {time.format(stamp)} WAT
    </span>
  )
}
