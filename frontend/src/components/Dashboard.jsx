import React, { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { featureOf, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ageOf, labelOf, ngnKobo, time, watts } from '../utils'
import { ComingSoon, CountUp, EmptyState, LiveBadge, Notice, Pagination, Panel, Pill, Skeleton, StatCard, useLiveReload, useNotice } from './common'
import { Icon } from './Icon'
import { LineChart, Sparkline } from './Chart'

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
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
      >
        <span className={'alert-icon ' + sev}><Icon name={resolved ? 'check' : 'alert'} size={18} /></span>
        <div className="alert-main">
          <strong>{alertTitle(item)}</strong>
          <div className="alert-meta">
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

function EnergyFlow({ health }) {
  if (!health) return null
  const pv = health.pv_w ?? 0
  const load = health.load_w ?? 0
  const soc = health.battery_soc ?? 0
  const charging = pv > load
  const node = (x, y, w, title, value, sub, iconPath) => (
    <g>
      <rect x={x} y={y} width={w} height="86" rx="12" className="flow-node" />
      <g transform={'translate(' + (x + 14) + ' ' + (y + 13) + ') scale(0.92)'} stroke="var(--accent)" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round">{iconPath}</g>
      <text x={x + 44} y={y + 27} className="flow-node-title">{title}</text>
      <text x={x + 14} y={y + 56} className="flow-node-value">{value}</text>
      <text x={x + 14} y={y + 74} className="flow-node-sub">{sub}</text>
    </g>
  )
  const panelIcon = <><path d="m5 5 14 3-2 8H5Z" /><path d="M9.6 6.2 8.6 16M14.2 7.1l-1 8.9M4.6 10.6l14.6 1.2" /><path d="M12 16v3M8.5 20.5h7" /></>
  const inverterIcon = <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M7.5 14.5c1.5-3 3-3 4.5 0s3 3 4.5 0" /></>
  const loadIcon = <path d="M13 2.8 5.2 13.2h5L8.8 21.2 18.4 10h-5.2Z" />
  const batteryIcon = <><rect x="3" y="8" width="15" height="9" rx="2" /><path d="M21 11v3M6.5 11v3M10 11v3" /></>
  return (
    <div className="flow-wrap">
      <svg className="flow-svg" viewBox="0 0 720 300" role="img" aria-label={'Energy flow. Solar PV ' + watts(pv) + ', load ' + watts(load) + ', battery ' + soc + ' percent, inverter ' + (health.inverter_status || 'unknown') + '.'}>
        <path d="M190 78 H292" className="flow-link" />
        <path d="M190 78 H292" className="flow-dash" />
        <path d="M442 78 H544" className="flow-link" />
        <path d="M442 78 H544" className="flow-dash green" />
        <path d="M367 121 V196" className="flow-link" />
        <path d={charging ? 'M367 121 V196' : 'M367 196 V121'} className="flow-dash blue" />
        {node(30, 35, 160, 'Solar PV', watts(pv) || '0 W', 'Current generation', panelIcon)}
        {node(292, 35, 150, 'Inverter', health.inverter_status === 'online' ? 'Online' : labelOf(health.inverter_status || 'Unknown'), 'Site inverter', inverterIcon)}
        {node(544, 35, 150, 'Load', watts(load) || '0 W', 'Inverter output', loadIcon)}
        <g>
          <rect x="292" y="196" width="150" height="86" rx="12" className="flow-node" />
          <g transform="translate(306 209) scale(0.92)" stroke="var(--info)" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round">{batteryIcon}</g>
          <text x="336" y="223" className="flow-node-title">Battery</text>
          <text x="306" y="250" className="flow-node-value">{soc}%</text>
          <text x="306" y="276" className="flow-node-sub">{charging ? 'Charging from surplus PV' : 'Supplying the load'}</text>
        </g>
        <rect x="306" y="256" width="122" height="7" rx="3.5" fill="var(--muted-soft)" />
        <rect x="306" y="256" width={Math.max(4, (122 * Math.min(100, soc)) / 100)} height="7" rx="3.5" fill="var(--info)" />
      </svg>
    </div>
  )
}

function FeederHealth({ meters, feeders, loading }) {
  const rows = useMemo(() => {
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
  }, [meters, feeders])

  if (!rows.length && loading) return <div aria-hidden="true"><Skeleton lines={5} /></div>
  if (!rows.length) return <EmptyState icon="feeder" title="No feeders yet" copy="Feeders appear here once they are registered." />
  return (
    <div className="feeder-list">
      {rows.map(({ feeder, feederMeter, agg, loss }) => {
        const tone = loss == null ? 'muted' : loss < 8 ? 'ok' : loss <= 15 ? 'warn' : 'bad'
        const statusText = feederMeter?.wh == null ? 'No readings yet' : feederMeter?.online ? 'Reporting' : 'Feeder meter quiet'
        return (
          <div className="feeder-row" key={feeder.id}>
            <div>
              <span className="feeder-name">{feeder.name}</span>
              <span className="feeder-sub">{agg.online} of {agg.total} meters online</span>
            </div>
            <div>
              <span className="feeder-sub">Feeder meter</span>
              <span className="mono small">{feeder.feeder_meter_id || 'Not set'}</span>
            </div>
            <div className="loss-bar">
              {loss == null ? (
                <span className="loss-label">Loss not measurable yet</span>
              ) : (
                <>
                  <div className="loss-track"><div className={'loss-fill loss-' + tone} style={{ width: Math.max(2, Math.min(100, loss)) + '%' }} /></div>
                  <span className="loss-label">{loss.toFixed(1)}% loss | {tone === 'ok' ? 'healthy' : tone === 'warn' ? 'watch' : 'investigate'}</span>
                </>
              )}
            </div>
            <Pill tone={feederMeter?.wh == null ? 'muted' : feederMeter?.online ? 'ok' : 'warn'}>{statusText}</Pill>
          </div>
        )
      })}
    </div>
  )
}

function LoadChart({ meters }) {
  const [range, setRange] = useState('all')
  const feederMeters = meters.filter(m => m.kind === 'feeder' && m.wh != null).slice(0, 3)
  const histories = [
    useFetch(feederMeters[0] ? '/v1/meters/' + feederMeters[0].id + '/history' + qs({ page: 1, page_size: 100 }) : null),
    useFetch(feederMeters[1] ? '/v1/meters/' + feederMeters[1].id + '/history' + qs({ page: 1, page_size: 100 }) : null),
    useFetch(feederMeters[2] ? '/v1/meters/' + feederMeters[2].id + '/history' + qs({ page: 1, page_size: 100 }) : null),
  ]
  const colors = ['#16A34A', '#D97706', '#2563EB']
  const series = feederMeters.map((meter, i) => {
    let points = itemsOf(histories[i].data)
      .filter(p => p.power_w != null)
      .map(p => ({ t: Date.parse(p.recorded_at), v: Number(p.power_w) / 1000 }))
      .sort((a, b) => a.t - b.t)
    if (range !== 'all' && points.length) {
      const spanMs = range === '1h' ? 3600e3 : 6 * 3600e3
      const cutoff = points.at(-1).t - spanMs
      const filtered = points.filter(p => p.t >= cutoff)
      if (filtered.length >= 2) points = filtered
    }
    return { label: meter.label || meter.id, color: colors[i], dash: i === 2 ? '6 4' : undefined, points }
  })
  const historiesLoading = histories.some(h => h.loading && !h.data)
  const totalKw = series.reduce((sum, s) => sum + (s.points.at(-1)?.v || 0), 0)
  const sparkValues = series[0]?.points.map(p => p.v) || []
  return (
    <>
      <div className="chart-legend" style={{ padding: '12px 20px 0' }}>
        <span className="legend-item">Total feeder throughput {historiesLoading && totalKw === 0 ? <span className="skeleton" style={{ width: 64, height: 16, display: 'inline-block', verticalAlign: 'middle' }} /> : <strong className="mono">{totalKw.toFixed(1)} kW</strong>}</span>
        <Sparkline values={sparkValues} color="#16A34A" label="Load trend" />
        <span style={{ marginLeft: 'auto' }} className="segmented" role="group" aria-label="Chart range">
          {[['all', 'All readings'], ['1h', 'Last hour'], ['6h', 'Last 6 hours']].map(([value, labelText]) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{labelText}</button>
          ))}
        </span>
      </div>
      {historiesLoading && !series.some(s => s.points.length >= 2) ? <Skeleton rows={4} /> : <LineChart series={series} unit="kW" ariaLabel="Feeder throughput chart" />}
      <p className="small" style={{ padding: '0 20px 14px' }}>
        Load history comes from feeder meter readings. PV history is not exposed by the API yet, live PV is in the energy flow panel.
      </p>
    </>
  )
}

export function Dashboard({ goTo }) {
  const features = useFeatures()
  const dash = useFetch('/v1/dashboard')
  // Secondary panels load after the headline data, in sequence, so the
  // page never fires a burst of parallel requests at the API pool.
  const stage2 = Boolean(dash.data)
  const alerts = useFetch(stage2 ? '/v1/alerts' + qs({ page: 1, page_size: 100 }) : null)
  const metersA = useFetch(stage2 ? '/v1/meters' + qs({ page: 1, page_size: 100 }) : null)
  const stage3 = Boolean(metersA.data)
  const metersB = useFetch(stage3 ? '/v1/meters' + qs({ page: 2, page_size: 100 }) : null)
  const stage4 = Boolean(metersB.data) || Boolean(metersB.error)
  const feeders = useFetch(stage4 ? '/v1/feeders' + qs({ page: 1, page_size: 100 }) : null)
  const summary = useFetch(stage4 ? '/v1/reports/summary' : null)
  const pollTick = React.useRef(0)
  const updatedAt = useLiveReload(() => {
    pollTick.current += 1
    dash.reload()
    alerts.reload()
    if (pollTick.current % 2 === 0) { metersA.reload(); metersB.reload() }
  })

  if (!dash.data && dash.loading) {
    return (
      <>
        <div className="stats">{[1, 2, 3, 4].map(i => <section key={i} className="stat-card"><Skeleton rows={2} /></section>)}</div>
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
  const alertItems = itemsOf(alerts.data)
  const openAlerts = alertItems.filter(item => severityOf(item) !== 'resolved')
  const sevCounts = {
    critical: openAlerts.filter(i => severityOf(i) === 'critical').length,
    warning: openAlerts.filter(i => severityOf(i) === 'warning').length,
    info: openAlerts.filter(i => severityOf(i) === 'info').length,
  }
  const sevMax = Math.max(1, sevCounts.critical, sevCounts.warning, sevCounts.info)
  const onlinePct = data.meters_total ? Math.round(((data.meters_online || 0) / data.meters_total) * 100) : 0
  const salesCount = (summary.data?.sales || []).reduce((sum, row) => sum + (row.count || 0), 0)
  const recentAlerts = (data.recent_alerts || []).slice(0, 6)

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <LiveBadge updatedAt={updatedAt} />
      </div>
      <div className="stats">
        <StatCard
          label="Meters online"
          icon="meter"
          value={<><CountUp value={data.meters_online ?? 0} format={v => Math.round(v).toLocaleString('en-NG')} /> <span className="muted" style={{ fontSize: 17 }}>/ {(data.meters_total ?? 0).toLocaleString('en-NG')}</span></>}
          detail={onlinePct + '% of meters reporting right now'}
        >
          <div className="stat-meter" role="img" aria-label={onlinePct + ' percent of meters online'}><span style={{ width: onlinePct + '%' }} /></div>
        </StatCard>
        <StatCard
          label="Customers"
          icon="users"
          value={<CountUp value={data.customers_total ?? 0} format={v => Math.round(v).toLocaleString('en-NG')} />}
          detail="Registered prepaid customers"
        />
        <StatCard
          label="Sales today"
          icon="cash"
          tone="accent"
          value={<CountUp value={(data.sales_today_kobo ?? 0) / 100} format={v => '₦' + v.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />}
          detail={salesCount ? salesCount + ' top-up' + (salesCount === 1 ? '' : 's') + ' credited today' : 'Top-ups credited today'}
        />
        <StatCard
          label="Open alerts"
          icon="alert"
          tone="warn"
          value={<CountUp value={data.alerts_open ?? 0} format={v => Math.round(v).toLocaleString('en-NG')} />}
          detail={data.alerts_open ? 'Needs operator attention' : 'Queue is clear'}
        >
          {!alerts.data ? (
            <div className="severity-bars" aria-label="Counting open alerts by severity">
              {[1, 2, 3].map(i => <div key={i} className="skeleton-row" style={{ height: 8 }} />)}
            </div>
          ) : (
          <div className="severity-bars" aria-label="Open alerts by severity">
            {[['critical', 'Critical'], ['warning', 'Warning'], ['info', 'Info']].map(([key, labelText]) => (
              <div className="sev-row" key={key}>
                <span>{labelText}</span>
                <span className="sev-track"><span className={'sev-fill sev-' + key} style={{ width: (sevCounts[key] / sevMax) * 100 + '%', display: 'block', height: '100%' }} /></span>
                <span className="mono">{sevCounts[key]}</span>
              </div>
            ))}
          </div>
          )}
        </StatCard>
      </div>

      <div className="dash-grid">
        <div className="span-7">
          <Panel title="Energy flow" sub="Solar, battery and load at the site, live">
            {health ? (
              <>
                <EnergyFlow health={health} />
                <div className="panel-body" style={{ paddingTop: 4 }}>
                  <div className="telemetry-grid">
                    <div className="telemetry-tile">
                      <span className="t-label"><Icon name="solarPanel" size={13} /> PV output</span>
                      <div className="t-value">{watts(health.pv_w) || '0 W'}</div>
                      <div className="t-sub">Solar generation now</div>
                    </div>
                    <div className="telemetry-tile">
                      <span className="t-label"><Icon name="battery" size={13} /> Battery</span>
                      <div className="t-value">{health.battery_soc ?? 0}%</div>
                      <div className="battery-bar"><span style={{ width: Math.min(100, health.battery_soc ?? 0) + '%' }} /></div>
                    </div>
                    <div className="telemetry-tile">
                      <span className="t-label"><Icon name="bolt" size={13} /> Surplus</span>
                      <div className="t-value">{watts(Math.abs((health.pv_w ?? 0) - (health.load_w ?? 0))) || '0 W'}</div>
                      <div className="t-sub">{(health.pv_w ?? 0) >= (health.load_w ?? 0) ? 'PV covers load, charging battery' : 'Battery covers the shortfall'}</div>
                    </div>
                  </div>
                </div>
                <div className="flow-stamp">
                  <Icon name="clock" size={14} />
                  Site reading {health.recorded_at ? time.format(new Date(health.recorded_at)) + ' WAT' : 'time unknown'}
                </div>
              </>
            ) : (
              <div className="panel-body">
                <ComingSoon feature={featureOf(features, 'hardware_gateway')} />
                <EmptyState icon="solarPanel" title="No site telemetry yet" copy="PV, battery and load appear here once a site gateway is connected." />
              </div>
            )}
          </Panel>
        </div>
        <div className="span-5">
          <Panel title="Feeder throughput" sub="Power measured at the feeder meters">
            <LoadChart meters={meters} />
          </Panel>
        </div>
        <div className="span-5">
          <Panel title="Feeder health" sub="Meters online and feeder loss per feeder">
            <FeederHealth meters={meters} feeders={itemsOf(feeders.data)} loading={feeders.loading || metersA.loading || !stage4} />
          </Panel>
        </div>
        <div className="span-7">
          <Panel title="Recent alerts" sub="Latest items needing attention, grouped by severity">
            <AlertRows items={recentAlerts} onChanged={() => { dash.reload(); alerts.reload() }} grouped />
            <div className="view-all">
              <button type="button" className="btn btn-small" onClick={() => goTo?.('Alerts')}>
                View all alerts <Icon name="arrowUpRight" size={14} />
              </button>
            </div>
          </Panel>
        </div>
      </div>
    </>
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
