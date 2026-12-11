import React, { useState } from 'react'
import { itemsOf, patch, post, qs, useFetch } from '../api'
import { amps, formBody, ngn, seen, volt } from '../utils'
import { CredentialModal, IdSelect, KeyValues, Notice, Pagination, Panel, RecordTable, State, useNotice } from './common'
import { ReadingsChart } from './Chart'
import { Signal } from './Wordmark'

function MeterDetail({ meter, customers, onChanged }) {
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')
  const [credential, setCredential] = useState(null)
  const [range, setRange] = useState({ from: '', to: '' })
  const [historyPage, setHistoryPage] = useState(1)
  const historySize = 100
  const history = useFetch('/v1/meters/' + encodeURIComponent(meter.id) + '/history' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
    page: historyPage, page_size: historySize,
  }))
  const points = [...itemsOf(history.data)].sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
  const base = '/v1/meters/' + encodeURIComponent(meter.id)

  async function run(label, action, success) {
    setBusy(label)
    notice.clear()
    try {
      const result = await action()
      if (success) notice.ok(success)
      onChanged?.()
      return result
    } catch (err) {
      notice.fail(err)
      return null
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <CredentialModal credential={credential} onClose={() => setCredential(null)} />
      <Panel title={'Meter #' + meter.id + (meter.label ? ' | ' + meter.label : '')} sub="Detail, readings history and controls">
        <div className="panel-body">
          <KeyValues record={meter} keys={['id', 'label', 'kind', 'status', 'site_id', 'feeder_id', 'customer_id', 'customer_name', 'balance', 'desired_on', 'online', 'last_seen', 'voltage_mv', 'current_ma', 'wh', 'relay_confirmed']} />
          <Notice status={status} />
        </div>
      </Panel>

      <Panel title="Readings history" sub="Voltage and current over time, WAT">
        <form className="panel-body inline-form" onSubmit={event => {
          event.preventDefault()
          const values = Object.fromEntries(new FormData(event.currentTarget))
          setRange({ from: values.from, to: values.to })
          setHistoryPage(1)
        }}>
          <label>From<input name="from" type="datetime-local" defaultValue={range.from} /></label>
          <label>To<input name="to" type="datetime-local" defaultValue={range.to} /></label>
          <button>Apply range</button>
        </form>
        <State loading={history.loading} error={history.error} status={history.status} reload={history.reload}
          empty={!points.length} emptyText="No readings recorded for this meter in the selected period.">
          <div className="panel-body"><ReadingsChart points={points} /></div>
          <RecordTable items={points} columns={['recorded_at', 'voltage_mv', 'current_ma', 'wh']} />
          <Pagination page={historyPage} total={history.data?.total ?? points.length} pageSize={historySize} onPage={setHistoryPage} />
        </State>
      </Panel>

      <div className="form-grid">
        <Panel title="Supply override" sub="Force supply on or off. A reason is recorded.">
          <form className="panel-body" onSubmit={event => {
            event.preventDefault()
            const values = Object.fromEntries(new FormData(event.currentTarget))
            run('override', () => post(base + '/override', { desired_on: values.desired_on === 'true', reason: values.reason }), 'Override saved. The meter will apply it when it next connects.')
          }}>
            <label>Desired supply
              <select name="desired_on" defaultValue={String(Boolean(meter.desired_on))}>
                <option value="true">On</option>
                <option value="false">Off</option>
              </select>
            </label>
            <label>Reason
              <input name="reason" required placeholder="Why is this override needed?" />
            </label>
            <button className="primary" disabled={busy === 'override'}>{busy === 'override' ? 'Saving...' : 'Apply override'}</button>
          </form>
        </Panel>

        <Panel title="Assign customer" sub="Move this meter to a customer account">
          <form className="panel-body" onSubmit={event => {
            event.preventDefault()
            const body = formBody(event.currentTarget)
            run('assign', () => post(base + '/assign', body), 'Meter assigned.')
          }}>
            <IdSelect name="customer_id" label="Customer" items={customers} required allowBlank={false} />
            <label>Reason
              <input name="reason" required placeholder="Why is the meter moving?" />
            </label>
            <button className="primary" disabled={busy === 'assign'}>{busy === 'assign' ? 'Saving...' : 'Assign meter'}</button>
          </form>
        </Panel>

        <Panel title="Edit meter" sub="Update the label or status">
          <form className="panel-body" onSubmit={event => {
            event.preventDefault()
            run('edit', () => patch(base, formBody(event.currentTarget)), 'Meter updated.')
          }}>
            <label>Label<input name="label" defaultValue={meter.label || ''} /></label>
            <label>Status<input name="status" defaultValue={meter.status || ''} placeholder="For example active" /></label>
            <button className="primary" disabled={busy === 'edit'}>{busy === 'edit' ? 'Saving...' : 'Save changes'}</button>
          </form>
        </Panel>

        <Panel title="Device credentials" sub="Provisioning keys are shown once only">
          <div className="panel-body stack">
            <p>Provision a new meter, rotate keys if they may have leaked, or revoke access for a retired device.</p>
            <div className="row-actions">
              <button disabled={Boolean(busy)} onClick={async () => {
                const result = await run('provision', () => post(base + '/provision', {}))
                if (result) setCredential(result)
              }}>{busy === 'provision' ? 'Provisioning...' : 'Provision'}</button>
              <button disabled={Boolean(busy)} onClick={async () => {
                if (!window.confirm('Rotate credentials? The meter will stop connecting until it uses the new keys.')) return
                const result = await run('rotate', () => post(base + '/credentials/rotate', {}))
                if (result) setCredential(result)
              }}>{busy === 'rotate' ? 'Rotating...' : 'Rotate credentials'}</button>
              <button disabled={Boolean(busy)} onClick={() => {
                if (!window.confirm('Revoke credentials? This meter will no longer be able to connect.')) return
                run('revoke', () => post(base + '/credentials/revoke', {}), 'Credentials revoked.')
              }}>{busy === 'revoke' ? 'Revoking...' : 'Revoke'}</button>
            </div>
          </div>
        </Panel>
      </div>
    </>
  )
}

export function MetersPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [siteId, setSiteId] = useState('')
  const [selected, setSelected] = useState(null)
  const pageSize = 20
  const list = useFetch('/v1/meters' + qs({ page, page_size: pageSize, q: query, site_id: siteId }))
  const customersFetch = useFetch('/v1/customers' + qs({ page: 1, page_size: 100 }))
  const items = itemsOf(list.data)
  const current = selected ? items.find(item => String(item.id) === String(selected.id)) || selected : null

  return (
    <>
      <Panel title="Meters" sub="Search the registry, then select a meter for detail and controls"
        actions={(
          <form className="filters" onSubmit={event => {
            event.preventDefault()
            const values = Object.fromEntries(new FormData(event.currentTarget))
            setQuery(values.q.trim())
            setSiteId(values.site_id.trim())
            setPage(1)
          }}>
            <input name="q" aria-label="Search meters" placeholder="Search label, serial, customer..." defaultValue={query} />
            <input name="site_id" aria-label="Site ID" placeholder="Site ID" defaultValue={siteId} />
            <button>Search</button>
          </form>
        )}>
        <State loading={list.loading} error={list.error} status={list.status} reload={list.reload}
          empty={!items.length} emptyText="No meters found. Register meters in the Registry, or clear the search.">
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Meter</th><th>Customer</th><th>Kind</th><th>Status</th><th>Balance</th><th>Supply</th><th>Voltage</th><th>Current</th><th>Energy</th><th>Last seen</th></tr>
              </thead>
              <tbody>
                {items.map(item => (
                  <tr key={item.id} className={current && String(current.id) === String(item.id) ? 'selected' : ''}>
                    <td>
                      <button className="meter-link" onClick={() => setSelected(item)}>#{item.id}</button>
                      <span>{item.label || ''}</span>
                    </td>
                    <td>{item.customer_name || (item.customer_id != null ? '#' + item.customer_id : 'Unassigned')}</td>
                    <td>{item.kind || 'Not set'}</td>
                    <td><Signal online={item.online} /> <span className="muted">{item.status || ''}</span></td>
                    <td className="numeric">{ngn(item.balance)}</td>
                    <td>{item.desired_on ? 'On' : 'Off'}{item.relay_confirmed ? '' : ' (unconfirmed)'}</td>
                    <td className="numeric">{volt(item.voltage_mv)}</td>
                    <td className="numeric">{amps(item.current_ma)}</td>
                    <td className="numeric">{item.wh == null ? 'Not available' : Number(item.wh).toLocaleString() + ' Wh'}</td>
                    <td className="numeric">{seen(item.last_seen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={list.data?.total ?? items.length} pageSize={pageSize} onPage={setPage} />
        </State>
      </Panel>
      {current
        ? <MeterDetail key={current.id} meter={current} customers={itemsOf(customersFetch.data)} onChanged={list.reload} />
        : <p className="empty">Select a meter above to see readings history, override supply, assign a customer, or manage device credentials.</p>}
    </>
  )
}
