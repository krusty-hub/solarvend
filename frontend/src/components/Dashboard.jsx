import React, { useState } from 'react'
import { featureOf, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ngnKobo, when } from '../utils'
import { ComingSoon, Notice, Pagination, Panel, State, Stats, useNotice } from './common'

export function AlertRows({ items, onChanged }) {
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(null)
  const [openForm, setOpenForm] = useState(null)

  async function act(event, item, kind) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(item.id)
    notice.clear()
    try {
      if (kind === 'assign') await post('/v1/alerts/' + encodeURIComponent(item.id) + '/assign', { user_id: values.user_id })
      else await post('/v1/alerts/' + encodeURIComponent(item.id) + '/resolve', { note: values.note || '' })
      notice.ok(kind === 'assign' ? 'Alert assigned.' : 'Alert resolved.')
      setOpenForm(null)
      onChanged?.()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy(null)
    }
  }

  if (!items.length) return <p className="empty">No alerts to review.</p>
  return (
    <>
      <Notice status={status} />
      <ul className="alerts">
        {items.map(item => {
          const resolved = Boolean(item.resolved_at) || item.status === 'resolved'
          const formKey = openForm?.id === item.id ? openForm.kind : null
          return (
            <li key={item.id}>
              <span className={resolved ? 'light-dot' : 'dark-dot'} aria-hidden="true" />
              <div>
                <strong>{item.title || String(item.kind || item.type || 'Alert').replaceAll('_', ' ')}</strong>
                <p>
                  {[item.meter_id != null ? 'Meter #' + item.meter_id : null, item.label, item.detail || item.message,
                    item.status ? 'Status: ' + item.status : resolved ? 'Resolved' : 'Open',
                    item.assigned_to != null ? 'Assigned to user #' + item.assigned_to : item.assigned_user_id != null ? 'Assigned to user #' + item.assigned_user_id : null,
                    when(item.opened_at || item.created_at)].filter(Boolean).join(' | ')}
                </p>
                {formKey === 'assign' && (
                  <form className="inline-form" onSubmit={event => act(event, item, 'assign')}>
                    <label>Assign to user ID
                      <input name="user_id" required placeholder="User ID" />
                    </label>
                    <button className="primary" disabled={busy === item.id}>Assign</button>
                    <button type="button" onClick={() => setOpenForm(null)}>Cancel</button>
                  </form>
                )}
                {formKey === 'resolve' && (
                  <form className="inline-form" onSubmit={event => act(event, item, 'resolve')}>
                    <label>Resolution note
                      <input name="note" placeholder="What was done?" />
                    </label>
                    <button className="primary" disabled={busy === item.id}>Resolve alert</button>
                    <button type="button" onClick={() => setOpenForm(null)}>Cancel</button>
                  </form>
                )}
              </div>
              {!resolved && !formKey && (
                <div className="row-actions">
                  <button onClick={() => setOpenForm({ id: item.id, kind: 'assign' })}>Assign</button>
                  <button onClick={() => setOpenForm({ id: item.id, kind: 'resolve' })}>Resolve</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

export function Dashboard() {
  const features = useFeatures()
  const { data, error, status, loading, reload } = useFetch('/v1/dashboard')
  if (loading || error) {
    return <Panel title="Grid overview"><State loading={loading} error={error} status={status} reload={reload} /></Panel>
  }
  const health = data?.site_health
  return (
    <>
      <Stats entries={[
        ['Meters online', (data.meters_online ?? 0) + ' / ' + (data.meters_total ?? 0), 'Meters reporting right now'],
        ['Customers', data.customers_total ?? 0, 'Registered customers'],
        ['Sales today', ngnKobo(data.sales_today_kobo), 'Top-ups credited today'],
        ['Open alerts', data.alerts_open ?? 0, data.alerts_open ? 'Review the alert queue' : 'No open alerts'],
      ]} />
      <div className="overview-grid">
        <Panel title="Site health" sub="Solar, battery and load at the site">
          {health ? (
            <Stats entries={[
              ['Solar PV', health.pv_w == null ? 'Not available' : Number(health.pv_w).toLocaleString() + ' W', 'Current generation'],
              ['Battery', health.battery_soc == null ? 'Not available' : health.battery_soc + '%', 'State of charge'],
              ['Load', health.load_w == null ? 'Not available' : Number(health.load_w).toLocaleString() + ' W', 'Inverter: ' + (health.inverter_status || 'unknown')],
            ]} />
          ) : (
            <div className="panel-body">
              <ComingSoon feature={featureOf(features, 'hardware_gateway')} />
              <p>No site health telemetry yet. PV, battery and load appear here once a site gateway is connected.</p>
            </div>
          )}
        </Panel>
        <Panel title="Recent alerts" sub="Latest items needing attention">
          <AlertRows items={data.recent_alerts || []} onChanged={reload} />
        </Panel>
      </div>
    </>
  )
}

export function AlertsPage() {
  const features = useFeatures()
  const [page, setPage] = useState(1)
  const pageSize = 20
  const { data, error, status, loading, reload } = useFetch('/v1/alerts' + qs({ page, page_size: pageSize }))
  const items = itemsOf(data)
  return (
    <Panel title="Alert queue" sub="Assign alerts to a user or resolve them with a note">
      <div className="panel-body">
        <ComingSoon feature={featureOf(features, 'sms_termii')} />
      </div>
      <State loading={loading} error={error} status={status} reload={reload} empty={!items.length} emptyText="No alerts. The queue is clear.">
        <AlertRows items={items} onChanged={reload} />
        <Pagination page={page} total={data?.total ?? items.length} pageSize={pageSize} onPage={setPage} />
      </State>
    </Panel>
  )
}
