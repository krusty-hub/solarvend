export const STAFF_ROLES = ['platform_admin', 'operator_admin', 'accountant', 'technician']
export const ALL_ROLES = [...STAFF_ROLES, 'agent', 'customer']

export const roleLabel = role => ({
  platform_admin: 'Platform admin',
  operator_admin: 'Operator admin',
  accountant: 'Accountant',
  technician: 'Technician',
  agent: 'Agent',
  customer: 'Customer',
}[role] || String(role || 'Unknown').replaceAll('_', ' '))

export const staffMenu = ['Dashboard', 'Meters', 'Alerts', 'Registry', 'Tariffs', 'Users', 'Reports', 'Integrations']

const money = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' })
const moneyWhole = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 })
export const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: 'Africa/Lagos' })
export const timeShort = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
export const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos',
})
export const dateOnly = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Africa/Lagos' })

// Money fields are subunits (thousandths of a kobo) unless the name ends in _kobo.
export const ngn = subunits => (subunits == null || subunits === '' ? 'n/a' : money.format(Number(subunits) / 100000))
export const ngnKobo = kobo => (kobo == null || kobo === '' ? 'n/a' : money.format(Number(kobo) / 100))
export const ngnWhole = subunits => (subunits == null || subunits === '' ? 'n/a' : moneyWhole.format(Number(subunits) / 100000))
export const toKobo = naira => Math.round(Number(naira) * 100)
export const subunitsToNaira = subunits => Number(subunits || 0) / 100000

export const volt = value => (value == null ? null : (Number(value) / 1000).toFixed(1) + ' V')
export const amps = value => (value == null ? null : (Number(value) / 1000).toFixed(2) + ' A')
export const watts = value => (value == null ? null : Number(value).toLocaleString('en-NG') + ' W')
export const kwh = wh => (wh == null ? null : (Number(wh) / 1000).toLocaleString('en-NG', { maximumFractionDigits: 2 }) + ' kWh')
export const seen = value => (value ? dateTime.format(new Date(value)) + ' WAT' : 'Never')
export const when = value => (value ? dateTime.format(new Date(value)) + ' WAT' : 'Not set')
export const memberSince = value => (value ? dateOnly.format(new Date(value)) : 'Not set')

export function ageOf(value) {
  if (!value) return 'unknown age'
  const seconds = Math.max(0, (Date.now() - Date.parse(value)) / 1000)
  if (seconds < 90) return 'just now'
  if (seconds < 3600) return Math.round(seconds / 60) + ' min ago'
  if (seconds < 86400) return Math.round(seconds / 3600) + ' hr ago'
  return Math.round(seconds / 86400) + ' days ago'
}

export const labelOf = key => String(key).replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const KIND_LABELS = { customer: 'Customer meter', feeder: 'Feeder meter', site: 'Site meter' }
export const kindLabel = kind => KIND_LABELS[kind] || labelOf(kind || 'meter')

export const bpsToPercent = bps => {
  const value = Number(bps)
  if (!Number.isFinite(value)) return 'Not set'
  const pct = value / 100
  return (Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')) + '%'
}

export function supplyState(meter) {
  if (!meter) return { label: 'Unknown', tone: 'muted', detail: '' }
  if (meter.desired_on && meter.relay_confirmed) return { label: 'Supply on', tone: 'ok', detail: 'Relay confirmed on' }
  if (!meter.desired_on && meter.relay_confirmed) return { label: 'Supply off', tone: 'bad', detail: 'Relay confirmed off' }
  if (meter.desired_on) return { label: 'Supply unconfirmed', tone: 'warn', detail: 'Supply is set to on, waiting for the meter to confirm' }
  return { label: 'Supply unconfirmed', tone: 'warn', detail: 'Supply is set to off, waiting for the meter to confirm' }
}

const ID_KEYS = new Set(['operator_id', 'site_id', 'feeder_id', 'customer_id', 'agent_id', 'assigned_to', 'assigned_user_id'])

export function displayValue(key, value) {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return Array.isArray(value) ? value.length + ' items' : 'See detail'
  if (key === 'commission_bps') return bpsToPercent(value)
  if (key === 'kind') return kindLabel(value)
  if (key === 'role') return roleLabel(value)
  if (key === 'online') return value ? 'Online' : 'Offline'
  if (key === 'desired_on') return value ? 'On' : 'Off'
  if (key === 'relay_confirmed') return value ? 'Confirmed' : 'Unconfirmed'
  if (key.endsWith('_kobo')) return ngnKobo(value)
  if (['balance', 'amount', 'float_balance', 'commission_balance'].includes(key)) return ngn(value)
  if (key.endsWith('_at') || key === 'last_seen' || key === 'effective_from' || key === 'expires_at') return when(value)
  if (key === 'voltage_mv') return volt(value) || 'No reading yet'
  if (key === 'current_ma') return amps(value) || 'No reading yet'
  if (key === 'wh') return kwh(value) || 'No reading yet'
  if (key === 'power_w') return watts(value) || 'No reading yet'
  if (ID_KEYS.has(key)) return '#' + value
  return String(value)
}

export const recordName = item => item?.name || item?.label || item?.email || item?.serial || ('#' + item?.id)

export const initialsOf = value => {
  const text = String(value || '?').trim()
  const parts = text.split(/[\s@.]+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase()
}

export const newReference = prefix => prefix + '-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2))

// Build a request body from form entries: drop blanks, coerce listed numeric fields.
export function formBody(form, numeric = []) {
  const body = {}
  for (const [key, raw] of new FormData(form).entries()) {
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === '' || value === null) continue
    body[key] = numeric.includes(key) ? Number(value) : value
  }
  return body
}
