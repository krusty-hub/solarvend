import React, { useState } from 'react'
import { displayValue, labelOf, recordName } from '../utils'

export function Panel({ title, sub, actions, children }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {actions}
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
        <span className="coming-soon-badge">Coming soon</span>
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

export function State({ loading, error, status, empty, emptyText, reload, children }) {
  if (loading) return <p className="empty" role="status">Loading...</p>
  if (error) {
    return (
      <div className="panel-body">
        <p role="alert" className="error">
          {status === 403 ? 'Permission denied. ' : ''}{error}
        </p>
        {reload && <button onClick={reload}>Try again</button>}
      </div>
    )
  }
  if (empty) return <p className="empty">{emptyText || 'Nothing here yet.'}</p>
  return children
}

export function Notice({ status }) {
  if (!status?.text) return null
  return <p role={status.failed ? 'alert' : 'status'} className={status.failed ? 'error' : 'success'}>{status.text}</p>
}

export function useNotice() {
  const [status, setStatus] = useState(null)
  return [status, {
    ok: text => setStatus({ text, failed: false }),
    fail: err => setStatus({ text: typeof err === 'string' ? err : err.message, failed: true }),
    clear: () => setStatus(null),
  }]
}

export function Pagination({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize))
  return (
    <div className="pagination">
      <span>{total ?? 0} records | Page {page} of {pages}</span>
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  )
}

// Generic table over record objects. columns: array of keys, or null for all keys of first row.
export function RecordTable({ items, columns, onSelect, selectedId, actions }) {
  if (!items.length) return null
  const keys = columns || Object.keys(items[0]).filter(key => typeof items[0][key] !== 'object' || items[0][key] === null)
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {keys.map(key => <th key={key}>{labelOf(key)}</th>)}
            {actions && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id ?? item.reference ?? index} className={selectedId != null && String(item.id) === String(selectedId) ? 'selected' : ''}>
              {keys.map((key, keyIndex) => (
                <td key={key} className={typeof item[key] === 'number' ? 'numeric' : ''}>
                  {keyIndex === 0 && onSelect ? (
                    <button className="meter-link" onClick={() => onSelect(item)}>{displayValue(key, item[key])}</button>
                  ) : displayValue(key, item[key])}
                </td>
              ))}
              {actions && <td><div className="row-actions">{actions(item)}</div></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function KeyValues({ record, keys }) {
  if (!record) return <p className="empty">No details available.</p>
  const list = keys || Object.keys(record)
  return (
    <dl className="kv">
      {list.map(key => (
        <div key={key}>
          <dt>{labelOf(key)}</dt>
          <dd>{displayValue(key, record[key])}</dd>
        </div>
      ))}
    </dl>
  )
}

export function IdSelect({ name, label, items, required, allowBlank = true, blankLabel = 'None' }) {
  if (!items?.length) {
    return (
      <label>{label} (ID)
        <input name={name} required={required} placeholder="Enter ID" />
      </label>
    )
  }
  return (
    <label>{label}
      <select name={name} required={required} defaultValue="">
        {allowBlank && <option value="">{blankLabel}</option>}
        {items.map(item => <option key={item.id} value={item.id}>{recordName(item)} (#{item.id})</option>)}
      </select>
    </label>
  )
}

export function CredentialModal({ credential, onClose }) {
  const [copied, setCopied] = useState('')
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
        <h2 id="credential-title">Meter credentials, shown once</h2>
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
                <button type="button" onClick={() => copy(label, value)}>Copy</button>
              </dd>
            </div>
          ))}
        </dl>
        {copied && <p role="status">{copied}</p>}
        <button className="primary" onClick={onClose}>I have copied these credentials</button>
      </div>
    </div>
  )
}

export function Stats({ entries }) {
  return (
    <div className="stats">
      {entries.map(([label, value, detail]) => (
        <section className="stat" key={label}>
          <h2>{label}</h2>
          <strong>{value}</strong>
          <p>{detail}</p>
        </section>
      ))}
    </div>
  )
}
