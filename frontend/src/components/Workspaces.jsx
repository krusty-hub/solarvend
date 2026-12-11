import React, { useRef, useState } from 'react'
import { featureOf, isComingSoon, itemsOf, post, qs, useFeatures, useFetch } from '../api'
import { formBody, newReference, ngn, ngnKobo, recordName, seen, toKobo, volt } from '../utils'
import { ComingSoon, KeyValues, Notice, Pagination, Panel, RecordTable, State, Stats, useNotice } from './common'
import { Signal } from './Wordmark'

function checkoutUrl(result) {
  if (!result?.checkout) return null
  if (typeof result.checkout === 'string') return result.checkout
  return result.checkout.url || result.checkout.authorization_url || result.checkout.link || null
}

export function CustomerWorkspace({ user }) {
  const workspace = useFetch('/v1/me/workspace')
  const [page, setPage] = useState(1)
  const statement = useFetch('/v1/me/statement' + qs({ page, page_size: 20 }))
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState('')
  const pending = useRef(null)
  const data = workspace.data
  const features = useFeatures()
  const checkoutSoon = isComingSoon(features, 'paystack_checkout') && !data?.is_demo
  const virtualSoon = isComingSoon(features, 'paystack_virtual_accounts')
  const virtual = data?.virtual_account
  const hasVirtual = Boolean(virtual?.account_number)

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
      notice.ok(result?.credited ? 'Credit added to your meter.' : 'Top-up submitted. Your balance will update once payment is confirmed.')
      workspace.reload()
      statement.reload()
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

  if (workspace.loading || workspace.error) {
    return <Panel title="My account"><State loading={workspace.loading} error={workspace.error} status={workspace.status} reload={workspace.reload} /></Panel>
  }

  const meters = data.meters || []
  return (
    <>
      <Stats entries={[
        ['Available credit', ngn(data.balance), 'Prepaid balance across your account'],
        ['Meters', meters.length, meters.filter(meter => meter.online).length + ' online right now'],
        ['Payment mode',
          data.is_demo ? 'Demo' : checkoutSoon ? 'Coming soon' : data.payment_mode || 'Not set',
          data.is_demo ? 'Demo tenant top-ups, no real money' : 'How top-ups are processed'],
      ]} />
      <Notice status={status} />
      <div className="form-grid">
        <div className="stack">
          <Panel title="My meters" sub="Supply and balance per meter">
            {meters.length ? (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Meter</th><th>Status</th><th>Balance</th><th>Supply</th><th>Voltage</th><th>Last seen</th></tr></thead>
                  <tbody>
                    {meters.map(meter => (
                      <tr key={meter.id}>
                        <td><span className="numeric">#{meter.id}</span> {meter.label || ''}</td>
                        <td><Signal online={meter.online} /></td>
                        <td className="numeric">{ngn(meter.balance)}</td>
                        <td>{meter.desired_on ? 'On' : 'Off'}{meter.relay_confirmed ? '' : ' (unconfirmed)'}</td>
                        <td className="numeric">{volt(meter.voltage_mv)}</td>
                        <td className="numeric">{seen(meter.last_seen)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="empty">No meter is assigned to your account yet. Contact your operator to get connected.</p>}
          </Panel>
          <Panel title="Account details">
            <div className="panel-body"><KeyValues record={data.customer} /></div>
          </Panel>
        </div>
        <div className="stack">
          <Panel title="Top up" sub="Add prepaid credit to your account">
            <form className="panel-body" onSubmit={topup}>
              {!data.is_demo && <ComingSoon feature={featureOf(features, 'paystack_checkout')} />}
              {data.is_demo && <p>Demo tenant: top-ups add test credit instantly, no real money moves.</p>}
              <label>Amount (NGN)
                <input name="amount" type="number" min="1" step="0.01" defaultValue="1000" required disabled={checkoutSoon} />
              </label>
              <label>Email
                <input name="email" type="email" defaultValue={user.email || ''} required disabled={checkoutSoon} />
              </label>
              <button className="primary" disabled={busy === 'topup' || checkoutSoon}>
                {checkoutSoon ? 'Coming soon' : busy === 'topup' ? 'Processing...' : 'Continue to payment'}
              </button>
              {checkoutSoon && <p>An agent can still sell you a cash top-up.</p>}
            </form>
          </Panel>
          <Panel title="Pay by bank transfer" sub="Virtual account for direct transfers">
            <div className="panel-body stack">
              {hasVirtual ? (
                <>
                  <KeyValues record={virtual} keys={['account_number', 'bank_name', 'status']} />
                  <p>Transfer to this account and your credit is added automatically. Use only this account number.</p>
                </>
              ) : (
                <>
                  <ComingSoon feature={featureOf(features, 'paystack_virtual_accounts')} />
                  <p>{virtualSoon
                    ? 'Bank transfer top-up switches on once virtual accounts are enabled. Until then, top up through an agent.'
                    : 'No virtual account has been issued for your account yet. Request one below.'}</p>
                  <button disabled={busy === 'virtual' || virtualSoon} onClick={requestVirtual}>
                    {virtualSoon ? 'Coming soon' : busy === 'virtual' ? 'Requesting...' : 'Request a virtual account'}
                  </button>
                </>
              )}
            </div>
          </Panel>
        </div>
      </div>
      <Panel title="Statement" sub="Top-ups, usage and adjustments">
        <State loading={statement.loading} error={statement.error} status={statement.status} reload={statement.reload}
          empty={!itemsOf(statement.data).length} emptyText="No transactions yet.">
          <RecordTable items={itemsOf(statement.data)} columns={['reference', 'kind', 'amount', 'balance', 'recorded_at']} />
          <Pagination page={page} total={statement.data?.total ?? itemsOf(statement.data).length} pageSize={20} onPage={setPage} />
        </State>
      </Panel>
    </>
  )
}

export function AgentWorkspace() {
  const workspace = useFetch('/v1/agent/workspace')
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState(false)
  const customers = useFetch(searched ? '/v1/agent/customers' + qs({ q: query }) : null)
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const pending = useRef(null)
  const data = workspace.data

  async function topup(event) {
    event.preventDefault()
    const body = formBody(event.currentTarget)
    const amount_kobo = toKobo(body.amount_ngn)
    const target = body.target_type === 'meter' ? { meter_id: body.target_id } : { customer_id: body.target_id }
    const key = JSON.stringify({ ...target, amount_kobo })
    if (pending.current?.key !== key) pending.current = { key, reference: newReference('agent-topup') }
    setBusy(true)
    notice.clear()
    try {
      const result = await post('/v1/agent/topup', { ...target, amount_kobo, reference: pending.current.reference })
      pending.current = null
      notice.ok(result?.credited
        ? 'Top-up credited. New customer balance: ' + ngn(result.balance) + '.'
        : 'Top-up submitted.')
      workspace.reload()
    } catch (err) {
      notice.fail(err)
    } finally {
      setBusy(false)
    }
  }

  if (workspace.loading || workspace.error) {
    return <Panel title="Agent workspace"><State loading={workspace.loading} error={workspace.error} status={workspace.status} reload={workspace.reload} /></Panel>
  }

  return (
    <>
      <Stats entries={[
        ['Float balance', ngn(data.float_balance), 'Available to sell top-ups'],
        ['Commission balance', ngn(data.commission_balance), 'Earned and not yet paid out'],
        ['Sales today', ngnKobo(data.today?.sales_kobo), (data.today?.count ?? 0) + ' top-ups today'],
        ['Commission today', ngnKobo(data.today?.commission_kobo), 'Earned today'],
      ]} />
      <Notice status={status} />
      <div className="form-grid">
        <Panel title="Sell a top-up" sub="Credit a customer from your float">
          <form className="panel-body" onSubmit={topup}>
            <label>Credit by
              <select name="target_type" defaultValue="customer">
                <option value="customer">Customer ID</option>
                <option value="meter">Meter ID</option>
              </select>
            </label>
            <label>Customer or meter ID
              <input name="target_id" required placeholder="Enter the ID, or pick from search results" />
            </label>
            <label>Amount (NGN)
              <input name="amount_ngn" type="number" min="1" step="0.01" required />
            </label>
            <button className="primary" disabled={busy}>{busy ? 'Processing...' : 'Credit customer'}</button>
          </form>
        </Panel>
        <div className="stack">
          <Panel title="Find a customer" sub="Search by name, phone or meter">
            <form className="panel-body inline-form" onSubmit={event => {
              event.preventDefault()
              setQuery(new FormData(event.currentTarget).get('q').trim())
              setSearched(true)
            }}>
              <label>Search
                <input name="q" placeholder="Name, phone, meter..." />
              </label>
              <button>Search</button>
            </form>
            {searched && (
              <State loading={customers.loading} error={customers.error} status={customers.status} reload={customers.reload}
                empty={!itemsOf(customers.data).length} emptyText="No customers match that search.">
                <RecordTable items={itemsOf(customers.data)} />
              </State>
            )}
          </Panel>
          <Panel title="Agent details">
            <div className="panel-body">
              <p><strong>{recordName(data.agent)}</strong></p>
              <KeyValues record={data.agent} />
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}
