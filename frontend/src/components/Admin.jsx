import React, { useState } from 'react'
import { featureOf, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ALL_ROLES, formBody, kwh, labelOf, memberSince, newReference, ngn, ngnKobo, roleLabel, toKobo, when } from '../utils'
import { ComingSoon, EmptyState, Field, IdSelect, Notice, Pagination, Panel, Pill, RecordTable, SelectField, Skeleton, StatCard, statusPill, useNotice } from './common'
import { Icon } from './Icon'
import { DonutChart, PASTEL } from './Chart'

// Tariff rates are stored as subunits per watt-hour. Operators think in
// naira per kWh, so the form converts: naira per kWh x 100 = stored rate.
const rateToNairaPerKwh = rate => (rate == null ? null : Number(rate) / 100)
const nairaPerKwhToRate = naira => Math.round(Number(naira) * 100)
const fmtRate = rate => {
  const value = rateToNairaPerKwh(rate)
  return value == null ? 'Not set' : '₦' + value.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '/kWh'
}
const hourLabel = hour => (hour == null ? 'Not set' : String(hour).padStart(2, '0') + ':00')

function TariffCard({ tariff }) {
  const lifelineWh = tariff.lifeline_wh_per_day || 0
  const lifelineShare = Math.min(100, (lifelineWh / 2000) * 100)
  return (
    <article className="tariff-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div>
          <h3 style={{ fontSize: 16 }}>{labelOf(tariff.customer_class || 'Plan')}</h3>
          <p className="small">Version {tariff.version ?? 1} | Effective {tariff.effective_from ? memberSince(tariff.effective_from) : 'immediately'}</p>
        </div>
        <Pill tone="brand">{fmtRate(tariff.standard_rate)}</Pill>
      </div>
      <div className="lifeline-bar">
        <div className="lifeline-track" role="img" aria-label={'Lifeline block: first ' + lifelineWh + ' watt-hours per day at ' + fmtRate(tariff.lifeline_rate)}>
          <span className="lifeline-seg" style={{ width: Math.max(lifelineShare, lifelineWh ? 6 : 0) + '%' }} />
          <span className="lifeline-seg standard" style={{ width: (100 - Math.max(lifelineShare, lifelineWh ? 6 : 0)) + '%' }} />
        </div>
        <div className="lifeline-legend">
          <span>First {lifelineWh.toLocaleString('en-NG')} Wh/day at {fmtRate(tariff.lifeline_rate)}</span>
          <span>Then {fmtRate(tariff.standard_rate)}</span>
        </div>
      </div>
      <dl className="tariff-facts">
        <div><dt>Daily charge</dt><dd>{ngnKobo(tariff.daily_charge_kobo)}</dd></div>
        <div><dt>Peak rate</dt><dd>{tariff.peak_rate ? fmtRate(tariff.peak_rate) : 'Not set'}</dd></div>
        <div><dt>Peak hours</dt><dd>{tariff.peak_start_hour != null ? hourLabel(tariff.peak_start_hour) + ' to ' + hourLabel(tariff.peak_end_hour) : 'Not set'}</dd></div>
        <div><dt>Grace credit</dt><dd>{ngnKobo(tariff.grace_kobo)}</dd></div>
        <div><dt>Low balance warning</dt><dd>{ngnKobo(tariff.low_balance_kobo)}</dd></div>
        <div><dt>Friendly hours</dt><dd>{tariff.friendly_start_hour != null ? hourLabel(tariff.friendly_start_hour) + ' to ' + hourLabel(tariff.friendly_end_hour) : 'Not set'}</dd></div>
      </dl>
    </article>
  )
}

export function TariffsPage() {
  const list = useFetch('/v1/tariffs' + qs({ page: 1, page_size: 20 }))
  const items = Array.isArray(list.data) ? list.data : itemsOf(list.data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState({ standard: '', lifeline: '' })

  return (
    <div className="form-grid">
      <Panel title="Tariff plans" sub="What each customer class pays for energy">
        {list.loading && !list.data ? <Skeleton rows={5} /> : list.error ? (
          <div className="panel-body">
            <p role="alert" className="error">{list.error}</p>
            <button type="button" className="btn" onClick={list.reload}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : !items.length ? (
          <EmptyState icon="tariff" title="No tariff plans yet" copy="Create the first plan with the form. Customers cannot be billed until a plan exists for their class." />
        ) : (
          <div className="tariff-grid">
            {items.map(tariff => <TariffCard key={tariff.id} tariff={tariff} />)}
          </div>
        )}
      </Panel>
      <Panel title="Create tariff plan" sub="The plan applies from its effective date">
        <form className="panel-body" onSubmit={async event => {
          event.preventDefault()
          const form = event.currentTarget
          const raw = formBody(form)
          const body = { customer_class: raw.customer_class }
          if (raw.standard_rate_ngn) body.standard_rate = nairaPerKwhToRate(raw.standard_rate_ngn)
          if (raw.lifeline_rate_ngn) body.lifeline_rate = nairaPerKwhToRate(raw.lifeline_rate_ngn)
          if (raw.peak_rate_ngn) body.peak_rate = nairaPerKwhToRate(raw.peak_rate_ngn)
          if (raw.lifeline_wh_per_day) body.lifeline_wh_per_day = Number(raw.lifeline_wh_per_day)
          if (raw.daily_charge_ngn) body.daily_charge_kobo = toKobo(raw.daily_charge_ngn)
          if (raw.grace_ngn) body.grace_kobo = toKobo(raw.grace_ngn)
          if (raw.low_balance_ngn) body.low_balance_kobo = toKobo(raw.low_balance_ngn)
          if (raw.peak_start_hour) body.peak_start_hour = Number(raw.peak_start_hour)
          if (raw.peak_end_hour) body.peak_end_hour = Number(raw.peak_end_hour)
          if (raw.friendly_start_hour) body.friendly_start_hour = Number(raw.friendly_start_hour)
          if (raw.friendly_end_hour) body.friendly_end_hour = Number(raw.friendly_end_hour)
          if (raw.effective_from) body.effective_from = new Date(raw.effective_from).toISOString()
          setBusy(true)
          notice.clear()
          try {
            await post('/v1/tariffs', body)
            notice.ok('Tariff plan created.')
            form.reset()
            setPreview({ standard: '', lifeline: '' })
            list.reload()
          } catch (err) {
            notice.fail(err)
          } finally {
            setBusy(false)
          }
        }}>
          <SelectField label="Customer class" name="customer_class" required defaultValue="household" helper="Customers in this class are billed on this plan.">
            {['household', 'residential', 'commercial', 'industrial', 'lifeline'].map(value => (
              <option key={value} value={value}>{labelOf(value)}</option>
            ))}
          </SelectField>
          <div className="form-section">
            <h3><Icon name="bolt" size={16} /> Energy rates</h3>
            <Field label="Standard rate (₦ per kWh)" helper={preview.standard ? 'Customers pay ₦' + Number(preview.standard).toLocaleString('en-NG', { minimumFractionDigits: 2 }) + ' for each kWh after the lifeline block.' : 'Price per kWh after the lifeline block.'}>
              <input name="standard_rate_ngn" type="number" min="0" step="0.01" required placeholder="55.00" onChange={e => setPreview(p => ({ ...p, standard: e.target.value }))} />
            </Field>
            <Field label="Lifeline rate (₦ per kWh)" helper="Cheaper rate for the first block of daily energy, so small users pay less.">
              <input name="lifeline_rate_ngn" type="number" min="0" step="0.01" placeholder="30.00" onChange={e => setPreview(p => ({ ...p, lifeline: e.target.value }))} />
            </Field>
            <Field label="Lifeline allowance (Wh per day)" helper="How much energy each day gets the lifeline rate. 200 Wh runs lights and phone charging.">
              <input name="lifeline_wh_per_day" type="number" min="0" step="1" placeholder="200" />
            </Field>
          </div>
          <div className="form-section">
            <h3><Icon name="clock" size={16} /> Peak and friendly hours</h3>
            <Field label="Peak rate (₦ per kWh)"><input name="peak_rate_ngn" type="number" min="0" step="0.01" placeholder="85.00" /></Field>
            <div className="field-row">
              <Field label="Peak starts (hour)"><input name="peak_start_hour" type="number" min="0" max="23" step="1" placeholder="17" /></Field>
              <Field label="Peak ends (hour)"><input name="peak_end_hour" type="number" min="0" max="23" step="1" placeholder="22" /></Field>
            </div>
            <div className="field-row">
              <Field label="Friendly hours start" helper="Supply stays on during friendly hours even at zero balance."><input name="friendly_start_hour" type="number" min="0" max="23" step="1" placeholder="22" /></Field>
              <Field label="Friendly hours end"><input name="friendly_end_hour" type="number" min="0" max="23" step="1" placeholder="6" /></Field>
            </div>
          </div>
          <div className="form-section">
            <h3><Icon name="wallet" size={16} /> Charges and safety nets</h3>
            <Field label="Daily charge (₦)"><input name="daily_charge_ngn" type="number" min="0" step="0.01" placeholder="20.00" /></Field>
            <Field label="Grace credit (₦)" helper="Emergency credit a customer can use after their balance runs out."><input name="grace_ngn" type="number" min="0" step="0.01" placeholder="200.00" /></Field>
            <Field label="Low balance warning (₦)" helper="Customers get a low balance alert below this amount."><input name="low_balance_ngn" type="number" min="0" step="0.01" placeholder="500.00" /></Field>
            <Field label="Effective from"><input name="effective_from" type="datetime-local" /></Field>
          </div>
          <Notice status={status} />
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating...' : 'Create tariff plan'}</button>
        </form>
      </Panel>
    </div>
  )
}

const ROLE_DESCRIPTIONS = {
  platform_admin: 'Full access across every operator on the platform.',
  operator_admin: 'Runs one operator: registry, meters, tariffs, users and reports.',
  accountant: 'Sees reports, adjustments and reconciliation. Cannot change meters.',
  technician: 'Sees meters and alerts for field work.',
  agent: 'Sells cash top-ups from a float and earns commission.',
  customer: 'Sees their own meter, balance, top-ups and statement.',
}

export function UsersPage() {
  const features = useFeatures()
  const users = useFetch('/v1/users' + qs({ page: 1, page_size: 100 }))
  const stage2 = Boolean(users.data) || Boolean(users.error)
  const operatorsFetch = useFetch(stage2 ? '/v1/operators' + qs({ page: 1, page_size: 100 }) : null)
  const customersFetch = useFetch(stage2 ? '/v1/customers' + qs({ page: 1, page_size: 100 }) : null)
  const agentsFetch = useFetch(stage2 ? '/v1/agents' + qs({ page: 1, page_size: 100 }) : null)
  const operators = itemsOf(operatorsFetch.data)
  const customers = itemsOf(customersFetch.data)
  const agents = itemsOf(agentsFetch.data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState(null)
  const [copied, setCopied] = useState('')
  const [role, setRole] = useState('operator_admin')
  const userItems = itemsOf(users.data)

  return (
    <div className="form-grid">
      <Panel title="People with access" sub="Everyone who can sign in to this operator">
        {users.loading && !users.data ? <Skeleton rows={5} /> : users.error ? (
          <div className="panel-body">
            <p role="alert" className="error">{users.error}</p>
            <button type="button" className="btn" onClick={users.reload}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : !userItems.length ? (
          <EmptyState icon="users" title="No users yet" copy="Invite the first team member with the form." />
        ) : (
          <RecordTable
            className="users-table"
            items={userItems}
            columns={[
              { key: 'name', label: 'Name', render: item => <span className="cell-main">{item.name || 'Not set'}</span> },
              { key: 'email', label: 'Email', render: item => <span className="mono">{item.email}</span> },
              { key: 'role', label: 'Role', render: item => <Pill tone="brand">{roleLabel(item.role)}</Pill> },
              { key: 'is_active', label: 'Status', render: item => <Pill tone={item.is_active ? 'ok' : 'bad'}>{item.is_active ? 'Active' : 'Inactive'}</Pill> },
              { key: 'created_at', label: 'Joined', render: item => memberSince(item.created_at) },
            ]}
          />
        )}
        <div className="panel-body">
          <h3 style={{ marginBottom: 8 }}>How access works</h3>
          <p>Platform admins, operator admins, accountants and technicians see the operations workspace. Agents see the agent workspace. Customers see their own meter, balance and statement.</p>
        </div>
      </Panel>
      <Panel title="Invite a user" sub="The invite token is shown here once. Send it to the person through a channel you trust.">
        <div className="panel-body" style={{ paddingBottom: 0 }}>
          <ComingSoon feature={featureOf(features, 'email_smtp')} />
        </div>
        <form className="panel-body" onSubmit={async event => {
          event.preventDefault()
          const body = formBody(event.currentTarget)
          setBusy(true)
          notice.clear()
          setInvite(null)
          try {
            const result = await post('/v1/users/invite', body)
            setInvite(result)
            notice.ok('Invite created.')
            users.reload()
          } catch (err) {
            notice.fail(err)
          } finally {
            setBusy(false)
          }
        }}>
          <Field label="Email"><input name="email" type="email" required placeholder="person@example.com" /></Field>
          <Field label="Name"><input name="name" required placeholder="Full name" /></Field>
          <SelectField label="Role" name="role" required value={role} onChange={e => setRole(e.target.value)} helper={ROLE_DESCRIPTIONS[role]}>
            {ALL_ROLES.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
          </SelectField>
          {role !== 'customer' && <IdSelect name="operator_id" label="Operator" items={operators} loading={operatorsFetch.loading || !stage2} helper="The operator this person belongs to." />}
          {role === 'customer' && <IdSelect name="customer_id" label="Customer record" items={customers} loading={customersFetch.loading || !stage2} required allowBlank={false} helper="Links the login to this customer account." />}
          {role === 'agent' && <IdSelect name="agent_id" label="Agent record" items={agents} loading={agentsFetch.loading || !stage2} required allowBlank={false} helper="Links the login to this agent float." />}
          <Notice status={status} />
          <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="mail" size={15} /> {busy ? 'Creating...' : 'Create invite'}</button>
        </form>
        {invite?.invite_token && (
          <div className="panel-body">
            <p className="error" role="alert">Copy this invite token now. It is shown only once{invite.expires_at ? ' and expires ' + when(invite.expires_at) : ''}.</p>
            <div className="secret">
              <code>{invite.invite_token}</code>
              <button type="button" className="btn btn-small" onClick={async () => {
                try { await navigator.clipboard.writeText(invite.invite_token); setCopied('Invite token copied.') }
                catch { setCopied('Copy failed. Select the token and copy it manually.') }
              }}><Icon name="copy" size={14} /> Copy</button>
            </div>
            {copied && <p role="status" style={{ marginTop: 8 }}>{copied}</p>}
            <p style={{ marginTop: 8 }}>The person accepts it on the sign-in page under "Accept an invite", or through a link like <code>?invite_token=TOKEN</code>.</p>
          </div>
        )}
      </Panel>
    </div>
  )
}

const PROVIDER_LABELS = {
  agent_cash: 'Agent cash sales',
  local: 'Demo checkout',
  paystack: 'Paystack checkout',
}
const CHANNEL_LABELS = { agent: 'Sold by agents', demo: 'Demo tenant', card: 'Card', transfer: 'Bank transfer' }

export function ReportsPage() {
  const [range, setRange] = useState({ from: '', to: '' })
  const summary = useFetch('/v1/reports/summary' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
  }))
  const stage2 = Boolean(summary.data)
  const metersA = useFetch(stage2 ? '/v1/meters' + qs({ page: 1, page_size: 100 }) : null)
  const metersB = useFetch(metersA.data ? '/v1/meters' + qs({ page: 2, page_size: 100 }) : null)
  const [adjPage, setAdjPage] = useState(1)
  const adjustments = useFetch(stage2 ? '/v1/adjustments' + qs({ page: adjPage, page_size: 20 }) : null)
  const customersFetch = useFetch(stage2 ? '/v1/customers' + qs({ page: 1, page_size: 100 }) : null)
  const customers = itemsOf(customersFetch.data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')
  const [recon, setRecon] = useState(null)

  async function act(label, action, success) {
    setBusy(label)
    notice.clear()
    try {
      const result = await action()
      if (success) notice.ok(success)
      adjustments.reload()
      summary.reload()
      return result
    } catch (err) {
      notice.fail(err)
      return null
    } finally {
      setBusy('')
    }
  }

  const exportHref = '/api/v1/reports/export.csv' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
  })

  const sales = summary.data?.sales || []
  const totalSalesKobo = sales.reduce((sum, row) => sum + (row.total_kobo || 0), 0)
  const totalSalesCount = sales.reduce((sum, row) => sum + (row.count || 0), 0)
  const usage = summary.data?.usage || {}
  const customerMeters = [...itemsOf(metersA.data), ...itemsOf(metersB.data)].filter(m => m.kind === 'customer')
  const cumulativeWh = customerMeters.reduce((sum, m) => sum + (m.wh || 0), 0)
  const adjItems = itemsOf(adjustments.data)

  return (
    <>
      <Panel title="Sales summary" sub="Totals for the selected period">
        <form className="panel-body inline-form" onSubmit={event => {
          event.preventDefault()
          const values = Object.fromEntries(new FormData(event.currentTarget))
          setRange({ from: values.from, to: values.to })
        }}>
          <label className="field"><span className="field-label">From</span><input name="from" type="datetime-local" defaultValue={range.from} /></label>
          <label className="field"><span className="field-label">To</span><input name="to" type="datetime-local" defaultValue={range.to} /></label>
          <button type="submit" className="btn">Apply range</button>
          <a className="button-link" href={exportHref}><Icon name="download" size={15} /> Download CSV export</a>
        </form>
        {summary.loading && !summary.data ? <Skeleton rows={4} /> : summary.error ? (
          <div className="panel-body">
            <p role="alert" className="error">{summary.error}</p>
            <button type="button" className="btn" onClick={summary.reload}><Icon name="refresh" size={15} /> Try again</button>
          </div>
        ) : (
          <div className="summary-grid">
            <div className="summary-card">
              <h3><Icon name="cash" size={17} /> Sales by provider</h3>
              <div className="summary-big">{ngnKobo(totalSalesKobo)}</div>
              <p className="small" style={{ marginBottom: 8 }}>{totalSalesCount} successful payment{totalSalesCount === 1 ? '' : 's'} in this period. This matches the dashboard sales figure for today.</p>
              {sales.length ? (
                <div className="donut-wrap">
                  <DonutChart
                    segments={sales.map((row, i) => ({
                      label: PROVIDER_LABELS[row.provider] || labelOf(row.provider || 'Payment'),
                      value: row.total_kobo || 0,
                      color: PASTEL[i % PASTEL.length],
                    }))}
                    centerValue={ngnKobo(totalSalesKobo)}
                    centerLabel="total sales"
                    ariaLabel="Sales mix by provider"
                  />
                  <div style={{ flex: 1, minWidth: 180 }}>
                    {sales.map((row, i) => (
                      <div key={i} style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                          <span>
                            <span className="legend-swatch" style={{ background: PASTEL[i % PASTEL.length], marginRight: 7 }} aria-hidden="true" />
                            {PROVIDER_LABELS[row.provider] || labelOf(row.provider || 'Payment')}
                            <span className="cell-sub">{CHANNEL_LABELS[row.channel] || labelOf(row.channel || '')} | {row.count} payment{row.count === 1 ? '' : 's'}</span>
                          </span>
                          <strong className="mono">{ngnKobo(row.total_kobo)}</strong>
                        </div>
                        <div className="provider-bar" style={{ width: Math.max(4, ((row.total_kobo || 0) / Math.max(1, totalSalesKobo)) * 100) + '%', background: PASTEL[i % PASTEL.length] }} aria-hidden="true" />
                      </div>
                    ))}
                  </div>
                </div>
              ) : <p className="small">No successful payments in this period yet.</p>}
            </div>
            <div className="summary-card">
              <h3><Icon name="bolt" size={17} /> Energy usage</h3>
              <div className="mono" style={{ fontSize: 26, fontWeight: 600 }}>{kwh(cumulativeWh) || '0 kWh'}</div>
              <p className="small" style={{ marginBottom: 8 }}>Cumulative metered energy across {customerMeters.length} customer meters. The summary API reports usage value and debit counts for the period, not period kWh.</p>
              <div className="provider-row">
                <span>Usage billed in period</span>
                <strong className="mono">{ngn(usage.usage_subunits)}</strong>
              </div>
              <div className="provider-row">
                <span>Usage debits</span>
                <strong className="mono">{(usage.debits ?? 0).toLocaleString('en-NG')}</strong>
              </div>
              <div className="provider-row">
                <span>Average debit</span>
                <strong className="mono">{usage.debits ? ngn(Math.round((usage.usage_subunits || 0) / usage.debits)) : 'n/a'}</strong>
              </div>
            </div>
            <div className="summary-card">
              <h3><Icon name="scale" size={17} /> Ledger reconciliation</h3>
              <p className="small" style={{ marginBottom: 10 }}>Checks that every wallet balance matches the double-entry ledger. Run it after adjustments or refunds.</p>
              <button type="button" className="btn btn-primary" disabled={busy === 'recon'} onClick={async () => {
                const result = await act('recon', () => post('/v1/reconciliation/run', {}), null)
                if (result) setRecon(result)
              }}>
                <Icon name="refresh" size={15} /> {busy === 'recon' ? 'Running...' : 'Run reconciliation'}
              </button>
              {recon && (
                <div className={'recon-state ' + (recon.mismatches ? 'bad' : 'ok')} style={{ marginTop: 12 }} role="status">
                  <Icon name={recon.mismatches ? 'alert' : 'check'} size={22} />
                  <div>
                    <strong>{recon.mismatches ? recon.mismatches + ' mismatch' + (recon.mismatches === 1 ? '' : 'es') + ' found' : 'Ledger balanced'}</strong>
                    <p className="small">Run #{recon.run_id} checked {recon.checked} account{recon.checked === 1 ? '' : 's'} with {recon.mismatches} mismatches.</p>
                  </div>
                </div>
              )}
              {recon?.details?.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <RecordTable items={recon.details} />
                </div>
              )}
            </div>
          </div>
        )}
      </Panel>

      <Notice status={status} />
      <div className="form-grid">
        <Panel title="Balance adjustments" sub="Manual credits and debits need approval">
          {adjustments.loading && !adjustments.data ? <Skeleton rows={4} /> : adjustments.error ? (
            <div className="panel-body">
              <p role="alert" className="error">{adjustments.error}</p>
              <button type="button" className="btn" onClick={adjustments.reload}><Icon name="refresh" size={15} /> Try again</button>
            </div>
          ) : !adjItems.length ? (
            <EmptyState icon="scale" title="No adjustments yet" copy="Manual balance corrections appear here for approval." />
          ) : (
            <>
              <RecordTable
                items={adjItems}
                columns={[
                  { key: 'customer_name', label: 'Customer', render: item => item.customer_name || ('Customer #' + item.customer_id) },
                  { key: 'amount_kobo', label: 'Amount', numeric: true, render: item => ngnKobo(item.amount_kobo) },
                  { key: 'reason', label: 'Reason' },
                  { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status || 'pending')}>{labelOf(item.status || 'pending')}</Pill> },
                  { key: 'created_at', label: 'Requested', render: item => when(item.created_at) },
                ]}
                actions={item => (!item.status || item.status === 'pending') && (
                  <>
                    <button type="button" className="btn btn-small" disabled={busy === 'adj-' + item.id} onClick={() => act('adj-' + item.id,
                      () => post('/v1/adjustments/' + encodeURIComponent(item.id) + '/approve', {}), 'Adjustment approved.')}>Approve</button>
                    <button type="button" className="btn btn-small" disabled={busy === 'adj-' + item.id} onClick={() => act('adj-' + item.id,
                      () => post('/v1/adjustments/' + encodeURIComponent(item.id) + '/reject', {}), 'Adjustment rejected.')}>Reject</button>
                  </>
                )} />
              <Pagination page={adjPage} total={adjustments.data?.total ?? adjItems.length} pageSize={20} onPage={setAdjPage} />
            </>
          )}
        </Panel>
        <div className="stack">
          <Panel title="Request adjustment" sub="Positive adds credit, negative removes it">
            <form className="panel-body" onSubmit={event => {
              event.preventDefault()
              const form = event.currentTarget
              const body = formBody(form)
              act('create-adjustment', () => post('/v1/adjustments', {
                customer_id: body.customer_id,
                amount_kobo: toKobo(body.amount_ngn),
                reason: body.reason,
                reference: body.reference || newReference('adjustment'),
              }).then(() => form.reset()), 'Adjustment requested.')
            }}>
              <IdSelect name="customer_id" label="Customer" items={customers} loading={customersFetch.loading} required allowBlank={false} />
              <Field label="Amount (NGN)" helper="Use a negative amount to debit the customer.">
                <input name="amount_ngn" type="number" step="0.01" required placeholder="500.00" />
              </Field>
              <Field label="Reason"><input name="reason" required placeholder="Why is this adjustment needed?" /></Field>
              <Field label="Reference" helper="Leave blank to generate one."><input name="reference" placeholder="Generated automatically" /></Field>
              <button type="submit" className="btn btn-primary" disabled={busy === 'create-adjustment'}>Request adjustment</button>
            </form>
          </Panel>
          <Panel title="Refund a payment" sub="Refund by the original payment reference">
            <form className="panel-body" onSubmit={event => {
              event.preventDefault()
              const form = event.currentTarget
              const body = formBody(form)
              act('refund', () => post('/v1/payments/' + encodeURIComponent(body.reference) + '/refund', { reason: body.reason })
                .then(() => form.reset()), 'Refund submitted.')
            }}>
              <Field label="Payment reference"><input name="reference" required placeholder="Reference from the payment" /></Field>
              <Field label="Reason"><input name="reason" required placeholder="Why is this payment being refunded?" /></Field>
              <button type="submit" className="btn btn-primary" disabled={busy === 'refund'}>Refund payment</button>
            </form>
          </Panel>
        </div>
      </div>
    </>
  )
}

const INTEGRATION_META = {
  paystack_checkout: { icon: 'cash', env: 'PAYSTACK_SECRET_KEY, PAYSTACK_PUBLIC_KEY', plain: 'Lets customers top up by card from their workspace.' },
  paystack_virtual_accounts: { icon: 'wallet', env: 'PAYSTACK_SECRET_KEY, PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED', plain: 'Gives each customer a bank account number for transfer top-ups.' },
  sms_termii: { icon: 'phone', env: 'TERMII_API_KEY, TERMII_SENDER_ID', plain: 'Sends SMS alerts for low balance and outages. In-app alerts already work.' },
  email_smtp: { icon: 'mail', env: 'SMTP_HOST, SMTP_FROM, SMTP_USERNAME, SMTP_PASSWORD', plain: 'Sends invite and password reset emails. Tokens can be shared manually until then.' },
  hardware_gateway: { icon: 'plug', env: 'MQTT_HOST, MQTT_USERNAME, MQTT_PASSWORD, DEVICE_KEY_ENCRYPTION_KEY', plain: 'Connects real meters and inverters. The demo tenant runs on simulator devices.' },
}

export function IntegrationsPage() {
  const features = useFeatures()
  const entries = features ? Object.values(features) : []
  return (
    <Panel title="Integrations" sub="External services switch on from server configuration, no code change needed">
      {!features ? <Skeleton rows={5} label="Loading integration status" /> : (
        <div className="integration-grid">
          {entries.map(feature => {
            const meta = INTEGRATION_META[feature.name] || { icon: 'plug', env: '', plain: '' }
            const state = feature.status === 'coming_soon'
              ? <Pill tone="accent" icon="clock">Coming soon</Pill>
              : feature.mode === 'test'
                ? <Pill tone="warn">Test mode</Pill>
                : <Pill tone="ok" icon="check">Available</Pill>
            return (
              <article className="integration-card" key={feature.name}>
                <h3><span className="integration-icon"><Icon name={meta.icon} size={19} /></span> {feature.label}</h3>
                <div>{state}</div>
                {meta.plain && <p>{meta.plain}</p>}
                <p>{feature.reason}</p>
                {meta.env && (
                  <div>
                    <p className="small" style={{ marginBottom: 5 }}>Switches on with these server settings:</p>
                    <div className="integration-env">{meta.env}</div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
      <div className="panel-body">
        <p>Agent cash vending, the wallet ledger, telemetry and in-app alerts work today.
          Coming soon items activate when their provider approval lands and the server
          environment is set. See the README for the exact variables.</p>
      </div>
    </Panel>
  )
}
