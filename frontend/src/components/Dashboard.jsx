import React, { useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { AnimatePresence, motion } from 'motion/react'
import { featureOf, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ageOf, labelOf, ngn, ngnKobo, time, watts } from '../utils'
import { ComingSoon, CountUp, EmptyState, LiveBadge, Notice, Pagination, Panel, Pill, Skeleton, useLiveReload, useNotice } from './common'
import { Icon } from './Icon'
import { GenerationChart, expectedGenAt, watHourNow } from './Chart'

// v3 operator overview. One dashboard response plus the alerts, meters,
// feeders, and summary lists drive every number, and the alerts card
// counts derive from the alerts list itself so card and list cannot
// disagree. The generation curve is a clear-sky expected model scaled
// to the measured PV reading; load is measured feeder history. The API
// exposes no PV history yet, and the chart says so.

const KIND_TITLES = {
  low_balance: 'Low balance',
  tamper: 'Tamper detected',
  feeder_loss: 'Feeder loss',
  offline: 'Meter offline',
  meter_offline: 'Meter offline',
  high_consumption: 'High consumption',
  voltage: 'Voltage problem',
  relay: 'Relay problem',
}

export const alertTitle = item => item.title || KIND_TITLES[item.kind] || labelOf(item.kind || item.type || 'Alert')
export const severityOf = item => {
  if (item.resolved_at || item.cleared_at || item.status === 'resolved') return 'resolved'
  const sev = String(item.severity || '').toLowerCase()
  if (sev === 'critical' || sev === 'high') return 'critical'
  if (sev === 'warning' || sev === 'medium') return 'warning'
  return 'info'
}
const SEVERITY_ORDER = ['critical', 'warning', 'info', 'resolved']
const SEVERITY_LABELS = { critical: 'Critical', warning: 'Warning', info: 'Information', resolved: 'Resolved' }

function useUsers(enabled) {
  const { data } = useFetch(enabled ? '/v1/users' + qs({ page: 1, page_size: 100 }) : null)
  return itemsOf(data)
}

export function AlertRows({ items, onChanged, grouped = false }) {
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(null)
  const [openForm, setOpenForm] = useState(null)
  const seenIds = useRef(null)
  if (seenIds.current === null) seenIds.current = new Set(items.map(i => i.id))
  const isFresh = item => {
    const opened = Date.parse(item.opened_at || item.created_at || '')
    if (Number.isFinite(opened) && Date.now() - opened < 150000) return true
    return !seenIds.current.has(item.id)
  }
  items.forEach(i => seenIds.current.add(i.id))
  const needUsers = openForm?.kind === 'assign' || items.some(item => (item.assigned_to ?? item.assigned_user_id) != null)
  const users = useUsers(needUsers)
  const userName = id => {
    const user = users.find(u => String(u.id) === String(id))
    return user ? (user.name || user.email) : 'user #' + id
  }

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

  if (!items.length) {
    return <EmptyState icon="shield" title="No open alerts" copy="Detection is running and nothing needs attention right now." />
  }

  const groups = grouped
    ? SEVERITY_ORDER.map(sev => [sev, items.filter(item => severityOf(item) === sev)]).filter(([, list]) => list.length)
    : [[null, items]]

  const row = item => {
    const sev = severityOf(item)
    const resolved = sev === 'resolved'
    const formKey = openForm?.id === item.id ? openForm.kind : null
    const assignedId = item.assigned_to ?? item.assigned_user_id
    return (
      <motion.li
        key={item.id}
        layout
        initial={{ opacity: 0, y: -14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      >
        <span className={'alert-icon ' + sev}><Icon name={resolved ? 'check' : 'alert'} size={18} /></span>
        <div className="alert-main">
          <strong>{alertTitle(item)}</strong>
          <div className="alert-meta">
            {!resolved && isFresh(item) && <span className="pill pill-fresh">just now</span>}
            {item.label && <span>{item.label}</span>}
            {item.meter_id != null && <span className="mono">{item.meter_id}</span>}
            <span>{ageOf(item.opened_at || item.created_at)}</span>
            {assignedId != null && <span>Assigned to {userName(assignedId)}</span>}
            {resolved && <Pill tone="ok">Resolved</Pill>}
          </div>
          {(item.detail || item.message) && <p className="small" style={{ marginTop: 3 }}>{item.detail || item.message}</p>}
          {formKey === 'assign' && (
            <form className="inline-form alert-form" onSubmit={event => act(event, item, 'assign')}>
              <label className="field">
                <span className="field-label">Assign to</span>
                <span className="select-wrap">
                  <select name="user_id" required defaultValue="">
                    <option value="" disabled>Choose a team member</option>
                    {users.map(user => <option key={user.id} value={user.id}>{user.name || user.email}</option>)}
                  </select>
                  <Icon name="chevronDown" size={15} className="select-chevron" />
                </span>
              </label>
              <button type="submit" className="btn btn-primary btn-small" disabled={busy === item.id || !users.length}>Assign</button>
              <button type="button" className="btn btn-small" onClick={() => setOpenForm(null)}>Cancel</button>
            </form>
          )}
          {formKey === 'resolve' && (
            <form className="inline-form alert-form" onSubmit={event => act(event, item, 'resolve')}>
              <label className="field">
                <span className="field-label">Resolution note</span>
                <input name="note" placeholder="What was done?" />
              </label>
              <button type="submit" className="btn btn-primary btn-small" disabled={busy === item.id}>Resolve alert</button>
              <button type="button" className="btn btn-small" onClick={() => setOpenForm(null)}>Cancel</button>
            </form>
          )}
        </div>
        {!resolved && !formKey && (
          <div className="alert-actions">
            <button type="button" className="btn btn-small" onClick={() => setOpenForm({ id: item.id, kind: 'assign' })}>
              <Icon name="users" size={14} /> Assign
            </button>
            <button type="button" className="btn btn-small" onClick={() => setOpenForm({ id: item.id, kind: 'resolve' })}>
              <Icon name="check" size={14} /> Resolve
            </button>
          </div>
        )}
      </motion.li>
    )
  }

  return (
    <>
      <Notice status={status} />
      {groups.map(([sev, list]) => (
        <div key={sev || 'all'}>
          {sev && (
            <div className="alert-group-head">
              <Pill tone={sev === 'critical' ? 'bad' : sev === 'warning' ? 'warn' : sev === 'resolved' ? 'ok' : 'info'}>{SEVERITY_LABELS[sev]}</Pill>
              <span className="muted small">{list.length} alert{list.length === 1 ? '' : 's'}</span>
            </div>
          )}
          <ul className="alerts">
            <AnimatePresence initial={false}>{list.map(row)}</AnimatePresence>
          </ul>
        </div>
      ))}
    </>
  )
}

function feederRows(meters, feeders) {
  const byFeeder = new Map()
  meters.forEach(m => {
    if (m.kind === 'feeder') return
    const key = m.feeder_id
    if (!byFeeder.has(key)) byFeeder.set(key, { total: 0, online: 0, wh: 0, readings: 0 })
    const entry = byFeeder.get(key)
    entry.total += 1
    if (m.online) entry.online += 1
    if (m.wh != null) { entry.wh += m.wh; entry.readings += 1 }
  })
  return feeders.map(feeder => {
    const feederMeter = meters.find(m => m.id === feeder.feeder_meter_id)
    const agg = byFeeder.get(feeder.id) || { total: 0, online: 0, wh: 0, readings: 0 }
    const feederWh = feederMeter?.wh
    const loss = feederWh != null && feederWh > 0 && agg.readings > 0 ? ((feederWh - agg.wh) / feederWh) * 100 : null
    return { feeder, feederMeter, agg, loss }
  })
}

function FeedersPanel({ meters, feeders, loading, soc }) {
  const rows = useMemo(() => feederRows(meters, feeders), [meters, feeders])
  if (!rows.length && loading) return <div aria-hidden="true"><Skeleton lines={5} /></div>
  if (!rows.length) return <EmptyState icon="feeder" title="No feeders yet" copy="Feeders appear here once they are registered." />
  return (
    <>
      <div className="feeder-list">
        {rows.map(({ feeder, feederMeter, agg, loss }) => {
          const onlineShare = agg.total ? agg.online / agg.total : 0
          const statusText = feederMeter?.wh == null ? 'No readings yet' : feederMeter?.online ? 'Reporting' : 'Feeder meter quiet'
          return (
            <div className="feeder" key={feeder.id}>
              <div className="fh"><span className="fn">{feeder.name}</span><span className="fm num">{agg.online} / {agg.total} online</span></div>
              <div className="meter-row"><span>Meters reporting</span><span className="mv num">{Math.round(onlineShare * 100)}%</span></div>
              <div className="bar"><i style={{ transform: 'scaleX(' + onlineShare + ')' }} /></div>
              <div className="meter-row">
                <span>Feeder loss</span>
                <span className="mv num">{loss == null ? 'Not measurable yet' : loss.toFixed(1) + '%'}</span>
              </div>
              {loss != null && <div className="bar green"><i style={{ transform: 'scaleX(' + Math.min(1, loss / 25) + ')' }} /></div>}
              <div className="meter-row"><span>Feeder meter</span><span className="mv">{statusText}</span></div>
            </div>
          )
        })}
      </div>
      {soc != null && (
        <>
          <div className="meter-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 16, marginTop: 18 }}><span>Grid battery</span><span className="mv num">{soc}%</span></div>
          <div className="bar green"><i style={{ transform: 'scaleX(' + soc / 100 + ')' }} /></div>
        </>
      )}
    </>
  )
}

function GenerationPanel({ meters, health }) {
  const feederMeters = meters.filter(m => m.kind === 'feeder' && m.wh != null).slice(0, 3)
  const histories = [
    useFetch(feederMeters[0] ? '/v1/meters/' + feederMeters[0].id + '/history' + qs({ page: 1, page_size: 200 }) : null),
    useFetch(feederMeters[1] ? '/v1/meters/' + feederMeters[1].id + '/history' + qs({ page: 1, page_size: 200 }) : null),
    useFetch(feederMeters[2] ? '/v1/meters/' + feederMeters[2].id + '/history' + qs({ page: 1, page_size: 200 }) : null),
  ]
  const nowHour = watHourNow()
  const chartNow = Math.max(6.2, Math.min(18.8, nowHour))
  const pvNow = health?.pv_w ?? 0
  const loadNow = health?.load_w ?? 0

  const loadPoints = useMemo(() => {
    // Readings land every few seconds, so average each feeder meter
    // within a quarter-hour bucket first, then sum the meters.
    const byHour = new Map()
    histories.forEach(h => {
      const perBucket = new Map()
      itemsOf(h.data).forEach(p => {
        if (p.power_w == null) return
        const t = Date.parse(p.recorded_at)
        if (!Number.isFinite(t)) return
        const hour = watHourNow(new Date(t))
        const bucket = Math.round(hour * 4) / 4
        const agg = perBucket.get(bucket) || { sum: 0, n: 0 }
        agg.sum += Number(p.power_w)
        agg.n += 1
        perBucket.set(bucket, agg)
      })
      perBucket.forEach((agg, bucket) => {
        byHour.set(bucket, (byHour.get(bucket) || 0) + agg.sum / agg.n)
      })
    })
    return [...byHour.entries()].map(([h, v]) => ({ h, v })).sort((a, b) => a.h - b.h)
  }, [histories[0].data, histories[1].data, histories[2].data]) // eslint-disable-line react-hooks/exhaustive-deps

  const genExpected = useMemo(() => {
    const pts = []
    for (let h = 6; h <= 19.001; h += 0.15) pts.push({ h, v: expectedGenAt(h, pvNow, chartNow) })
    return pts
  }, [pvNow, chartNow])

  const loading = histories.some(h => h.loading && !h.data)
  const surplus = pvNow >= loadNow

  return (
    <>
      <p className="live-now">
        Now generating <b className="num">{watts(pvNow) || '0 W'}</b> against <b className="num">{watts(loadNow) || '0 W'}</b> of load. {surplus ? 'The surplus is charging the battery.' : 'The battery covers the shortfall.'}
      </p>
      {loading && loadPoints.length < 2 ? <Skeleton rows={4} /> : (
        <GenerationChart
          genExpected={genExpected}
          loadPoints={loadPoints}
          nowHour={chartNow}
          pvNow={pvNow}
          ariaLabel="Line chart of solar generation and load from 06:00 to 19:00 WAT. The generation curve is an expected clear-sky model scaled to the measured PV reading at now, shown dashed. Load is measured feeder meter history, shown solid."
        />
      )}
      <p className="small" style={{ marginTop: 12 }}>
        Generation history is not exposed by the API yet, so the dashed curve is the expected clear-sky model scaled to the measured PV reading at now. Load is measured feeder history.
        {health?.recorded_at ? ' Site reading ' + time.format(new Date(health.recorded_at)) + ' WAT.' : ''}
      </p>
    </>
  )
}

function MetersPanel({ meters, feeders, goTo }) {
  const [query, setQuery] = useState('')
  const feederName = id => feeders.find(f => String(f.id) === String(id))?.name || 'Unassigned'
  const customerMeters = meters.filter(m => m.kind !== 'feeder')
  const recent = [...customerMeters]
    .sort((a, b) => Date.parse(b.last_seen || 0) - Date.parse(a.last_seen || 0))
    .slice(0, 6)
  const shown = recent.filter(m => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return [m.label, m.id, m.serial, m.customer_name, feederName(m.feeder_id)].filter(Boolean).join(' ').toLowerCase().includes(q)
  })
  const statusOf = m => {
    if (!m.online) return { cls: 'off', text: m.last_seen ? 'Silent, last seen ' + ageOf(m.last_seen) : 'Offline' }
    const bal = Number(m.balance)
    if (Number.isFinite(bal) && bal < 20000) return { cls: 'warn', text: 'Low credit' }
    return { cls: '', text: 'Online' }
  }
  return (
    <>
      <div className="panel-head" style={{ padding: 0 }}>
        <div>
          <h2>Meters</h2>
          <p className="psub">{customerMeters.length} registered meters. Showing the six most recent activity.</p>
        </div>
        <span className="panel-actions search">
          <Icon name="search" size={15} />
          <input type="search" placeholder="Search meters" aria-label="Search meters" value={query} onChange={e => setQuery(e.target.value)} />
        </span>
      </div>
      {shown.length ? (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Meter</th><th>Feeder</th><th>Customer</th><th className="r">Balance</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map(m => {
                const st = statusOf(m)
                return (
                  <tr key={m.id}>
                    <td className="strong">{m.label || m.serial || m.id}</td>
                    <td>{feederName(m.feeder_id)}</td>
                    <td>{m.customer_name || 'Unassigned'}</td>
                    <td className="r num">{ngn(m.balance)}</td>
                    <td><span className={'status ' + st.cls}><i />{st.text}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon="meter" title={query ? 'No meters match' : 'No meters yet'} copy={query ? 'Try a different search.' : 'Meters appear here once they are registered.'} />
      )}
      <div style={{ marginTop: 16 }}>
        <button type="button" className="btn btn-small" onClick={() => goTo?.('Meters')}>View all meters <Icon name="arrowUpRight" size={14} /></button>
      </div>
    </>
  )
}

function LedgerPanel({ summary, salesTodayKobo }) {
  const sales = summary?.sales || []
  const providerLabel = p => p === 'agent_cash' ? 'Agent cash top-ups' : p === 'local' ? 'Demo checkout top-ups' : labelOf(p || 'Sales')
  return (
    <>
      <h2>Revenue ledger</h2>
      <p className="psub">Double-entry. Sales by provider today, amounts in naira.</p>
      {sales.length ? (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Entry</th><th className="r">Top-ups</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {sales.map((row, i) => (
                <tr key={i}>
                  <td>{providerLabel(row.provider)}</td>
                  <td className="r num">{row.count ?? 0}</td>
                  <td className="r num pos">+{ngnKobo(row.total_kobo)}</td>
                </tr>
              ))}
              <tr className="total-row"><td>Net today</td><td className="r num">{sales.reduce((s, r) => s + (r.count || 0), 0)}</td><td className="r num">+{ngnKobo(salesTodayKobo)}</td></tr>
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon="cash" title="No sales yet today" copy="Top-ups land here as agents sell credit." />
      )}
    </>
  )
}

export function Dashboard({ goTo }) {
  const features = useFeatures()
  const dash = useFetch('/v1/dashboard')
  const stage2 = Boolean(dash.data)
  const alerts = useFetch(stage2 ? '/v1/alerts' + qs({ page: 1, page_size: 100 }) : null)
  const metersA = useFetch(stage2 ? '/v1/meters' + qs({ page: 1, page_size: 100 }) : null)
  const stage3 = Boolean(metersA.data)
  const metersB = useFetch(stage3 ? '/v1/meters' + qs({ page: 2, page_size: 100 }) : null)
  const stage4 = Boolean(metersB.data) || Boolean(metersB.error)
  const feeders = useFetch(stage4 ? '/v1/feeders' + qs({ page: 1, page_size: 100 }) : null)
  const summary = useFetch(stage4 ? '/v1/reports/summary' : null)
  const [paused, setPaused] = useState(false)
  const rootRef = useRef(null)
  const enteredRef = useRef(false)
  const pausedRef = useRef(false)
  pausedRef.current = paused
  const pollTick = useRef(0)
  const updatedAt = useLiveReload(() => {
    if (pausedRef.current) return
    pollTick.current += 1
    dash.reload()
    alerts.reload()
    if (pollTick.current % 2 === 0) { metersA.reload(); metersB.reload() }
  })

  // Panels settle in once, when the first data lands. Live reloads
  // after that swap values in place with no re-entry motion.
  useGSAP(() => {
    if (enteredRef.current || !rootRef.current) return
    enteredRef.current = true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    gsap.from(rootRef.current.querySelectorAll('.stat-strip .cell, .grid2 .panel, .dash-grid .panel'), {
      y: 14, autoAlpha: 0, duration: 0.55, ease: 'power3.out', stagger: 0.06, clearProps: 'transform,opacity,visibility',
    })
  }, { scope: rootRef, dependencies: [Boolean(dash.data)] })

  if (!dash.data && dash.loading) {
    return (
      <>
        <div className="panel stat-strip">{[1, 2, 3, 4].map(i => <div key={i} className="cell"><Skeleton rows={2} /></div>)}</div>
        <Panel title="Grid overview"><Skeleton rows={6} /></Panel>
      </>
    )
  }
  if (!dash.data) {
    return (
      <Panel title="Grid overview">
        <div className="panel-body">
          <p role="alert" className="error">{dash.error || 'Dashboard data could not be loaded.'}</p>
          <button type="button" className="btn" onClick={dash.reload}><Icon name="refresh" size={15} /> Try again</button>
        </div>
      </Panel>
    )
  }

  const data = dash.data
  const health = data.site_health
  const meters = [...itemsOf(metersA.data), ...itemsOf(metersB.data)]
  const feederList = itemsOf(feeders.data)
  const alertItems = itemsOf(alerts.data)
  const openAlerts = alertItems.filter(item => severityOf(item) !== 'resolved')
  const sevCounts = {
    critical: openAlerts.filter(i => severityOf(i) === 'critical').length,
    warning: openAlerts.filter(i => severityOf(i) === 'warning').length,
    info: openAlerts.filter(i => severityOf(i) === 'info').length,
  }
  const alertsCount = alerts.data ? openAlerts.length : (data.alerts_open ?? 0)
  const salesCount = (summary.data?.sales || []).reduce((sum, row) => sum + (row.count || 0), 0)
  const recentAlerts = (data.recent_alerts || []).slice(0, 6)
  const soc = health?.battery_soc ?? null
  const feederCount = feederList.length || 2

  return (
    <div ref={rootRef}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <span className="updated"><span className="live-dot" aria-hidden="true" />Updated <b className="num">{time.format(updatedAt)} WAT</b></span>
        <button type="button" className="btn btn-quiet btn-sm" aria-pressed={paused} onClick={() => setPaused(v => !v)}>
          {paused ? 'Resume live updates' : 'Pause live updates'}
        </button>
      </div>

      <section className="panel stat-strip" aria-label="Key figures">
        <div className="cell">
          <div className="k">Meters online</div>
          <div className="v num"><CountUp value={data.meters_online ?? 0} format={v => Math.round(v).toLocaleString('en-NG')} /> <small>/ {(data.meters_total ?? 0).toLocaleString('en-NG')}</small></div>
          <div className="d"><b>Reporting now</b> across {feederCount} feeder{feederCount === 1 ? '' : 's'}</div>
        </div>
        <div className="cell">
          <div className="k">Sales today</div>
          <div className="v num"><CountUp value={(data.sales_today_kobo ?? 0) / 100} format={v => '₦' + v.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /></div>
          <div className="d">{salesCount ? salesCount + ' top-up' + (salesCount === 1 ? '' : 's') + ' credited today' : 'Top-ups credited today'}</div>
        </div>
        <div className="cell">
          <div className="k">Battery</div>
          <div className="v num">{soc == null ? 'n/a' : <><CountUp value={soc} format={v => String(Math.round(v))} /><small>%</small></>}</div>
          {soc != null && <div className="bar green"><i style={{ transform: 'scaleX(' + Math.min(100, soc) / 100 + ')' }} /></div>}
          <div className="d">{health ? ((health.pv_w ?? 0) >= (health.load_w ?? 0) ? 'Charging from surplus PV' : 'Covering the load shortfall') : 'No site telemetry yet'}</div>
        </div>
        <div className="cell">
          <div className="k">Open alerts</div>
          <div className="v num"><CountUp value={alertsCount} format={v => Math.round(v).toLocaleString('en-NG')} /></div>
          <div className="d">{alerts.data ? sevCounts.critical + ' critical, ' + sevCounts.warning + ' warning' + (sevCounts.warning === 1 ? '' : 's') + ', ' + sevCounts.info + ' info' : 'Counting by severity'}</div>
        </div>
      </section>

      <div className="grid2">
        <section className="panel panel-pad" aria-label="Generation and load">
          <div className="panel-head">
            <div>
              <h2>Generation and load, today</h2>
              <p className="psub">Solar generation against homes and load, in watts.</p>
            </div>
            <span className="panel-actions legend" aria-hidden="true">
              <span><i style={{ background: 'var(--green)' }} />Generation</span>
              <span><i style={{ background: 'var(--faint)' }} />Load</span>
              <span><i style={{ background: 'repeating-linear-gradient(90deg,var(--green) 0 4px,transparent 4px 7px)' }} />Expected</span>
            </span>
          </div>
          {health ? (
            <GenerationPanel meters={meters} health={health} />
          ) : (
            <>
              <ComingSoon feature={featureOf(features, 'hardware_gateway')} />
              <EmptyState icon="solarPanel" title="No site telemetry yet" copy="PV, battery and load appear here once a site gateway is connected." />
            </>
          )}
        </section>

        <section className="panel panel-pad" aria-label="Feeders">
          <h2>Feeders</h2>
          <p className="psub">Meters online and feeder loss, from the same live lists.</p>
          <FeedersPanel meters={meters} feeders={feederList} loading={feeders.loading || metersA.loading || !stage4} soc={soc} />
        </section>
      </div>

      <div className="grid2">
        <section className="panel panel-pad" aria-label="Meters">
          <MetersPanel meters={meters} feeders={feederList} goTo={goTo} />
        </section>
        <section className="panel panel-pad" aria-label="Revenue ledger">
          <LedgerPanel summary={summary.data} salesTodayKobo={data.sales_today_kobo ?? 0} />
        </section>
      </div>

      <section className="panel" style={{ marginTop: 20 }} aria-label="Open alerts">
        <div className="panel-head">
          <div>
            <h2>Open alerts</h2>
            <p className="psub">{alertsCount} open. {sevCounts.critical} critical, {sevCounts.warning} warnings, {sevCounts.info} info.</p>
          </div>
          <span className="panel-actions"><LiveBadge updatedAt={updatedAt} /></span>
        </div>
        <AlertRows items={recentAlerts} onChanged={() => { dash.reload(); alerts.reload() }} grouped />
        <div className="view-all">
          <button type="button" className="btn btn-small" onClick={() => goTo?.('Alerts')}>
            View all alerts <Icon name="arrowUpRight" size={14} />
          </button>
        </div>
      </section>
    </div>
  )
}

export function AlertsPage() {
  const features = useFeatures()
  const [filter, setFilter] = useState('open')
  const [page, setPage] = useState(1)
  const pageSize = 15
  const list = useFetch('/v1/alerts' + qs({ page: 1, page_size: 100 }))
  const updatedAt = useLiveReload(list.reload)
  const items = itemsOf(list.data)
  const counts = {
    open: items.filter(i => severityOf(i) !== 'resolved').length,
    critical: items.filter(i => severityOf(i) === 'critical').length,
    warning: items.filter(i => severityOf(i) === 'warning').length,
    info: items.filter(i => severityOf(i) === 'info').length,
    resolved: items.filter(i => severityOf(i) === 'resolved').length,
    all: items.length,
  }
  const filtered = items.filter(item => {
    if (filter === 'all') return true
    if (filter === 'open') return severityOf(item) !== 'resolved'
    return severityOf(item) === filter
  })
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)

  return (
    <Panel
      title="Alert queue"
      sub="Assign alerts to a team member or resolve them with a note"
      actions={<LiveBadge updatedAt={updatedAt} />}
    >
      <div className="panel-body" style={{ paddingBottom: 0 }}>
        <ComingSoon feature={featureOf(features, 'sms_termii')} />
        <div className="chips" role="group" aria-label="Filter alerts by severity">
          {[['open', 'Open'], ['critical', 'Critical'], ['warning', 'Warning'], ['info', 'Information'], ['resolved', 'Resolved'], ['all', 'All']].map(([value, labelText]) => (
            <button
              key={value}
              type="button"
              className="chip"
              aria-pressed={filter === value}
              onClick={() => { setFilter(value); setPage(1) }}
            >
              {labelText} <span className="chip-count">{counts[value]}</span>
            </button>
          ))}
        </div>
      </div>
      {list.loading && !list.data ? <Skeleton rows={6} /> : list.error ? (
        <div className="panel-body">
          <p role="alert" className="error">{list.error}</p>
          <button type="button" className="btn" onClick={list.reload}><Icon name="refresh" size={15} /> Try again</button>
        </div>
      ) : (
        <>
          <AlertRows items={paged} onChanged={list.reload} grouped={filter === 'open' || filter === 'all'} />
          <Pagination page={page} total={filtered.length} pageSize={pageSize} onPage={setPage} />
        </>
      )}
    </Panel>
  )
}
