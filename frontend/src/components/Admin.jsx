import React, { useState } from 'react'
import { featureOf, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { ALL_ROLES, formBody, newReference, roleLabel, toKobo } from '../utils'
import { ComingSoon, IdSelect, KeyValues, Notice, Pagination, Panel, RecordTable, State, useNotice } from './common'

const NUMERIC_TARIFF = ['standard_rate', 'lifeline_rate', 'lifeline_wh_per_day', 'daily_charge_kobo',
  'peak_rate', 'peak_start_hour', 'peak_end_hour', 'grace_kobo', 'low_balance_kobo',
  'friendly_start_hour', 'friendly_end_hour']

export function TariffsPage() {
  const [page, setPage] = useState(1)
  const pageSize = 20
  const list = useFetch('/v1/tariffs' + qs({ page, page_size: pageSize }))
  const items = itemsOf(list.data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)

  return (
    <div className="form-grid">
      <Panel title="Tariff plans" sub="Rates are subunits per kWh (100,000 subunits = NGN 1). Charges named _kobo are in kobo.">
        <State loading={list.loading} error={list.error} status={list.status} reload={list.reload}
          empty={!items.length} emptyText="No tariff plans yet. Create the first plan with the form.">
          <RecordTable items={items} />
          <Pagination page={page} total={list.data?.total ?? items.length} pageSize={pageSize} onPage={setPage} />
        </State>
      </Panel>
      <Panel title="Create tariff plan" sub="The plan applies from its effective date">
        <form className="panel-body" onSubmit={async event => {
          event.preventDefault()
          const form = event.currentTarget
          const body = formBody(form, NUMERIC_TARIFF)
          if (body.effective_from) body.effective_from = new Date(body.effective_from).toISOString()
          setBusy(true)
          notice.clear()
          try {
            await post('/v1/tariffs', body)
            notice.ok('Tariff plan created.')
            form.reset()
            list.reload()
          } catch (err) {
            notice.fail(err)
          } finally {
            setBusy(false)
          }
        }}>
          <label>Customer class
            <input name="customer_class" list="tariff-classes" required placeholder="residential" />
            <datalist id="tariff-classes">
              <option value="residential" /><option value="commercial" /><option value="industrial" /><option value="lifeline" />
            </datalist>
          </label>
          <label>Standard rate (subunits per kWh)
            <input name="standard_rate" type="number" min="0" step="1" required />
          </label>
          <label>Lifeline rate (subunits per kWh)
            <input name="lifeline_rate" type="number" min="0" step="1" />
          </label>
          <label>Lifeline allowance (Wh per day)
            <input name="lifeline_wh_per_day" type="number" min="0" step="1" />
          </label>
          <label>Daily charge (kobo)
            <input name="daily_charge_kobo" type="number" min="0" step="1" />
          </label>
          <label>Peak rate (subunits per kWh)
            <input name="peak_rate" type="number" min="0" step="1" />
          </label>
          <div className="field-row">
            <label>Peak starts (hour, 0 to 23)
              <input name="peak_start_hour" type="number" min="0" max="23" step="1" />
            </label>
            <label>Peak ends (hour, 0 to 23)
              <input name="peak_end_hour" type="number" min="0" max="23" step="1" />
            </label>
          </div>
          <label>Effective from
            <input name="effective_from" type="datetime-local" />
          </label>
          <label>Grace credit (kobo)
            <input name="grace_kobo" type="number" min="0" step="1" />
          </label>
          <label>Low balance warning (kobo)
            <input name="low_balance_kobo" type="number" min="0" step="1" />
          </label>
          <div className="field-row">
            <label>Friendly hours start (hour, 0 to 23)
              <input name="friendly_start_hour" type="number" min="0" max="23" step="1" />
            </label>
            <label>Friendly hours end (hour, 0 to 23)
              <input name="friendly_end_hour" type="number" min="0" max="23" step="1" />
            </label>
          </div>
          <p>Friendly hours keep supply on overnight even at zero balance, if the backend applies them.</p>
          <Notice status={status} />
          <button className="primary" disabled={busy}>{busy ? 'Saving...' : 'Create tariff plan'}</button>
        </form>
      </Panel>
    </div>
  )
}

export function UsersPage() {
  const features = useFeatures()
  const operators = itemsOf(useFetch('/v1/operators' + qs({ page: 1, page_size: 100 })).data)
  const customers = itemsOf(useFetch('/v1/customers' + qs({ page: 1, page_size: 100 })).data)
  const agents = itemsOf(useFetch('/v1/agents' + qs({ page: 1, page_size: 100 })).data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState(null)
  const [copied, setCopied] = useState('')

  return (
    <div className="form-grid">
      <Panel title="Invite a user" sub="The invite token is shown here once. Send it to the person through a channel you trust.">
        <div className="panel-body">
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
          } catch (err) {
            notice.fail(err)
          } finally {
            setBusy(false)
          }
        }}>
          <label>Email<input name="email" type="email" required /></label>
          <label>Name<input name="name" required /></label>
          <label>Role
            <select name="role" required defaultValue="operator_admin">
              {ALL_ROLES.map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
            </select>
          </label>
          <IdSelect name="operator_id" label="Operator (staff and agents)" items={operators} />
          <IdSelect name="customer_id" label="Customer (customer role)" items={customers} />
          <IdSelect name="agent_id" label="Agent (agent role)" items={agents} />
          <Notice status={status} />
          <button className="primary" disabled={busy}>{busy ? 'Creating...' : 'Create invite'}</button>
        </form>
        {invite?.invite_token && (
          <div className="panel-body">
            <p className="error" role="alert">Copy this invite token now. It is shown only once{invite.expires_at ? ' and expires ' + new Date(invite.expires_at).toLocaleString() : ''}.</p>
            <div className="secret">
              <code>{invite.invite_token}</code>
              <button type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(invite.invite_token); setCopied('Invite token copied.') }
                catch { setCopied('Copy failed. Select the token and copy it manually.') }
              }}>Copy</button>
            </div>
            {copied && <p role="status">{copied}</p>}
            <p>The person accepts it on the sign-in page under "Accept an invite", or through a link like <code>?invite_token=TOKEN</code>.</p>
          </div>
        )}
      </Panel>
      <Panel title="How access works" sub="Roles decide which workspace a user sees">
        <div className="panel-body stack">
          <p>Platform admins, operator admins, accountants and technicians see the operations workspace. Agents see the agent workspace. Customers see their own meter, balance and statement.</p>
          <p>There is no user list endpoint in the API yet, so existing users cannot be listed here. Invites are the way to add people.</p>
        </div>
      </Panel>
    </div>
  )
}

export function ReportsPage() {
  const [range, setRange] = useState({ from: '', to: '' })
  const summary = useFetch('/v1/reports/summary' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
  }))
  const [adjPage, setAdjPage] = useState(1)
  const adjustments = useFetch('/v1/adjustments' + qs({ page: adjPage, page_size: 20 }))
  const customers = itemsOf(useFetch('/v1/customers' + qs({ page: 1, page_size: 100 })).data)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')

  async function act(label, action, success) {
    setBusy(label)
    notice.clear()
    try {
      await action()
      notice.ok(success)
      adjustments.reload()
      summary.reload()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy('')
    }
  }

  const exportHref = '/api/v1/reports/export.csv' + qs({
    from: range.from ? new Date(range.from).toISOString() : '',
    to: range.to ? new Date(range.to).toISOString() : '',
  })

  return (
    <>
      <Panel title="Sales summary" sub="Totals for the selected period">
        <form className="panel-body inline-form" onSubmit={event => {
          event.preventDefault()
          const values = Object.fromEntries(new FormData(event.currentTarget))
          setRange({ from: values.from, to: values.to })
        }}>
          <label>From<input name="from" type="datetime-local" defaultValue={range.from} /></label>
          <label>To<input name="to" type="datetime-local" defaultValue={range.to} /></label>
          <button>Apply range</button>
          <a className="button-link" href={exportHref}>Download CSV export</a>
        </form>
        <State loading={summary.loading} error={summary.error} status={summary.status} reload={summary.reload}
          empty={!summary.data || !Object.keys(summary.data).length} emptyText="No summary data for this period.">
          <div className="panel-body"><KeyValues record={summary.data} /></div>
        </State>
      </Panel>

      <Notice status={status} />
      <div className="form-grid">
        <Panel title="Balance adjustments" sub="Manual credits and debits need approval">
          <State loading={adjustments.loading} error={adjustments.error} status={adjustments.status} reload={adjustments.reload}
            empty={!itemsOf(adjustments.data).length} emptyText="No adjustments yet.">
            <RecordTable items={itemsOf(adjustments.data)}
              actions={item => (!item.status || item.status === 'pending') && (
                <>
                  <button disabled={busy === 'adj-' + item.id} onClick={() => act('adj-' + item.id,
                    () => post('/v1/adjustments/' + encodeURIComponent(item.id) + '/approve', {}), 'Adjustment approved.')}>Approve</button>
                  <button disabled={busy === 'adj-' + item.id} onClick={() => act('adj-' + item.id,
                    () => post('/v1/adjustments/' + encodeURIComponent(item.id) + '/reject', {}), 'Adjustment rejected.')}>Reject</button>
                </>
              )} />
            <Pagination page={adjPage} total={adjustments.data?.total ?? itemsOf(adjustments.data).length} pageSize={20} onPage={setAdjPage} />
          </State>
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
              <IdSelect name="customer_id" label="Customer" items={customers} required allowBlank={false} />
              <label>Amount (NGN, negative to debit)
                <input name="amount_ngn" type="number" step="0.01" required />
              </label>
              <label>Reason<input name="reason" required /></label>
              <label>Reference<input name="reference" placeholder="Leave blank to generate one" /></label>
              <button className="primary" disabled={busy === 'create-adjustment'}>Request adjustment</button>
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
              <label>Payment reference<input name="reference" required /></label>
              <label>Reason<input name="reason" required /></label>
              <button className="primary" disabled={busy === 'refund'}>Refund payment</button>
            </form>
          </Panel>
        </div>
      </div>
    </>
  )
}


export function IntegrationsPage() {
  const features = useFeatures()
  const entries = features ? Object.values(features) : []
  return (
    <Panel title="Integrations" sub="External services switch on from server configuration, no code change needed">
      {!features ? <p className="empty" role="status">Loading integration status...</p> : (
        <ul className="integration-list">
          {entries.map(feature => (
            <li key={feature.name}>
              <strong>{feature.label}</strong>
              {feature.status === 'coming_soon'
                ? <span className="coming-soon-badge">Coming soon</span>
                : feature.mode === 'test'
                  ? <span className="coming-soon-badge test">Test mode</span>
                  : <span className="coming-soon-badge available">Available</span>}
              <p>{feature.reason}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="panel-body">
        <p>Agent cash vending, the wallet ledger, telemetry and in-app alerts work today.
          Coming soon items activate when their provider approval lands and the server
          environment is set. See the README for the exact variables.</p>
      </div>
    </Panel>
  )
}
