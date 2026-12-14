import React, { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { itemsOf, patch, post, qs, upload, useFetch } from '../api'
import { bpsToPercent, formBody, kindLabel, memberSince, newReference, ngn, toKobo } from '../utils'
import { EmptyState, Field, IdSelect, Notice, Pagination, Panel, Pill, RecordTable, SearchInput, SelectField, Skeleton, statusPill, useNotice } from './common'
import { Icon } from './Icon'
import { Signal } from './Wordmark'

const PAGE_SIZE = 15
const CUSTOMER_CLASSES = ['household', 'residential', 'commercial', 'industrial', 'lifeline']

function useLookup(path, enabled = true, refreshKey = 0) {
  const result = useFetch(enabled ? path + qs({ page: 1, page_size: 100, _r: refreshKey || undefined }) : null)
  return { items: itemsOf(result.data), total: result.data?.total ?? itemsOf(result.data).length, loading: result.loading || !enabled, error: result.error, data: result.data }
}

function CreateForm({ title, sub, children, onSubmit, submitLabel, icon }) {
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
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {icon && <Icon name={icon} size={15} />} {busy ? 'Saving...' : submitLabel}
        </button>
      </form>
    </Panel>
  )
}

function ListPanel({ title, sub, items, total, loading, error, reload, columns, onSelect, selectedId, actions, searchable = true, emptyCopy }) {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(item => JSON.stringify(item).toLowerCase().includes(q))
  }, [items, query])
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  return (
    <Panel title={title} sub={sub} actions={searchable && items.length > 6 ? (
      <SearchInput label={'Search ' + title.toLowerCase()} placeholder={'Search ' + title.toLowerCase() + '...'} value={query} onChange={e => { setQuery(e.target.value); setPage(1) }} />
    ) : null}>
      {loading && !items.length ? <Skeleton rows={6} /> : error ? (
        <div className="panel-body">
          <p role="alert" className="error">{error}</p>
          {reload && <button type="button" className="btn" onClick={reload}><Icon name="refresh" size={15} /> Try again</button>}
        </div>
      ) : !filtered.length ? (
        <EmptyState
          icon="registry"
          title={query ? 'No matches' : 'No ' + title.toLowerCase() + ' yet'}
          copy={query ? 'Nothing matches that search. Try a different name or clear the search.' : emptyCopy || 'Create the first one with the form beside this list.'}
        />
      ) : (
        <>
          <RecordTable items={paged} columns={columns} onSelect={onSelect} selectedId={selectedId} actions={actions} />
          <Pagination page={page} total={filtered.length} pageSize={PAGE_SIZE} onPage={setPage} />
        </>
      )}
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
        <div className="dropzone">
          <Icon name="upload" size={28} />
          <p>Choose a CSV file with one {kind === 'customers' ? 'customer' : 'meter'} per row.</p>
          <input name="file" type="file" accept=".csv,text/csv" required aria-label="CSV file" />
        </div>
        <Notice status={status} />
        <button type="submit" className="btn btn-primary" disabled={busy} style={{ marginTop: 12 }}>
          <Icon name="download" size={15} /> {busy ? 'Importing...' : 'Import ' + kind}
        </button>
      </form>
      {result && (
        <div className="panel-body" style={{ paddingTop: 0 }}>
          <div className="chips">
            <Pill tone="ok" icon="check">{result.imported ?? 0} imported</Pill>
            <Pill tone={(result.errors?.length || 0) ? 'bad' : 'muted'} icon="alert">{result.errors?.length ?? 0} failed</Pill>
          </div>
        </div>
      )}
      {result?.errors?.length > 0 && (
        <>
          <p className="panel-body" style={{ paddingBottom: 0 }}><strong>Rows that failed</strong> | Fix these rows and import them again.</p>
          <RecordTable items={result.errors} columns={[{ key: 'row', label: 'Row', numeric: true }, { key: 'error', label: 'Problem' }]} />
        </>
      )}
    </Panel>
  )
}

const TABS = ['Operators', 'Sites', 'Feeders', 'Customers', 'Meters', 'Agents', 'Import']
const TAB_ICONS = { Operators: 'shield', Sites: 'home', Feeders: 'feeder', Customers: 'users', Meters: 'meter', Agents: 'cash', Import: 'upload' }

export function RegistryPage({ user }) {
  const [tab, setTab] = useState(user.role === 'platform_admin' ? 'Operators' : 'Sites')
  const [refreshKey, setRefreshKey] = useState(0)
  return <RegistryInner refreshKey={refreshKey} tab={tab} setTab={setTab} bump={() => setRefreshKey(count => count + 1)} />
}

function RegistryInner({ tab, setTab, bump, refreshKey }) {
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [selectedMeter, setSelectedMeter] = useState(null)
  const [commissionPct, setCommissionPct] = useState('2')

  // Lookups load in sequence, not as one parallel burst.
  const operators = useLookup('/v1/operators', true, refreshKey)
  const sites = useLookup('/v1/sites', Boolean(operators.data) || Boolean(operators.error), refreshKey)
  const feeders = useLookup('/v1/feeders', Boolean(sites.data) || Boolean(sites.error), refreshKey)
  const customers = useLookup('/v1/customers', Boolean(feeders.data) || Boolean(feeders.error), refreshKey)
  const agents = useLookup('/v1/agents', Boolean(customers.data) || Boolean(customers.error), refreshKey)
  const metersA = useLookup('/v1/meters', Boolean(agents.data) || Boolean(agents.error), refreshKey)
  const metersB = useFetch(metersA.data ? '/v1/meters' + qs({ page: 2, page_size: 100, _r: refreshKey || undefined }) : null)
  const meters = useMemo(() => [...metersA.items, ...itemsOf(metersB.data)], [metersA.items, metersB.data])
  const metersTotal = metersA.total

  const siteName = id => sites.items.find(s => String(s.id) === String(id))?.name || (id != null ? 'Site #' + id : 'Not set')
  const operatorName = id => operators.items.find(o => String(o.id) === String(id))?.name || (id != null ? 'Operator #' + id : 'Not set')
  const feederName = id => feeders.items.find(f => String(f.id) === String(id))?.name || (id != null ? 'Feeder #' + id : 'Not set')

  const counts = {
    Operators: operators.total, Sites: sites.total, Feeders: feeders.total,
    Customers: customers.total, Meters: metersTotal, Agents: agents.total, Import: null,
  }

  const classSelect = (defaultValue = 'household') => (
    <SelectField label="Customer class" name="customer_class" defaultValue={defaultValue} helper="The class decides which tariff plan prices this customer.">
      {CUSTOMER_CLASSES.map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
    </SelectField>
  )

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Registry sections">
        {TABS.map(name => (
          <button key={name} type="button" role="tab" className="tab-btn" aria-selected={tab === name} onClick={() => setTab(name)}>
            <Icon name={TAB_ICONS[name]} size={16} />
            {name}
            {counts[name] != null && <span className="chip-count">{counts[name]}</span>}
          </button>
        ))}
      </div>

      {tab === 'Operators' && (
        <div className="form-grid">
          <ListPanel title="Operators" sub="Platform level. Only platform admins can manage operators."
            items={operators.items} loading={operators.loading} total={operators.total} loading={operators.loading} error={operators.error}
            columns={[
              { key: 'name', label: 'Operator' },
              { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status)}>{item.status || 'Unknown'}</Pill> },
              { key: 'is_demo', label: 'Type', render: item => (item.is_demo ? 'Demo tenant' : 'Live tenant') },
              { key: 'created_at', label: 'Created', render: item => memberSince(item.created_at) },
            ]} />
          <CreateForm title="Create operator" sub="Register a mini-grid operator" submitLabel="Create operator" icon="plus"
            onSubmit={form => post('/v1/operators', formBody(form)).then(bump)}>
            <Field label="Name"><input name="name" required placeholder="For example Sunrise Mini-Grids" /></Field>
            <Field label="Email"><input name="email" type="email" placeholder="ops@example.com" /></Field>
            <Field label="Phone"><input name="phone" type="tel" placeholder="0803 000 0000" /></Field>
          </CreateForm>
        </div>
      )}

      {tab === 'Sites' && (
        <div className="form-grid">
          <ListPanel title="Sites" sub="Mini-grid sites"
            items={sites.items} loading={sites.loading} total={sites.total} loading={sites.loading} error={sites.error}
            columns={[
              { key: 'name', label: 'Site' },
              { key: 'operator_id', label: 'Operator', render: item => operatorName(item.operator_id) },
              { key: 'timezone', label: 'Timezone', render: item => item.timezone || 'Africa/Lagos' },
              { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status)}>{item.status || 'Unknown'}</Pill> },
              { key: 'created_at', label: 'Created', render: item => memberSince(item.created_at) },
            ]} />
          <CreateForm title="Create site" sub="Add a site under an operator" submitLabel="Create site" icon="plus"
            onSubmit={form => post('/v1/sites', formBody(form)).then(bump)}>
            <Field label="Name"><input name="name" required placeholder="For example Demo Site" /></Field>
            <IdSelect name="operator_id" label="Operator" items={operators.items} loading={operators.loading} helper="The operator that runs this site." />
            <Field label="Location"><input name="location" placeholder="Town, state" /></Field>
          </CreateForm>
        </div>
      )}

      {tab === 'Feeders' && (
        <div className="form-grid">
          <ListPanel title="Feeders" sub="Distribution feeders per site"
            items={feeders.items} loading={feeders.loading} total={feeders.total} loading={feeders.loading} error={feeders.error}
            columns={[
              { key: 'name', label: 'Feeder' },
              { key: 'site_id', label: 'Site', render: item => siteName(item.site_id) },
              { key: 'feeder_meter_id', label: 'Feeder meter', render: item => <span className="mono">{item.feeder_meter_id || 'Not set'}</span> },
              { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status)}>{item.status || 'Unknown'}</Pill> },
            ]} />
          <CreateForm title="Create feeder" sub="Add a feeder to a site" submitLabel="Create feeder" icon="plus"
            onSubmit={form => post('/v1/feeders', formBody(form)).then(bump)}>
            <Field label="Name"><input name="name" required placeholder="For example Market Road" /></Field>
            <IdSelect name="site_id" label="Site" items={sites.items} loading={sites.loading} required allowBlank={false} />
            <IdSelect name="operator_id" label="Operator" items={operators.items} loading={operators.loading} />
          </CreateForm>
        </div>
      )}

      {tab === 'Customers' && (
        <div>
          <div className="form-grid">
            <ListPanel title="Customers" sub="Select a customer to edit"
              items={customers.items} loading={customers.loading} total={customers.total} loading={customers.loading} error={customers.error}
              onSelect={setSelectedCustomer} selectedId={selectedCustomer?.id}
              columns={[
                { key: 'name', label: 'Customer' },
                { key: 'phone', label: 'Phone', render: item => <span className="mono">{item.phone || 'Not set'}</span> },
                { key: 'customer_class', label: 'Class', render: item => <Pill tone="brand">{item.customer_class || 'Not set'}</Pill> },
                { key: 'site_id', label: 'Site', render: item => siteName(item.site_id) },
                { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status)}>{item.status || 'Unknown'}</Pill> },
              ]} />
            <CreateForm title="Create customer" sub="Register a prepaid customer" submitLabel="Create customer" icon="plus"
              onSubmit={form => post('/v1/customers', formBody(form)).then(bump)}>
              <Field label="Name"><input name="name" required placeholder="Customer full name" /></Field>
              <Field label="Email"><input name="email" type="email" placeholder="customer@example.com" /></Field>
              <Field label="Phone"><input name="phone" type="tel" placeholder="0803 000 0000" /></Field>
              <IdSelect name="site_id" label="Site" items={sites.items} loading={sites.loading} />
              <IdSelect name="operator_id" label="Operator" items={operators.items} loading={operators.loading} />
              {classSelect()}
              <Field label="Address"><input name="address" placeholder="House and street" /></Field>
            </CreateForm>
          </div>
          <AnimatePresence initial={false}>
          {selectedCustomer && (
            <motion.div key={'edit-customer-' + selectedCustomer.id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 27 }} style={{ overflow: 'hidden' }}>
            <CreateForm key={selectedCustomer.id} title={'Edit ' + selectedCustomer.name} sub="Update customer details" submitLabel="Save customer"
              onSubmit={form => patch('/v1/customers/' + encodeURIComponent(selectedCustomer.id), formBody(form)).then(bump)}>
              <Field label="Name"><input name="name" defaultValue={selectedCustomer.name || ''} /></Field>
              <Field label="Email"><input name="email" type="email" defaultValue={selectedCustomer.email || ''} /></Field>
              <Field label="Phone"><input name="phone" type="tel" defaultValue={selectedCustomer.phone || ''} /></Field>
              {classSelect(selectedCustomer.customer_class || 'household')}
              <Field label="Address"><input name="address" defaultValue={selectedCustomer.address || ''} /></Field>
            </CreateForm>
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      )}

      {tab === 'Meters' && (
        <div>
          <div className="form-grid">
            <ListPanel title="Meters" sub="Select a meter to edit. Provisioning lives on the Meters page."
              items={meters} total={metersTotal} loading={metersA.loading} error={metersA.error}
              onSelect={setSelectedMeter} selectedId={selectedMeter?.id}
              columns={[
                { key: 'id', label: 'Meter', render: item => <span className="mono">{item.id}</span> },
                { key: 'label', label: 'Label' },
                { key: 'kind', label: 'Kind', render: item => <Pill tone={item.kind === 'feeder' ? 'accent' : 'brand'}>{kindLabel(item.kind)}</Pill> },
                { key: 'site_id', label: 'Site', render: item => siteName(item.site_id) },
                { key: 'feeder_id', label: 'Feeder', render: item => feederName(item.feeder_id) },
                { key: 'customer_name', label: 'Customer', render: item => item.customer_name || <span className="muted">Unassigned</span> },
                { key: 'balance', label: 'Balance', numeric: true, render: item => (item.kind === 'feeder' ? <span className="dash-cell">n/a (feeder)</span> : ngn(item.balance)) },
                { key: 'online', label: 'Connection', render: item => <Signal online={item.online} /> },
              ]} />
            <CreateForm title="Create meter" sub="Register a meter, then provision it from the Meters page" submitLabel="Create meter" icon="plus"
              onSubmit={form => post('/v1/meters', formBody(form)).then(bump)}>
              <Field label="Label"><input name="label" required placeholder="For example House 12" /></Field>
              <Field label="Serial" helper="Manufacturer serial number, if printed on the meter."><input name="serial" placeholder="Serial number" /></Field>
              <SelectField label="Kind" name="kind" defaultValue="customer">
                <option value="customer">Customer meter</option>
                <option value="feeder">Feeder meter</option>
                <option value="site">Site meter</option>
              </SelectField>
              <IdSelect name="site_id" label="Site" items={sites.items} loading={sites.loading} />
              <IdSelect name="feeder_id" label="Feeder" items={feeders.items} loading={feeders.loading} />
              <IdSelect name="customer_id" label="Customer" items={customers.items} loading={customers.loading} />
            </CreateForm>
          </div>
          <AnimatePresence initial={false}>
          {selectedMeter && (
            <motion.div key={'edit-meter-' + selectedMeter.id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 27 }} style={{ overflow: 'hidden' }}>
            <CreateForm key={selectedMeter.id} title={'Edit meter ' + selectedMeter.id} sub="Update label, kind or status" submitLabel="Save meter"
              onSubmit={form => patch('/v1/meters/' + encodeURIComponent(selectedMeter.id), formBody(form)).then(bump)}>
              <Field label="Label"><input name="label" defaultValue={selectedMeter.label || ''} /></Field>
              <SelectField label="Kind" name="kind" defaultValue={selectedMeter.kind || 'customer'}>
                <option value="customer">Customer meter</option>
                <option value="feeder">Feeder meter</option>
                <option value="site">Site meter</option>
              </SelectField>
              <SelectField label="Status" name="status" defaultValue={selectedMeter.status || 'active'}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="maintenance">Maintenance</option>
              </SelectField>
            </CreateForm>
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      )}

      {tab === 'Agents' && (
        <div className="form-grid">
          <ListPanel title="Agents" sub="Cash top-up agents and their float"
            items={agents.items} loading={agents.loading} total={agents.total} loading={agents.loading} error={agents.error}
            columns={[
              { key: 'name', label: 'Agent' },
              { key: 'phone', label: 'Phone', render: item => <span className="mono">{item.phone || 'Not set'}</span> },
              { key: 'commission_bps', label: 'Commission', render: item => <Pill tone="accent">{bpsToPercent(item.commission_bps)}</Pill> },
              { key: 'site_id', label: 'Site', render: item => siteName(item.site_id) },
              { key: 'status', label: 'Status', render: item => <Pill tone={statusPill(item.status)}>{item.status || 'Unknown'}</Pill> },
            ]} />
          <div className="stack">
            <CreateForm title="Create agent" sub="Register a sales agent" submitLabel="Create agent" icon="plus"
              onSubmit={form => {
                const body = formBody(form)
                body.commission_bps = Math.round(Number(body.commission_percent || 0) * 100)
                delete body.commission_percent
                return post('/v1/agents', body).then(bump)
              }}>
              <Field label="Name"><input name="name" required placeholder="Agent full name" /></Field>
              <Field label="Email"><input name="email" type="email" placeholder="agent@example.com" /></Field>
              <Field label="Phone"><input name="phone" type="tel" placeholder="0803 000 0000" /></Field>
              <Field label="Commission rate (%)" helper={'The agent earns ' + commissionPct + '% on every top-up they sell.'}>
                <input name="commission_percent" type="number" min="0" max="100" step="0.1" value={commissionPct} onChange={e => setCommissionPct(e.target.value)} />
              </Field>
              <IdSelect name="operator_id" label="Operator" items={operators.items} loading={operators.loading} />
              <IdSelect name="site_id" label="Site" items={sites.items} loading={sites.loading} />
            </CreateForm>
            <CreateForm title="Add agent float" sub="Credit an agent float balance so they can sell top-ups" submitLabel="Add float" icon="cash"
              onSubmit={form => {
                const body = formBody(form)
                return post('/v1/agents/' + encodeURIComponent(body.agent_id) + '/float', {
                  amount_kobo: toKobo(body.amount_ngn),
                  reference: body.reference || newReference('float'),
                }).then(bump)
              }}>
              <IdSelect name="agent_id" label="Agent" items={agents.items} loading={agents.loading} required allowBlank={false} />
              <Field label="Amount (NGN)"><input name="amount_ngn" type="number" min="1" step="0.01" required placeholder="5000" /></Field>
              <Field label="Reference" helper="Leave blank to generate one."><input name="reference" placeholder="Generated automatically" /></Field>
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
