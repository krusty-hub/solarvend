import React, { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { itemsOf, patch, post, qs, useFetch } from '../api'
import { ageOf, amps, formBody, kindLabel, kwh, ngn, seen, subunitsToNaira, supplyState, volt, watts } from '../utils'
import { ConfirmDialog, CredentialModal, Drawer, EmptyState, IdSelect, LiveBadge, Notice, Pagination, Panel, Pill, RangeBar, SearchInput, SelectField, Skeleton, useLiveReload, useNotice } from './common'
import { Icon } from './Icon'
import { BalanceGauge, ReadingsChart } from './Chart'
import { Signal } from './Wordmark'

function Dash() {
  return <span className="dash-cell" title="No reading yet">-</span>
}

function SupplyPill({ meter }) {
  const supply = supplyState(meter)
  return (
    <Pill tone={supply.tone} icon={supply.tone === 'warn' ? 'clock' : supply.tone === 'ok' ? 'bolt' : undefined} title={supply.detail}>
      {supply.label}
    </Pill>
  )
}

function MeterDrawer({ meter, onClose, onChanged }) {
  const customersFetch = useFetch('/v1/customers' + qs({ page: 1, page_size: 100 }))
  const tariffsFetch = useFetch('/v1/tariffs' + qs({ page: 1, page_size: 5 }))
  const customers = itemsOf(customersFetch.data)
  const tariffList = Array.isArray(tariffsFetch.data) ? tariffsFetch.data : itemsOf(tariffsFetch.data)
  const lowBalanceNaira = tariffList[0]?.low_balance_kobo ? tariffList[0].low_balance_kobo / 100 : null
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')
  const [credential, setCredential] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [range, setRange] = useState({ from: '', to: '' })
  const [historyPage, setHistoryPage] = useState(1)
  const historySize = 12
  const history = useFetch('/v1/meters/' + encodeURIComponent(meter.id) + '/history' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
    page: historyPage, page_size: 100,
  }))
  const points = useMemo(
    () => [...itemsOf(history.data)].sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at)),
    [history.data],
  )
  const base = '/v1/meters/' + encodeURIComponent(meter.id)
  const supply = supplyState(meter)
  const latest = points.at(-1)
  const powerW = latest?.power_w ?? (meter.voltage_mv != null && meter.current_ma != null ? Math.round((meter.voltage_mv / 1000) * (meter.current_ma / 1000)) : null)
  const isFeeder = meter.kind === 'feeder'

  async function run(label, action, success) {
    setBusy(label)
    notice.clear()
    try {
      const result = await action()
      if (success) notice.ok(success)
      onChanged?.()
      history.reload()
      return result
    } catch (err) {
      notice.fail(err)
      return null
    } finally {
      setBusy('')
    }
  }

  const overrideForm = (
    <form onSubmit={event => {
      event.preventDefault()
      const values = Object.fromEntries(new FormData(event.currentTarget))
      setConfirm({
        title: values.desired_on === 'true' ? 'Force supply on?' : 'Force supply off?',
        copy: 'Meter ' + meter.id + ' will apply this when it next connects. Reason recorded: ' + values.reason,
        confirmLabel: 'Apply override',
        danger: values.desired_on !== 'true',
        run: () => run('override', () => post(base + '/override', { desired_on: values.desired_on === 'true', reason: values.reason }), 'Override saved. The meter will apply it when it next connects.'),
      })
    }}>
      <SelectField label="Desired supply" name="desired_on" defaultValue={String(Boolean(meter.desired_on))}>
        <option value="true">Supply on</option>
        <option value="false">Supply off</option>
      </SelectField>
      <label className="field">
        <span className="field-label">Reason</span>
        <input name="reason" required placeholder="Why is this override needed?" />
      </label>
      <button type="submit" className="btn btn-primary" disabled={busy === 'override'}>{busy === 'override' ? 'Saving...' : 'Apply override'}</button>
    </form>
  )

  return (
    <>
      <CredentialModal credential={credential} onClose={() => setCredential(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        copy={confirm?.copy}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        busy={Boolean(busy)}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => { await confirm.run(); setConfirm(null) }}
      />
      <div className="meter-head">
        <motion.span className="meter-serial" layoutId={'meter-identity-' + meter.id} transition={{ type: 'spring', stiffness: 300, damping: 30 }}>{meter.id}</motion.span>
        <Pill tone="brand">{kindLabel(meter.kind)}</Pill>
        <Signal online={meter.online} />
        <SupplyPill meter={meter} />
      </div>
      {meter.label && <p>{meter.label}{meter.customer_name ? ' | ' + meter.customer_name : ''}{meter.serial ? ' | Serial ' + meter.serial : ''}</p>}
      <Notice status={status} />

      {!isFeeder && (
        <Panel title="Balance" sub="Prepaid credit on this meter">
          <div className="panel-body" style={{ textAlign: 'center' }}>
            <BalanceGauge
              value={subunitsToNaira(meter.balance)}
              threshold={lowBalanceNaira}
              label={'Balance ' + ngn(meter.balance) + (lowBalanceNaira ? ', low credit mark at ₦' + lowBalanceNaira.toLocaleString('en-NG') : '')}
            />
            <div className="mono" style={{ fontSize: 26, fontWeight: 600, marginTop: -18 }}>{ngn(meter.balance)}</div>
            <div style={{ maxWidth: 320, margin: '14px auto 4px', textAlign: 'left' }}>
              <RangeBar
                percent={lowBalanceNaira ? (subunitsToNaira(meter.balance) / (lowBalanceNaira * 3)) * 100 : 60}
                label={lowBalanceNaira ? 'Low credit mark ₦' + lowBalanceNaira.toLocaleString('en-NG') : 'Prepaid credit'}
                pill={lowBalanceNaira && subunitsToNaira(meter.balance) < lowBalanceNaira
                  ? <Pill tone="bad">Low credit</Pill>
                  : <Pill tone="ok">Credit OK</Pill>}
              />
            </div>
            <p className="small">
              {lowBalanceNaira && subunitsToNaira(meter.balance) < lowBalanceNaira
                ? 'Below the low credit mark of ₦' + lowBalanceNaira.toLocaleString('en-NG') + '.'
                : 'Supply state: ' + supply.label.toLowerCase() + '. ' + supply.detail + '.'}
            </p>
          </div>
        </Panel>
      )}

      <Panel title="Live telemetry" sub="Latest reading from the meter">
        <div className="panel-body">
          <div className="telemetry-grid">
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="bolt" size={13} /> Voltage</span>
              <div className="t-value">{volt(meter.voltage_mv) || '-'}</div>
              <div className="t-sub">{meter.voltage_mv == null ? 'No reading yet' : 'Nominal 230 V'}</div>
            </div>
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="meter" size={13} /> Current</span>
              <div className="t-value">{amps(meter.current_ma) || '-'}</div>
              <div className="t-sub">{meter.current_ma == null ? 'No reading yet' : 'Load current'}</div>
            </div>
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="solarPanel" size={13} /> Power</span>
              <div className="t-value">{watts(powerW) || '-'}</div>
              <div className="t-sub">{powerW == null ? 'No reading yet' : 'Instant power'}</div>
            </div>
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="reports" size={13} /> Energy</span>
              <div className="t-value">{kwh(meter.wh) || '-'}</div>
              <div className="t-sub">{meter.wh == null ? 'No reading yet' : 'Cumulative metered energy'}</div>
            </div>
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="clock" size={13} /> Last seen</span>
              <div className="t-value" style={{ fontSize: 14 }}>{meter.last_seen ? ageOf(meter.last_seen) : 'Never'}</div>
              <div className="t-sub">{seen(meter.last_seen)}</div>
            </div>
            <div className="telemetry-tile">
              <span className="t-label"><Icon name="shield" size={13} /> Relay</span>
              <div className="t-value" style={{ fontSize: 14 }}>{meter.relay_confirmed ? 'Confirmed' : 'Unconfirmed'}</div>
              <div className="t-sub">{supply.detail}</div>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Readings history" sub="Voltage and current over time, WAT">
        <form className="panel-body inline-form" onSubmit={event => {
          event.preventDefault()
          const values = Object.fromEntries(new FormData(event.currentTarget))
          setRange({ from: values.from, to: values.to })
          setHistoryPage(1)
        }}>
          <label className="field"><span className="field-label">From</span><input name="from" type="datetime-local" defaultValue={range.from} /></label>
          <label className="field"><span className="field-label">To</span><input name="to" type="datetime-local" defaultValue={range.to} /></label>
          <button type="submit" className="btn">Apply range</button>
        </form>
        {history.loading && !history.data ? <Skeleton rows={4} /> : history.error ? (
          <div className="panel-body">
            <p role="alert" className="error">{history.error}</p>
            <button type="button" className="btn" onClick={history.reload}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : !points.length ? (
          <EmptyState icon="meter" title="No readings in this period" copy="Readings appear here once the meter reports. Try a wider range." />
        ) : (
          <>
            <div className="panel-body"><ReadingsChart points={points} /></div>
            <div className="table-scroll">
              <table className="meters-table" aria-label="Meters">
                <thead><tr><th>Recorded</th><th className="num">Voltage</th><th className="num">Current</th><th className="num col-energy">Energy</th></tr></thead>
                <tbody>
                  {[...points].reverse().slice((historyPage - 1) * historySize, historyPage * historySize).map((point, i) => (
                    <tr key={point.recorded_at + i}>
                      <td className="numeric">{seen(point.recorded_at)}</td>
                      <td className="numeric">{volt(point.voltage_mv) || '-'}</td>
                      <td className="numeric">{amps(point.current_ma) || '-'}</td>
                      <td className="numeric">{kwh(point.wh) || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={historyPage} total={points.length} pageSize={historySize} onPage={setHistoryPage} />
          </>
        )}
      </Panel>

      <Panel title="Supply override" sub="Force supply on or off. A reason is recorded.">
        <div className="panel-body">{overrideForm}</div>
      </Panel>

      {!isFeeder && (
        <Panel title="Assign customer" sub="Move this meter to a customer account">
          <form className="panel-body" onSubmit={event => {
            event.preventDefault()
            const body = formBody(event.currentTarget)
            run('assign', () => post(base + '/assign', body), 'Meter assigned.')
          }}>
            <IdSelect name="customer_id" label="Customer" items={customers} loading={customersFetch.loading} required allowBlank={false} />
            <label className="field">
              <span className="field-label">Reason</span>
              <input name="reason" required placeholder="Why is the meter moving?" />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy === 'assign'}>{busy === 'assign' ? 'Saving...' : 'Assign meter'}</button>
          </form>
        </Panel>
      )}

      <Panel title="Edit meter" sub="Update the label or status">
        <form className="panel-body" onSubmit={event => {
          event.preventDefault()
          run('edit', () => patch(base, formBody(event.currentTarget)), 'Meter updated.')
        }}>
          <label className="field">
            <span className="field-label">Label</span>
            <input name="label" defaultValue={meter.label || ''} placeholder="For example House 12" />
          </label>
          <SelectField label="Status" name="status" defaultValue={meter.status || 'active'}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="maintenance">Maintenance</option>
            {meter.status && !['active', 'inactive', 'maintenance'].includes(meter.status) && <option value={meter.status}>{meter.status}</option>}
          </SelectField>
          <button type="submit" className="btn btn-primary" disabled={busy === 'edit'}>{busy === 'edit' ? 'Saving...' : 'Save changes'}</button>
        </form>
      </Panel>

      <Panel title="Device credentials" sub="Provisioning keys are shown once only">
        <div className="panel-body stack">
          <p>Provision a new meter, rotate keys if they may have leaked, or revoke access for a retired device.</p>
          <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn" disabled={Boolean(busy)} onClick={async () => {
              const result = await run('provision', () => post(base + '/provision', {}))
              if (result) setCredential(result)
            }}>
              <Icon name="key" size={15} /> {busy === 'provision' ? 'Provisioning...' : 'Provision'}
            </button>
            <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setConfirm({
              title: 'Rotate credentials?',
              copy: 'The meter will stop connecting until it uses the new keys. The new set is shown once.',
              confirmLabel: 'Rotate credentials',
              run: async () => {
                const result = await run('rotate', () => post(base + '/credentials/rotate', {}))
                if (result) setCredential(result)
              },
            })}>
              <Icon name="refresh" size={15} /> {busy === 'rotate' ? 'Rotating...' : 'Rotate credentials'}
            </button>
            <button type="button" className="btn btn-danger" disabled={Boolean(busy)} onClick={() => setConfirm({
              title: 'Revoke credentials?',
              copy: 'This meter will no longer be able to connect until it is provisioned again.',
              confirmLabel: 'Revoke credentials',
              danger: true,
              run: () => run('revoke', () => post(base + '/credentials/revoke', {}), 'Credentials revoked.'),
            })}>
              {busy === 'revoke' ? 'Revoking...' : 'Revoke'}
            </button>
          </div>
        </div>
      </Panel>
    </>
  )
}

const SORT_KEYS = {
  balance: m => m.balance,
  voltage_mv: m => m.voltage_mv,
  current_ma: m => m.current_ma,
  last_seen: m => (m.last_seen ? Date.parse(m.last_seen) : null),
}

export function MetersPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [siteId, setSiteId] = useState('')
  const [sort, setSort] = useState({ key: 'last_seen', dir: -1 })
  const [selectedId, setSelectedId] = useState(null)
  const pageSize = 20

  const pageA = useFetch('/v1/meters' + qs({ page: 1, page_size: 100 }))
  const pageB = useFetch(pageA.data ? '/v1/meters' + qs({ page: 2, page_size: 100 }) : null)
  const sitesFetch = useFetch(pageA.data ? '/v1/sites' + qs({ page: 1, page_size: 100 }) : null)
  const updatedAt = useLiveReload(() => { pageA.reload(); pageB.reload() })

  const all = useMemo(() => [...itemsOf(pageA.data), ...itemsOf(pageB.data)], [pageA.data, pageB.data])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = all.filter(m => {
      if (kind !== 'all' && m.kind !== kind) return false
      if (statusFilter === 'online' && !m.online) return false
      if (statusFilter === 'offline' && m.online) return false
      if (siteId && String(m.site_id) !== String(siteId)) return false
      if (q) {
        const hay = [m.id, m.label, m.customer_name, m.serial, m.customer_id].filter(v => v != null).join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    const getter = SORT_KEYS[sort.key]
    return [...list].sort((a, b) => {
      const av = getter(a)
      const bv = getter(b)
      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1
      return (av - bv) * sort.dir
    })
  }, [all, query, kind, statusFilter, siteId, sort])

  const maxBalance = Math.max(1, ...all.filter(m => m.kind !== 'feeder').map(m => subunitsToNaira(m.balance)))
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize)
  const current = selectedId ? all.find(m => String(m.id) === String(selectedId)) : null
  const loading = pageA.loading && !pageA.data
  const loadError = pageA.error || pageB.error
  const sites = itemsOf(sitesFetch.data)
  const counts = {
    all: all.length,
    customer: all.filter(m => m.kind === 'customer').length,
    feeder: all.filter(m => m.kind === 'feeder').length,
    online: all.filter(m => m.online).length,
    offline: all.filter(m => !m.online).length,
  }

  function toggleSort(key) {
    setSort(prev => (prev.key === key ? { key, dir: -prev.dir } : { key, dir: -1 }))
  }
  const sortHead = (key, labelText) => (
    <button type="button" className="sort-btn" onClick={() => toggleSort(key)} aria-label={'Sort by ' + labelText}>
      {labelText}
      {sort.key === key && <Icon name={sort.dir === 1 ? 'sortAsc' : 'sortDesc'} size={13} />}
    </button>
  )
  const resetPage = fn => value => { fn(value); setPage(1) }

  return (
    <>
      <Panel
        title="Meters"
        sub="Search and filter the registry, then open a meter for detail and controls"
        actions={<LiveBadge updatedAt={updatedAt} />}
      >
        <div className="toolbar">
          <SearchInput label="Search meters" placeholder="Search label, serial, customer..." value={query} onChange={e => resetPage(setQuery)(e.target.value)} />
          <span className="toolbar-label">Kind</span>
          <div className="chips" role="group" aria-label="Filter by meter kind">
            {[['all', 'All'], ['customer', 'Customer'], ['feeder', 'Feeder']].map(([value, labelText]) => (
              <button key={value} type="button" className="chip" aria-pressed={kind === value} onClick={() => resetPage(setKind)(value)}>
                {labelText} {!loading && <span className="chip-count">{counts[value]}</span>}
              </button>
            ))}
          </div>
          <span className="toolbar-label">Status</span>
          <div className="chips" role="group" aria-label="Filter by connection status">
            {[['all', 'All'], ['online', 'Online'], ['offline', 'Offline']].map(([value, labelText]) => (
              <button key={value} type="button" className="chip" aria-pressed={statusFilter === value} onClick={() => resetPage(setStatusFilter)(value)}>
                {labelText} {!loading && <span className="chip-count">{counts[value]}</span>}
              </button>
            ))}
          </div>
          {sitesFetch.error ? (
            <input aria-label="Site ID" placeholder="Site ID" value={siteId} onChange={e => resetPage(setSiteId)(e.target.value)} style={{ maxWidth: 140 }} />
          ) : (
            <span className="select-wrap">
              <select aria-label="Filter by site" value={siteId} onChange={e => resetPage(setSiteId)(e.target.value)}>
                <option value="">All sites</option>
                {sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
              </select>
              <Icon name="chevronDown" size={15} className="select-chevron" />
            </span>
          )}
        </div>
        {loading ? <Skeleton rows={8} /> : loadError ? (
          <div className="panel-body">
            <p role="alert" className="error">{loadError}</p>
            <button type="button" className="btn" onClick={() => { pageA.reload(); pageB.reload() }}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : !filtered.length ? (
          <EmptyState icon="meter" title="No meters match" copy="No meters match the current search and filters. Clear a filter, or register meters in the Registry." />
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Meter</th><th>Customer</th><th>Kind</th><th>Status</th>
                    <th className="num">{sortHead('balance', 'Balance')}</th>
                    <th>Supply</th>
                    <th className="num">{sortHead('voltage_mv', 'Voltage')}</th>
                    <th className="num">{sortHead('current_ma', 'Current')}</th>
                    <th className="num col-energy">Energy</th>
                    <th className="num">{sortHead('last_seen', 'Last seen')}</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((item, index) => (
                    <motion.tr
                      key={item.id}
                      className={'clickable' + (current && String(current.id) === String(item.id) ? ' selected' : '')}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02 }}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <td>
                        <span className="meter-cell">
                          <span className={'meter-glyph' + (item.kind === 'feeder' ? ' feeder' : '')} aria-hidden="true">
                            <Icon name={item.kind === 'feeder' ? 'feeder' : 'meter'} size={17} />
                          </span>
                          <span>
                            <motion.button
                              type="button"
                              className="meter-link"
                              layoutId={'meter-identity-' + item.id}
                              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                              onClick={e => { e.stopPropagation(); setSelectedId(item.id) }}
                            >
                              {item.id}
                            </motion.button>
                            {item.label && <span className="cell-sub">{item.label}</span>}
                          </span>
                        </span>
                      </td>
                      <td>{item.kind === 'feeder' ? <span className="muted">Feeder meter</span> : item.customer_name || (item.customer_id != null ? 'Customer #' + item.customer_id : <span className="muted">Unassigned</span>)}</td>
                      <td><Pill tone={item.kind === 'feeder' ? 'accent' : 'brand'}>{kindLabel(item.kind)}</Pill></td>
                      <td>
                        <Signal online={item.online} />
                        {item.status && item.status !== 'active' && <span className="cell-sub">{item.status}</span>}
                      </td>
                      <td className="numeric">
                        {item.kind === 'feeder' ? <span className="dash-cell" title="Feeder meters do not hold customer credit">n/a (feeder)</span> : (
                          <>
                            {ngn(item.balance)}
                            <span className={'balance-bar' + (subunitsToNaira(item.balance) < 200 ? ' low' : '')} role="img" aria-label={'Balance ' + ngn(item.balance)}>
                              <span style={{ width: Math.max(3, Math.min(100, (subunitsToNaira(item.balance) / maxBalance) * 100)) + '%' }} />
                            </span>
                          </>
                        )}
                      </td>
                      <td><SupplyPill meter={item} /></td>
                      <td className="numeric">{volt(item.voltage_mv) || <Dash />}</td>
                      <td className="numeric">{amps(item.current_ma) || <Dash />}</td>
                      <td className="numeric">{kwh(item.wh) || <Dash />}</td>
                      <td className="numeric">
                        {item.last_seen ? <>{ageOf(item.last_seen)}<span className="cell-sub">{seen(item.last_seen)}</span></> : <span className="muted">Never</span>}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={filtered.length} pageSize={pageSize} onPage={setPage} />
          </>
        )}
      </Panel>

      <Drawer
        open={Boolean(current)}
        title={current ? 'Meter ' + current.id : 'Meter'}
        sub={current ? (current.label || kindLabel(current.kind)) + ' | detail, readings and controls' : ''}
        onClose={() => setSelectedId(null)}
        wide
      >
        {current && (
          <MeterDrawer
            key={current.id}
            meter={current}
            onClose={() => setSelectedId(null)}
            onChanged={() => { pageA.reload(); pageB.reload() }}
          />
        )}
      </Drawer>
    </>
  )
}
