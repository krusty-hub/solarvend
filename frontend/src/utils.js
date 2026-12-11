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
export const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: 'Africa/Lagos' })
export const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos',
})

// Money fields are subunits (thousandths of a kobo) unless the name ends in _kobo.
export const ngn = subunits => (subunits == null || subunits === '' ? 'Not available' : money.format(Number(subunits) / 100000))
export const ngnKobo = kobo => (kobo == null || kobo === '' ? 'Not available' : money.format(Number(kobo) / 100))
export const toKobo = naira => Math.round(Number(naira) * 100)

export const volt = value => (value == null ? 'Not available' : (Number(value) / 1000).toFixed(1) + ' V')
export const amps = value => (value == null ? 'Not available' : (Number(value) / 1000).toFixed(2) + ' A')
export const seen = value => (value ? dateTime.format(new Date(value)) + ' WAT' : 'Never')
export const when = value => (value ? dateTime.format(new Date(value)) + ' WAT' : 'Not set')

export const labelOf = key => String(key).replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

export function displayValue(key, value) {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  if (key.endsWith('_kobo')) return ngnKobo(value)
  if (['balance', 'amount', 'float_balance', 'commission_balance'].includes(key)) return ngn(value)
  if (key.endsWith('_at') || key === 'last_seen' || key === 'effective_from' || key === 'expires_at') return when(value)
  if (key === 'voltage_mv') return volt(value)
  if (key === 'current_ma') return amps(value)
  return String(value)
}

export const recordName = item => item?.name || item?.label || item?.email || item?.serial || ('#' + item?.id)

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
