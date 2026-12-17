import React, { useMemo, useRef, useState } from 'react'
import { featureOf, isComingSoon, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ageOf, bpsToPercent, initialsOf, kwh, labelOf, memberSince, newReference, ngn, ngnKobo, seen, subunitsToNaira, supplyState, timeShort, toKobo, volt } from '../utils'
import { ComingSoon, CountUp, EmptyState, Field, LiveBadge, Notice, Pagination, Panel, Pill, SearchInput, Skeleton, StatCard, useLiveReload, useNotice } from './common'
import { Icon } from './Icon'
import { BalanceGauge, BarChart, LineChart, UsageHeatmap } from './Chart'
import { Signal } from './Wordmark'
import { Lottie } from './Lottie'
import { successCheck } from './lottieData'
import { AnimatePresence, motion } from 'motion/react'

function checkoutUrl(result) {
  if (!result?.checkout) return null
  if (typeof result.checkout === 'string') return result.checkout
  return result.checkout.url || result.checkout.authorization_url || result.checkout.link || null
}

function SupplyPill({ meter }) {
  const supply = supplyState(meter)
  return (
    <Pill tone={supply.tone} icon={supply.tone === 'warn' ? 'clock' : supply.tone === 'ok' ? 'bolt' : undefined} title={supply.detail}>
      {supply.label}
    </Pill>
  )
}

const TX_META = {
  usage: { label: 'Energy used', icon: 'bolt', out: true },
  topup: { label: 'Top-up', icon: 'cash', out: false },
  payment: { label: 'Top-up', icon: 'cash', out: false },
  purchase: { label: 'Top-up', icon: 'cash', out: false },
  daily_charge: { label: 'Daily charge', icon: 'clock', out: true },
  adjustment: { label: 'Balance adjustment', icon: 'scale', out: false },
  commission: { label: 'Commission', icon: 'cash', out: false },
  refund: { label: 'Refund', icon: 'refresh', out: false },
  grace: { label: 'Grace credit', icon: 'shield', out: false },
}

function TxRow({ item, fresh = false }) {
  const meta = TX_META[item.kind] || { label: labelOf(item.kind || 'Transaction'), icon: 'receipt', out: item.amount < 0 }
  const credit = item.amount >= 0
  return (
    <motion.div
      className="tx-row"
      layout
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
    >
      <span className={'tx-icon' + (credit ? '' : ' out')}><Icon name={meta.icon} size={18} /></span>
      <div className="tx-main">
        <strong>{meta.label} {fresh && <span className="pill pill-fresh">just now</span>}</strong>
        <span>{seen(item.recorded_at)}{item.meter_id ? ' | Meter ' + item.meter_id : ''}</span>
      </div>
      <div className={'tx-amount ' + (credit ? 'credit' : 'debit')}>
        {credit ? '+' : '-'}{ngn(Math.abs(item.amount))}
        <small>Balance {ngn(item.balance)}</small>
      </div>
    </motion.div>
  )
}

const isFreshTx = item => {
  const t = Date.parse(item.recorded_at || '')
  return Number.isFinite(t) && Date.now() - t < 150000
}

function UsagePanel({ meter, statementItems, statementLoading }) {
  const [view, setView] = useState('energy')
  const history = useFetch(meter ? '/v1/meters/' + encodeURIComponent(meter.id) + '/history' + qs({ page: 1, page_size: 100 }) : null)
  const points = useMemo(
    () => [...itemsOf(history.data)].filter(p => p.wh != null).sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at)),
    [history.data],
  )
  const usageItems = statementItems.filter(item => item.kind === 'usage')
  const usageCost = usageItems.reduce((sum, item) => sum + Math.abs(item.amount || 0), 0)
  const totalWh = points.length >= 2 ? points.at(-1).wh - points[0].wh : 0

  const bars = useMemo(() => {
    if (points.length < 2) return []
    const deltas = []
    for (let i = 1; i < points.length; i++) {
      deltas.push({ t: Date.parse(points[i].recorded_at), wh: Math.max(0, points[i].wh - points[i - 1].wh) })
    }
    const bucketCount = Math.min(12, deltas.length)
    const per = Math.ceil(deltas.length / bucketCount)
    const out = []
    for (let i = 0; i < deltas.length; i += per) {
      const slice = deltas.slice(i, i + per)
      out.push({
        label: timeShort.format(new Date(slice[0].t)),
        v: slice.reduce((sum, d) => sum + d.wh, 0) / 1000,
      })
    }
    return out
  }, [points])

  const balanceSeries = useMemo(() => [{
    label: 'Balance',
    color: 'var(--green)',
    points: [...statementItems]
      .filter(item => item.balance != null && item.recorded_at)
      .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
      .map(item => ({ t: Date.parse(item.recorded_at), v: subunitsToNaira(item.balance) })),
  }], [statementItems])

  const breakdown = useMemo(() => {
    const groups = {}
    statementItems.forEach(item => {
      const key = item.kind || 'other'
      if (!groups[key]) groups[key] = { count: 0, total: 0 }
      groups[key].count += 1
      groups[key].total += item.amount || 0
    })
    return Object.entries(groups)
  }, [statementItems])

  return (
    <Panel
      title="Your usage"
      sub={meter ? 'Energy and cost for meter ' + meter.id : 'Energy and cost'}
      actions={(
        <span className="segmented" role="group" aria-label="Usage view">
          <button type="button" aria-pressed={view === 'energy'} onClick={() => setView('energy')}>Energy</button>
          <button type="button" aria-pressed={view === 'balance'} onClick={() => setView('balance')}>Balance</button>
        </span>
      )}
    >
      <div className="panel-body" style={{ paddingBottom: 0 }}>
        {(history.loading && !history.data) || (statementLoading && !statementItems.length) ? <Skeleton rows={2} /> : (
        <div className="stats" style={{ marginBottom: 4 }}>
          <StatCard label="Energy used" icon="bolt" value={kwh(totalWh) || '0 kWh'} detail="Across the readings shown below" />
          <StatCard label="Cost of energy used" icon="cash" tone="accent" value={ngn(usageCost)} detail={usageItems.length + ' usage debits on your statement'} />
        </div>
        )}
      </div>
      {history.loading && !history.data ? <Skeleton rows={4} /> : view === 'energy' ? (
        bars.length ? <BarChart bars={bars} formatValue={v => v.toFixed(2) + ' kWh'} ariaLabel="Energy used per period" />
          : <EmptyState icon="bolt" title="No usage readings yet" copy="Your energy chart appears once your meter reports readings." />
      ) : (
        <LineChart series={balanceSeries} formatValue={v => '₦' + v.toLocaleString('en-NG', { maximumFractionDigits: 0 })} ariaLabel="Balance history chart" />
      )}
      {breakdown.length > 0 && (
        <div className="panel-body" style={{ paddingTop: 4 }}>
          <h3 style={{ marginBottom: 6 }}>Breakdown</h3>
          {breakdown.map(([kind, group]) => (
            <div className="provider-row" key={kind}>
              <span>{TX_META[kind]?.label || labelOf(kind)}<span className="cell-sub">{group.count} entr{group.count === 1 ? 'y' : 'ies'}</span></span>
              <strong className="mono">{group.total >= 0 ? '+' : '-'}{ngn(Math.abs(group.total))}</strong>
            </div>
          ))}
        </div>
      )}
      <div className="panel-body" style={{ paddingTop: 4 }}>
        <h3 style={{ marginBottom: 4 }}><Icon name="heat" size={16} /> Daily usage, last 12 weeks</h3>
        <p className="small" style={{ marginBottom: 8 }}>Each square is one day. Brighter means more energy used. Days without readings stay empty.</p>
        {history.loading && !history.data ? <Skeleton rows={2} /> : (
          <UsageHeatmap points={points.map(p => ({ t: Date.parse(p.recorded_at), wh: p.wh }))} />
        )}
      </div>
    </Panel>
  )
}

export function CustomerWorkspace({ user }) {
  const workspace = useFetch('/v1/me/workspace')
  const [page, setPage] = useState(1)
  const stage2 = Boolean(workspace.data)
  const statement = useFetch(stage2 ? '/v1/me/statement' + qs({ page, page_size: 20 }) : null)
  const statementAll = useFetch(stage2 ? '/v1/me/statement' + qs({ page: 1, page_size: 100 }) : null)
  const tariffs = useFetch(stage2 ? '/v1/tariffs' + qs({ page: 1, page_size: 5 }) : null)
  const sites = useFetch(stage2 ? '/v1/sites' + qs({ page: 1, page_size: 20 }) : null)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')
  const [amount, setAmount] = useState('1000')
  const [topupDone, setTopupDone] = useState(false)
  const pending = useRef(null)
  const data = workspace.data
  const features = useFeatures()
  const checkoutSoon = isComingSoon(features, 'paystack_checkout') && !data?.is_demo
  const virtualSoon = isComingSoon(features, 'paystack_virtual_accounts')
  const virtual = data?.virtual_account
  const hasVirtual = Boolean(virtual?.account_number)
  const updatedAt = useLiveReload(() => { workspace.reload(); statement.reload() })

  async function topup(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    const kobo = toKobo(values.amount)
    const email = values.email.trim()
    if (pending.current?.kobo !== kobo || pending.current?.email !== email) {
      pending.current = { kobo, email, reference: newReference('topup') }
    }
    setBusy('topup')
    notice.clear()
    try {
      const result = await post('/v1/me/topup', pending.current)
      const url = checkoutUrl(result)
      if (url) {
        notice.ok('Redirecting to checkout...')
        window.location.assign(url)
        return
      }
      pending.current = null
      if (result?.credited) setTopupDone(true)
      notice.ok(result?.credited ? 'Credit added to your meter.' : 'Top-up submitted. Your balance will update once payment is confirmed.')
      workspace.reload()
      statement.reload()
      statementAll.reload()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy('')
    }
  }

  async function requestVirtual() {
    setBusy('virtual')
    notice.clear()
    try {
      const result = await post('/v1/me/virtual-account', {})
      if (result?.virtual_account?.account_number) notice.ok('Your virtual account is ready below.')
      else notice.ok('Request received, but no account number has been issued yet. Check back later.')
      workspace.reload()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy('')
    }
  }

  if (!data && workspace.loading) {
    return <Panel title="My account"><Skeleton rows={6} /></Panel>
  }
  if (!data) {
    return (
      <Panel title="My account">
        <div className="panel-body">
          <p role="alert" className="error">{workspace.error || 'Your account could not be loaded.'}</p>
          <button type="button" className="btn" onClick={workspace.reload}><Icon name="refresh" size={15} /> Try again</button>
        </div>
      </Panel>
    )
  }

  const meters = data.meters || []
  const primary = meters[0]
  const customer = data.customer || {}
  const tariffList = Array.isArray(tariffs.data) ? tariffs.data : itemsOf(tariffs.data)
  const tariff = tariffList.find(t => t.customer_class === customer.customer_class) || tariffList[0]
  const lowBalanceNaira = tariff?.low_balance_kobo ? tariff.low_balance_kobo / 100 : null
  const balanceNaira = subunitsToNaira(data.balance)
  const siteName = itemsOf(sites.data).find(s => String(s.id) === String(customer.site_id))?.name

  const allStatement = itemsOf(statementAll.data)
  const usageEntries = allStatement.filter(item => item.kind === 'usage')
  let daysLeft = null
  if (usageEntries.length >= 2) {
    const times = usageEntries.map(item => Date.parse(item.recorded_at)).filter(Number.isFinite)
    const spanHours = (Math.max(...times) - Math.min(...times)) / 3600e3
    const burned = usageEntries.reduce((sum, item) => sum + Math.abs(item.amount || 0), 0)
    if (spanHours >= 1 && burned > 0) {
      daysLeft = balanceNaira / ((burned / 100000) / (spanHours / 24))
    }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <LiveBadge updatedAt={updatedAt} />
      </div>
      <section className="hero-card" aria-label="Available credit">
        <div className="hero-grid">
          <div>
            <div className="eyebrow">Available credit</div>
            <div className="hero-balance">
              <CountUp value={balanceNaira} format={v => '₦' + v.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {primary && <SupplyPill meter={primary} />}
              {primary && <Signal online={primary.online} />}
              {lowBalanceNaira && balanceNaira < lowBalanceNaira && <Pill tone="bad" icon="alert">Low credit</Pill>}
            </div>
            <p style={{ marginTop: 10 }}>
              {primary ? 'Meter ' + primary.id + (primary.label ? ' | ' + primary.label : '') + '. ' : ''}
              {daysLeft != null
                ? 'At your recent usage rate this credit lasts about ' + (daysLeft < 1 ? 'less than a day' : Math.round(daysLeft) + ' day' + (Math.round(daysLeft) === 1 ? '' : 's')) + '.'
                : 'Top up any time to keep your supply on.'}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              <a className="button-link" href="#topup" style={{ background: 'var(--accent)', borderColor: 'var(--accent)', color: '#231303', fontWeight: 650 }}>
                <Icon name="cash" size={16} /> Top up
              </a>
              <a className="button-link" href="#statement" style={{ background: 'transparent', color: '#EAF3EA', borderColor: 'var(--brand-ink-2)' }}>
                <Icon name="receipt" size={16} /> Statement
              </a>
            </div>
          </div>
          <div>
            <BalanceGauge
              value={balanceNaira}
              threshold={lowBalanceNaira}
              label={'Available credit ' + ngn(data.balance) + (lowBalanceNaira ? ', low credit mark at ₦' + lowBalanceNaira.toLocaleString('en-NG') : '')}
            />
            <p className="small" style={{ textAlign: 'center' }}>
              {lowBalanceNaira
                ? 'The mark shows the low credit level of ₦' + lowBalanceNaira.toLocaleString('en-NG') + ' on your tariff.'
                : 'Your prepaid balance across ' + meters.length + ' meter' + (meters.length === 1 ? '' : 's') + '.'}
            </p>
          </div>
        </div>
      </section>

      <Notice status={status} />
      <div className="form-grid" style={{ marginTop: 16 }}>
        <div className="stack">
          <Panel title="My meters" sub="Supply and balance per meter">
            {meters.length ? (
              <div className="tx-list">
                {meters.map(meter => (
                  <div className="tx-row" key={meter.id} style={{ alignItems: 'flex-start' }}>
                    <span className="tx-icon"><Icon name="meter" size={18} /></span>
                    <div className="tx-main">
                      <strong>{meter.label || 'Meter ' + meter.id} <span className="mono muted">{meter.id}</span></strong>
                      <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
                        <Signal online={meter.online} />
                        <SupplyPill meter={meter} />
                      </span>
                      <span style={{ display: 'block', marginTop: 5 }}>
                        {meter.online
                          ? 'Reporting now. Voltage ' + (volt(meter.voltage_mv) || 'not reported yet') + '.'
                          : meter.voltage_mv != null
                            ? 'Meter is quiet right now. Last reading was ' + volt(meter.voltage_mv) + ', ' + ageOf(meter.last_seen) + '. Your supply state above is from the last confirmation.'
                            : 'Meter has not reported yet. Supply turns on once it connects.'}
                      </span>
                    </div>
                    <div className="tx-amount">
                      {ngn(meter.balance)}
                      <small>Last seen {meter.last_seen ? ageOf(meter.last_seen) : 'never'}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="meter" title="No meter yet" copy="No meter is assigned to your account yet. Contact your operator to get connected." />
            )}
          </Panel>
          <UsagePanel meter={primary} statementItems={allStatement} statementLoading={statementAll.loading} />
          <Panel title="Account details" sub="The details your operator holds for you">
            <div className="panel-body">
              <dl className="kv">
                <div><dt>Name</dt><dd>{customer.name || user.name || 'Not set'}</dd></div>
                <div><dt>Phone</dt><dd className="mono">{customer.phone || 'Not set'}</dd></div>
                <div><dt>Email</dt><dd style={{ overflowWrap: 'anywhere' }}>{customer.email || user.email || 'Not set'}</dd></div>
                <div><dt>Customer class</dt><dd>{customer.customer_class ? labelOf(customer.customer_class) : 'Not set'}</dd></div>
                <div><dt>Meter</dt><dd className="mono">{meters.map(m => m.id).join(', ') || 'Not assigned'}</dd></div>
                {siteName && <div><dt>Site</dt><dd>{siteName}</dd></div>}
                <div><dt>Member since</dt><dd>{memberSince(customer.created_at)}</dd></div>
                <div><dt>Account status</dt><dd><Pill tone={customer.status === 'active' ? 'ok' : 'muted'}>{labelOf(customer.status || 'Unknown')}</Pill></dd></div>
              </dl>
            </div>
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Top up" sub="Add prepaid credit to your account">
            <form className="panel-body" id="topup" onSubmit={topup}>
              <AnimatePresence>
                {topupDone && (
                  <motion.div
                    className="success-hero"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 220, damping: 22 }}
                    role="status"
                  >
                    <Lottie data={successCheck} loop={false} className="success-lottie" label="Top-up credited animation" />
                    <h3 style={{ fontSize: 17 }}>Credit added</h3>
                    <p className="small">Your new balance is in the hero above and on your statement.</p>
                    <button type="button" className="btn btn-small" style={{ marginTop: 10 }} onClick={() => setTopupDone(false)}>Top up again</button>
                  </motion.div>
                )}
              </AnimatePresence>
              {data.is_demo ? (
                <p className="info-banner demo"><Icon name="info" size={17} /><span><strong>Demo mode.</strong> Top-ups add test credit instantly, no real money moves.</span></p>
              ) : (
                <ComingSoon feature={featureOf(features, 'paystack_checkout')} />
              )}
              <span className="field-label" style={{ display: 'block', marginBottom: 8 }}>Amount</span>
              <div className="amount-chips" role="group" aria-label="Top-up amount">
                {[500, 1000, 2000, 5000].map(value => (
                  <button key={value} type="button" className="amount-chip" aria-pressed={amount === String(value)} disabled={checkoutSoon} onClick={() => setAmount(String(value))}>
                    ₦{value.toLocaleString('en-NG')}
                  </button>
                ))}
              </div>
              <Field label="Amount (NGN)">
                <input name="amount" type="number" min="1" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required disabled={checkoutSoon} />
              </Field>
              <Field label="Email" helper="Your receipt goes to this email.">
                <input name="email" type="email" defaultValue={user.email || ''} required disabled={checkoutSoon} />
              </Field>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy === 'topup' || checkoutSoon}>
                {checkoutSoon ? 'Coming soon' : busy === 'topup' ? 'Processing...' : 'Continue to payment'}
              </button>
              {checkoutSoon && <p className="small" style={{ marginTop: 8 }}>An agent can still sell you a cash top-up.</p>}
            </form>
          </Panel>
          <Panel title="Pay by bank transfer" sub="Virtual account for direct transfers">
            <div className="panel-body stack">
              {hasVirtual ? (
                <>
                  <dl className="kv">
                    <div><dt>Account number</dt><dd className="mono">{virtual.account_number}</dd></div>
                    <div><dt>Bank</dt><dd>{virtual.bank_name || 'Not set'}</dd></div>
                    <div><dt>Status</dt><dd><Pill tone={virtual.status === 'active' ? 'ok' : 'muted'}>{labelOf(virtual.status || 'Unknown')}</Pill></dd></div>
                  </dl>
                  <p>Transfer to this account and your credit is added automatically. Use only this account number.</p>
                </>
              ) : (
                <>
                  <ComingSoon feature={featureOf(features, 'paystack_virtual_accounts')} />
                  <p>{virtualSoon
                    ? 'Bank transfer top-up switches on once virtual accounts are enabled. Until then, top up through an agent.'
                    : 'No virtual account has been issued for your account yet. Request one below.'}</p>
                  <button type="button" className="btn" disabled={busy === 'virtual' || virtualSoon} onClick={requestVirtual}>
                    {virtualSoon ? 'Coming soon' : busy === 'virtual' ? 'Requesting...' : 'Request a virtual account'}
                  </button>
                </>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <Panel title="Statement" sub="Top-ups, usage and adjustments">
        <div id="statement" />
        {statement.loading && !statement.data ? <Skeleton rows={5} /> : statement.error ? (
          <div className="panel-body">
            <p role="alert" className="error">{statement.error}</p>
            <button type="button" className="btn" onClick={statement.reload}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : !itemsOf(statement.data).length ? (
          <EmptyState icon="receipt" title="No transactions yet" copy="Your top-ups and energy usage will appear here." />
        ) : (
          <>
            <div className="tx-list">
              <AnimatePresence initial={false}>
                {itemsOf(statement.data).map((item, i) => <TxRow key={(item.reference || '') + i} item={item} fresh={isFreshTx(item)} />)}
              </AnimatePresence>
            </div>
            <Pagination page={page} total={statement.data?.total ?? itemsOf(statement.data).length} pageSize={20} onPage={setPage} />
          </>
        )}
      </Panel>
    </>
  )
}

export function AgentWorkspace() {
  const workspace = useFetch('/v1/agent/workspace')
  const sites = useFetch(workspace.data ? '/v1/sites' + qs({ page: 1, page_size: 20 }) : null)
  const [step, setStep] = useState(1)
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState(false)
  const customers = useFetch(searched ? '/v1/agent/customers' + qs({ q: query }) : null)
  const [selected, setSelected] = useState(null)
  const [amount, setAmount] = useState('1000')
  const [targetType, setTargetType] = useState('customer')
  const [receipt, setReceipt] = useState(null)
  const [sessionSales, setSessionSales] = useState([])
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const pending = useRef(null)
  const data = workspace.data
  const updatedAt = useLiveReload(workspace.reload, 20000)

  async function credit() {
    const amount_kobo = toKobo(amount)
    const target = targetType === 'meter' ? { meter_id: selected.meter_id } : { customer_id: selected.id }
    const key = JSON.stringify({ ...target, amount_kobo })
    if (pending.current?.key !== key) pending.current = { key, reference: newReference('agent-topup') }
    setBusy(true)
    notice.clear()
    try {
      const result = await post('/v1/agent/topup', { ...target, amount_kobo, reference: pending.current.reference })
      const reference = pending.current.reference
      pending.current = null
      const commissionNaira = (Number(amount) * (data.agent?.commission_bps || 0)) / 10000
      const sale = {
        customer: selected.name,
        meter: selected.meter_id,
        amountNaira: Number(amount),
        commissionNaira,
        balance: result?.balance,
        reference,
        at: new Date(),
      }
      setReceipt(sale)
      setSessionSales(prev => [sale, ...prev])
      setStep(4)
      workspace.reload()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy(false)
    }
  }

  function resetFlow() {
    setStep(1)
    setSelected(null)
    setReceipt(null)
    setAmount('1000')
    notice.clear()
  }

  if (!data && workspace.loading) {
    return <Panel title="Agent workspace"><Skeleton rows={6} /></Panel>
  }
  if (!data) {
    return (
      <Panel title="Agent workspace">
        <div className="panel-body">
          <p role="alert" className="error">{workspace.error || 'Your agent workspace could not be loaded.'}</p>
          <button type="button" className="btn" onClick={workspace.reload}><Icon name="refresh" size={15} /> Try again</button>
        </div>
      </Panel>
    )
  }

  const agent = data.agent || {}
  const commissionPct = bpsToPercent(agent.commission_bps)
  const floatNaira = subunitsToNaira(data.float_balance)
  const commissionNaira = subunitsToNaira(data.commission_balance)
  const amountNaira = Number(amount) || 0
  const commissionEarned = (amountNaira * (agent.commission_bps || 0)) / 10000
  const floatAfter = floatNaira - amountNaira
  const siteName = itemsOf(sites.data).find(s => String(s.id) === String(agent.site_id))?.name
  const results = itemsOf(customers.data)

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <LiveBadge updatedAt={updatedAt} />
      </div>
      <section className="hero-card" aria-label="Float balance">
        <div className="hero-grid">
          <div>
            <div className="eyebrow">Float available to sell</div>
            <div className="hero-balance">
              <CountUp value={floatNaira} format={v => '₦' + v.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
            </div>
            <p>You earn <strong style={{ color: '#FCD34D' }}>{commissionPct}</strong> on every top-up you sell. Commission earned so far and not yet paid out: <span className="mono">{ngn(data.commission_balance)}</span>.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              <a className="button-link" href="#sell" style={{ background: 'var(--accent)', borderColor: 'var(--accent)', color: '#231303', fontWeight: 650 }}>
                <Icon name="cash" size={16} /> Sell a top-up
              </a>
            </div>
          </div>
          <div>
            <BalanceGauge
              value={floatNaira}
              max={Math.max(floatNaira + commissionNaira, floatNaira * 1.2, 100)}
              label={'Float ' + ngn(data.float_balance) + ', commission balance ' + ngn(data.commission_balance)}
            />
            <p className="small" style={{ textAlign: 'center' }}>Float is the credit you can sell. Commission is added to your commission balance on each sale.</p>
          </div>
        </div>
      </section>

      <div className="stats" style={{ marginTop: 16 }}>
        <StatCard label="Sales today" icon="cash" tone="accent" value={ngnKobo(data.today?.sales_kobo)} detail={(data.today?.count ?? 0) + ' top-up' + ((data.today?.count ?? 0) === 1 ? '' : 's') + ' sold today. Matches the reports sales total.'} />
        <StatCard label="Commission today" icon="wallet" value={ngnKobo(data.today?.commission_kobo)} detail={'Earned today at ' + commissionPct + ' per sale'} />
        <StatCard label="Commission balance" icon="receipt" value={ngn(data.commission_balance)} detail="Earned and not yet paid out" />
      </div>

      <Notice status={status} />
      <div className="form-grid">
        <Panel title="Sell a top-up" sub="Credit a customer from your float in three steps">
          <div className="panel-body" id="sell">
            <div className="steps" aria-label="Sell a top-up progress">
              {[['Find customer', 1], ['Amount', 2], ['Confirm', 3]].map(([labelText, n]) => (
                <div key={n} className={'step' + (step > n || step === 4 ? ' done' : step === n ? ' current' : '')}>
                  <span className="step-bar" />
                  <span>Step {n} | {labelText}</span>
                </div>
              ))}
            </div>

            {step === 1 && (
              <>
                <form className="inline-form" onSubmit={event => {
                  event.preventDefault()
                  setQuery(new FormData(event.currentTarget).get('q').trim())
                  setSearched(true)
                }}>
                  <SearchInput name="q" label="Search customers" placeholder="Name, phone or meter..." value={undefined} onChange={undefined} />
                  <button type="submit" className="btn btn-primary"><Icon name="search" size={15} /> Search</button>
                </form>
                {!searched && <p className="small" style={{ marginTop: 10 }}>Search by customer name, phone number or meter number, then pick the customer to credit.</p>}
                {searched && (customers.loading && !customers.data ? <Skeleton rows={3} /> : customers.error ? (
                  <p role="alert" className="error" style={{ marginTop: 12 }}>{customers.error}</p>
                ) : !results.length ? (
                  <EmptyState icon="users" title="No customers match" copy="Check the spelling, or search by phone number or meter number instead." />
                ) : (
                  <div className="customer-results" style={{ marginTop: 14 }}>
                    {results.map(customer => (
                      <button key={customer.id} type="button" className="customer-result" onClick={() => { setSelected(customer); setStep(2) }}>
                        <span className="avatar" aria-hidden="true">{initialsOf(customer.name)}</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ display: 'block' }}>{customer.name}</strong>
                          <span className="small muted">{customer.phone || 'No phone'} | Meter {customer.meter_id || 'not assigned'} | Balance {ngn(customer.balance)}</span>
                        </span>
                        <Icon name="chevronRight" size={18} />
                      </button>
                    ))}
                  </div>
                ))}
              </>
            )}

            {step === 2 && selected && (
              <>
                <div className="confirm-rows" style={{ marginBottom: 16 }}>
                  <div className="confirm-row"><span>Customer</span><strong>{selected.name}</strong></div>
                  <div className="confirm-row"><span>Meter</span><strong>{selected.meter_id || 'Not assigned'}</strong></div>
                  <div className="confirm-row"><span>Current balance</span><strong>{ngn(selected.balance)}</strong></div>
                </div>
                <span className="field-label" style={{ display: 'block', marginBottom: 8 }}>Amount</span>
                <div className="amount-chips" role="group" aria-label="Top-up amount">
                  {[500, 1000, 2000, 5000].map(value => (
                    <button key={value} type="button" className="amount-chip" aria-pressed={amount === String(value)} onClick={() => setAmount(String(value))}>
                      ₦{value.toLocaleString('en-NG')}
                    </button>
                  ))}
                </div>
                <Field label="Amount (NGN)">
                  <input type="number" min="1" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} />
                </Field>
                {amountNaira > floatNaira && (
                  <p className="error" role="alert">This amount is more than your float of {ngn(data.float_balance)}. Ask your operator to top up your float, or sell a smaller amount.</p>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn" onClick={() => setStep(1)}>Back</button>
                  <button type="button" className="btn btn-primary" disabled={!(amountNaira > 0)} onClick={() => setStep(3)}>Continue to confirm</button>
                </div>
              </>
            )}

            {step === 3 && selected && (
              <>
                <div className="confirm-rows">
                  <div className="confirm-row"><span>Customer</span><strong>{selected.name}</strong></div>
                  <div className="confirm-row"><span>Meter</span><strong>{selected.meter_id || 'Not assigned'}</strong></div>
                  <div className="confirm-row"><span>Top-up amount</span><strong>₦{amountNaira.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="confirm-row"><span>Your commission ({commissionPct})</span><strong>₦{commissionEarned.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="confirm-row"><span>Float after this sale</span><strong>₦{floatAfter.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</strong></div>
                </div>
                <div className="field" style={{ marginTop: 14 }}>
                  <span className="field-label">Credit goes to</span>
                  <span className="segmented" role="group" aria-label="Credit target">
                    <button type="button" aria-pressed={targetType === 'customer'} onClick={() => setTargetType('customer')}>Customer account</button>
                    <button type="button" aria-pressed={targetType === 'meter'} disabled={!selected.meter_id} onClick={() => setTargetType('meter')}>Meter {selected.meter_id || ''}</button>
                  </span>
                  <span className="field-helper">Both add the same credit. Meter credit is useful when the customer is at the meter.</span>
                </div>
                {amountNaira > floatNaira && (
                  <p className="error" role="alert" style={{ marginTop: 12 }}>Your float is {ngn(data.float_balance)}, which is less than this sale. Ask your operator to top up your float, or go back and sell a smaller amount.</p>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  <button type="button" className="btn" onClick={() => setStep(2)}>Back</button>
                  <button type="button" className="btn btn-primary" disabled={busy || amountNaira > floatNaira} onClick={credit}>
                    {busy ? 'Crediting...' : 'Credit customer ₦' + amountNaira.toLocaleString('en-NG')}
                  </button>
                </div>
              </>
            )}

            {step === 4 && receipt && (
              <>
                <div className="success-hero">
                  <Lottie data={successCheck} loop={false} className="success-lottie" label="Top-up credited animation" />
                  <h3 style={{ fontSize: 18 }}>Top-up credited</h3>
                  <p>{receipt.customer} received ₦{receipt.amountNaira.toLocaleString('en-NG')} of credit.</p>
                </div>
                <div className="confirm-rows" style={{ marginTop: 14 }}>
                  <div className="confirm-row"><span>Customer</span><strong>{receipt.customer}</strong></div>
                  <div className="confirm-row"><span>Meter</span><strong>{receipt.meter || 'Not assigned'}</strong></div>
                  <div className="confirm-row"><span>Amount credited</span><strong>₦{receipt.amountNaira.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="confirm-row"><span>Your commission</span><strong>₦{receipt.commissionNaira.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</strong></div>
                  {receipt.balance != null && <div className="confirm-row"><span>New customer balance</span><strong>{ngn(receipt.balance)}</strong></div>}
                  <div className="confirm-row"><span>Reference</span><strong style={{ fontSize: 11 }}>{receipt.reference}</strong></div>
                </div>
                <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 14 }} onClick={resetFlow}>Sell another top-up</button>
              </>
            )}
          </div>
        </Panel>

        <div className="stack">
          <Panel title="Recent sales" sub="Sales you complete in this session">
            {sessionSales.length ? (
              <div className="tx-list">
                <AnimatePresence initial={false}>
                  {sessionSales.map((sale, i) => (
                    <motion.div
                      className="tx-row"
                      key={sale.reference + i}
                      layout
                      initial={{ opacity: 0, y: -12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                    >
                      <span className="tx-icon"><Icon name="cash" size={18} /></span>
                      <div className="tx-main">
                        <strong>{sale.customer} {i === 0 && <span className="pill pill-fresh">just now</span>}</strong>
                        <span>Meter {sale.meter || 'n/a'} | Commission ₦{sale.commissionNaira.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div className="tx-amount credit">₦{sale.amountNaira.toLocaleString('en-NG')}</div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            ) : (
              <EmptyState icon="receipt" title="No sales yet this session" copy="Completed sales appear here with their commission. Your totals for today are in the cards above." />
            )}
          </Panel>
          <Panel title="Agent details" sub="Your agent account">
            <div className="panel-body">
              <dl className="kv">
                <div><dt>Name</dt><dd>{agent.name || 'Not set'}</dd></div>
                <div><dt>Phone</dt><dd className="mono">{agent.phone || 'Not set'}</dd></div>
                <div><dt>Email</dt><dd style={{ overflowWrap: 'anywhere' }}>{agent.email || 'Not set'}</dd></div>
                {siteName && <div><dt>Site</dt><dd>{siteName}</dd></div>}
                <div><dt>Commission rate</dt><dd>{commissionPct} per sale</dd></div>
                <div><dt>Status</dt><dd><Pill tone={agent.status === 'active' ? 'ok' : 'muted'}>{labelOf(agent.status || 'Unknown')}</Pill></dd></div>
                <div><dt>Agent since</dt><dd>{memberSince(agent.created_at)}</dd></div>
              </dl>
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}
