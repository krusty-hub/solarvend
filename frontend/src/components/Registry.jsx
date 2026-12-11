import React, { useState } from 'react'
import { itemsOf, patch, post, qs, upload, useFetch } from '../api'
import { formBody, newReference, toKobo } from '../utils'
import { IdSelect, Notice, Pagination, Panel, RecordTable, State, useNotice } from './common'

const PAGE_SIZE = 20

function useLookup(path) {
  const result = useFetch(path + qs({ page: 1, page_size: 100 }))
  return itemsOf(result.data)
}

function CreateForm({ title, sub, children, onSubmit, submitLabel }) {
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  return (
    <Panel title={title} sub={sub}>
      <form className="panel-body" onSubmit={async event => {
        event.preventDefault()
        const form = event.currentTarget
        setBusy(true)
        notice.clear()
        try {
          await onSubmit(form)
          notice.ok('Saved.')
          form.reset()
        } catch (err) {
          notice.fail(err)
        } finally {
          setBusy(false)
        }
      }}>
        {children}
        <Notice status={status} />
        <button className="primary" disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
      </form>
    </Panel>
  )
}

function ListPanel({ title, sub, path, columns, onSelect, selectedId, actions }) {
  const [page, setPage] = useState(1)
  const list = useFetch(path + qs({ page, page_size: PAGE_SIZE }))
  const items = itemsOf(list.data)
  return (
    <Panel title={title} sub={sub}>
      <State loading={list.loading} error={list.error} status={list.status} reload={list.reload}
        empty={!items.length} emptyText={'No ' + title.toLowerCase() + ' yet. Create the first one with the form.'}>
        <RecordTable items={items} columns={columns} onSelect={onSelect} selectedId={selectedId} actions={actions} />
        <Pagination page={page} total={list.data?.total ?? items.length} pageSize={PAGE_SIZE} onPage={setPage} />
      </State>
    </Panel>
  )
}

function ImportPanel({ kind, title }) {
  const [status, notice] = useNotice()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  return (
    <Panel title={title} sub="Upload a CSV file. Rows that fail are reported below and are not imported.">
      <form className="panel-body" onSubmit={async event => {
        event.preventDefault()
        const file = new FormData(event.currentTarget).get('file')
        if (!file || !file.size) { notice.fail('Choose a CSV file first.'); return }
        setBusy(true)
        notice.clear()
        setResult(null)
        try {
          const data = await upload('/v1/import/' + kind, file)
          setResult(data)
          notice.ok('Import finished: ' + (data?.imported ?? 0) + ' rows imported, ' + (data?.errors?.length ?? 0) + ' rows failed.')
        } catch (err) {
          notice.fail(err)
        } finally {
          setBusy(false)
        }
      }}>
        <label>CSV file
          <input name="file" type="file" accept=".csv,text/csv" required />
        </label>
        <Notice status={status} />
        <button className="primary" disabled={busy}>{busy ? 'Importing...' : 'Import ' + kind}</button>
      </form>
      {result?.errors?.length > 0 && (
        <>
          <p className="panel-body"><strong>Rows that failed</strong> | Fix these rows and import them again.</p>
          <RecordTable items={result.errors} columns={['row', 'error']} />
        </>
      )}
    </Panel>
  )
}

const TABS = ['Operators', 'Sites', 'Feeders', 'Customers', 'Meters', 'Agents', 'Import']

export function RegistryPage({ user }) {
  const [tab, setTab] = useState(user.role === 'platform_admin' ? 'Operators' : 'Sites')
  const [refreshKey, setRefreshKey] = useState(0)
  return <RegistryInner key={refreshKey} tab={tab} setTab={setTab} bump={() => setRefreshKey(count => count + 1)} />
}

function RegistryInner({ tab, setTab, bump }) {
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [selectedMeter, setSelectedMeter] = useState(null)

  const operators = useLookup('/v1/operators')
  const sites = useLookup('/v1/sites')
  const feeders = useLookup('/v1/feeders')
  const customers = useLookup('/v1/customers')
  const agents = useLookup('/v1/agents')

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Registry sections">
        {TABS.map(name => (
          <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>

      {tab === 'Operators' && (
        <div className="form-grid">
          <ListPanel title="Operators" sub="Platform level. Only platform admins can manage operators." path="/v1/operators" />
          <CreateForm title="Create operator" sub="Register a mini-grid operator" submitLabel="Create operator"
            onSubmit={form => post('/v1/operators', formBody(form)).then(bump)}>
            <label>Name<input name="name" required /></label>
            <label>Email<input name="email" type="email" /></label>
            <label>Phone<input name="phone" type="tel" /></label>
          </CreateForm>
        </div>
      )}

      {tab === 'Sites' && (
        <div className="form-grid">
          <ListPanel title="Sites" sub="Mini-grid sites" path="/v1/sites" />
          <CreateForm title="Create site" sub="Add a site under an operator" submitLabel="Create site"
            onSubmit={form => post('/v1/sites', formBody(form)).then(bump)}>
            <label>Name<input name="name" required /></label>
            <IdSelect name="operator_id" label="Operator" items={operators} />
            <label>Location<input name="location" placeholder="Town, state" /></label>
          </CreateForm>
        </div>
      )}

      {tab === 'Feeders' && (
        <div className="form-grid">
          <ListPanel title="Feeders" sub="Distribution feeders per site" path="/v1/feeders" />
          <CreateForm title="Create feeder" sub="Add a feeder to a site" submitLabel="Create feeder"
            onSubmit={form => post('/v1/feeders', formBody(form)).then(bump)}>
            <label>Name<input name="name" required /></label>
            <IdSelect name="site_id" label="Site" items={sites} required allowBlank={false} />
            <IdSelect name="operator_id" label="Operator" items={operators} />
          </CreateForm>
        </div>
      )}

      {tab === 'Customers' && (
        <div>
          <div className="form-grid">
            <ListPanel title="Customers" sub="Select a customer to edit" path="/v1/customers"
              onSelect={setSelectedCustomer} selectedId={selectedCustomer?.id} />
            <CreateForm title="Create customer" sub="Register a prepaid customer" submitLabel="Create customer"
              onSubmit={form => post('/v1/customers', formBody(form)).then(bump)}>
              <label>Name<input name="name" required /></label>
              <label>Email<input name="email" type="email" /></label>
              <label>Phone<input name="phone" type="tel" /></label>
              <IdSelect name="site_id" label="Site" items={sites} />
              <IdSelect name="operator_id" label="Operator" items={operators} />
              <label>Customer class
                <input name="customer_class" list="customer-classes" placeholder="residential" />
                <datalist id="customer-classes">
                  <option value="residential" /><option value="commercial" /><option value="industrial" /><option value="lifeline" />
                </datalist>
              </label>
              <label>Address<input name="address" /></label>
            </CreateForm>
          </div>
          {selectedCustomer && (
            <CreateForm key={selectedCustomer.id} title={'Edit customer #' + selectedCustomer.id} sub="Update customer details" submitLabel="Save customer"
              onSubmit={form => patch('/v1/customers/' + encodeURIComponent(selectedCustomer.id), formBody(form)).then(bump)}>
              <label>Name<input name="name" defaultValue={selectedCustomer.name || ''} /></label>
              <label>Email<input name="email" type="email" defaultValue={selectedCustomer.email || ''} /></label>
              <label>Phone<input name="phone" type="tel" defaultValue={selectedCustomer.phone || ''} /></label>
              <label>Customer class<input name="customer_class" defaultValue={selectedCustomer.customer_class || ''} /></label>
              <label>Address<input name="address" defaultValue={selectedCustomer.address || ''} /></label>
            </CreateForm>
          )}
        </div>
      )}

      {tab === 'Meters' && (
        <div>
          <div className="form-grid">
            <ListPanel title="Meters" sub="Select a meter to edit. Provisioning lives on the Meters page." path="/v1/meters"
              columns={['id', 'label', 'kind', 'status', 'site_id', 'feeder_id', 'customer_name', 'balance', 'online']}
              onSelect={setSelectedMeter} selectedId={selectedMeter?.id} />
            <CreateForm title="Create meter" sub="Register a meter, then provision it from the Meters page" submitLabel="Create meter"
              onSubmit={form => post('/v1/meters', formBody(form)).then(bump)}>
              <label>Label<input name="label" required placeholder="For example House 12" /></label>
              <label>Serial<input name="serial" placeholder="Manufacturer serial number" /></label>
              <label>Kind
                <select name="kind" defaultValue="customer">
                  <option value="customer">Customer</option>
                  <option value="feeder">Feeder</option>
                  <option value="site">Site</option>
                </select>
              </label>
              <IdSelect name="site_id" label="Site" items={sites} />
              <IdSelect name="feeder_id" label="Feeder" items={feeders} />
              <IdSelect name="customer_id" label="Customer" items={customers} />
            </CreateForm>
          </div>
          {selectedMeter && (
            <CreateForm key={selectedMeter.id} title={'Edit meter #' + selectedMeter.id} sub="Update label, kind or status" submitLabel="Save meter"
              onSubmit={form => patch('/v1/meters/' + encodeURIComponent(selectedMeter.id), formBody(form)).then(bump)}>
              <label>Label<input name="label" defaultValue={selectedMeter.label || ''} /></label>
              <label>Kind<input name="kind" defaultValue={selectedMeter.kind || ''} /></label>
              <label>Status<input name="status" defaultValue={selectedMeter.status || ''} /></label>
            </CreateForm>
          )}
        </div>
      )}

      {tab === 'Agents' && (
        <div className="form-grid">
          <ListPanel title="Agents" sub="Cash top-up agents and their float" path="/v1/agents" />
          <div className="stack">
            <CreateForm title="Create agent" sub="Register a sales agent" submitLabel="Create agent"
              onSubmit={form => post('/v1/agents', formBody(form, ['commission_bps'])).then(bump)}>
              <label>Name<input name="name" required /></label>
              <label>Email<input name="email" type="email" /></label>
              <label>Phone<input name="phone" type="tel" /></label>
              <label>Commission (basis points, 100 = 1%)
                <input name="commission_bps" type="number" min="0" max="10000" step="1" defaultValue="0" />
              </label>
              <IdSelect name="operator_id" label="Operator" items={operators} />
              <IdSelect name="site_id" label="Site" items={sites} />
            </CreateForm>
            <CreateForm title="Add agent float" sub="Credit an agent float balance so they can sell top-ups" submitLabel="Add float"
              onSubmit={form => {
                const body = formBody(form)
                return post('/v1/agents/' + encodeURIComponent(body.agent_id) + '/float', {
                  amount_kobo: toKobo(body.amount_ngn),
                  reference: body.reference || newReference('float'),
                }).then(bump)
              }}>
              <IdSelect name="agent_id" label="Agent" items={agents} required allowBlank={false} />
              <label>Amount (NGN)
                <input name="amount_ngn" type="number" min="1" step="0.01" required />
              </label>
              <label>Reference
                <input name="reference" placeholder="Leave blank to generate one" />
              </label>
            </CreateForm>
          </div>
        </div>
      )}

      {tab === 'Import' && (
        <div className="form-grid">
          <ImportPanel kind="customers" title="Import customers" />
          <ImportPanel kind="meters" title="Import meters" />
        </div>
      )}
    </>
  )
}
