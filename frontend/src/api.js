import { useCallback, useEffect, useState } from 'react'

function detailText(detail, status) {
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail)) {
    const parts = detail.map(item => {
      if (typeof item === 'string') return item
      const where = Array.isArray(item?.loc) ? item.loc.filter(part => part !== 'body').join('.') : ''
      return [where, item?.msg].filter(Boolean).join(': ')
    }).filter(Boolean)
    if (parts.length) return parts.join('; ')
  }
  if (detail && typeof detail === 'object') return detail.message || detail.error || JSON.stringify(detail)
  if (status === 401) return 'Your session has expired. Sign in again.'
  if (status === 403) return 'You do not have permission to do this.'
  if (status === 404) return 'The requested record was not found.'
  if (status === 503) return 'This service is not available right now.'
  return 'Request could not be completed (HTTP ' + status + ').'
}

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const mutating = method !== 'GET' && method !== 'HEAD'
  const headers = { ...(options.headers || {}) }
  if (mutating) headers['X-Requested-With'] = 'fetch'
  let body = options.body
  if (body !== undefined && body !== null && !(body instanceof FormData) && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch('/api' + path, { ...options, method, headers, body, credentials: 'same-origin' })
  } catch {
    const error = new Error('Could not reach the server. Check your connection and try again.')
    error.status = 0
    throw error
  }
  if (response.status === 204) return null
  const text = await response.text()
  let data = null
  if (text) {
    try { data = JSON.parse(text) } catch { data = text }
  }
  if (!response.ok) {
    const error = new Error(detailText(data?.detail ?? data?.message ?? data, response.status))
    error.status = response.status
    error.data = data
    throw error
  }
  return data
}

export const post = (path, body) => api(path, { method: 'POST', body: body ?? {} })
export const patch = (path, body) => api(path, { method: 'PATCH', body })

export function upload(path, file) {
  const form = new FormData()
  form.append('file', file)
  return api(path, { method: 'POST', body: form })
}

export function useFetch(path) {
  const [state, setState] = useState({ data: null, error: '', status: 0, loading: Boolean(path) })
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce(count => count + 1), [])
  useEffect(() => {
    if (!path) { setState({ data: null, error: '', status: 0, loading: false }); return }
    let alive = true
    let timer = null
    setState(previous => ({ ...previous, loading: true, error: '', status: 0 }))
    // GETs retry twice on server or network errors: the demo API pool
    // occasionally times out under simulator load, and a short retry
    // lands cleanly instead of flashing an error state.
    const attempt = count => {
      api(path)
        .then(data => { if (alive) setState({ data, error: '', status: 200, loading: false }) })
        .catch(err => {
          if (!alive) return
          const retryable = !err.status || err.status >= 500
          if (retryable && count < 2) {
            timer = setTimeout(() => attempt(count + 1), 1200 * (count + 1))
          } else {
            setState({ data: null, error: err.message, status: err.status || 0, loading: false })
          }
        })
    }
    attempt(0)
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [path, nonce])
  return { ...state, reload }
}

export const qs = params => {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) search.set(key, value)
  })
  const text = search.toString()
  return text ? '?' + text : ''
}

export const itemsOf = data => (Array.isArray(data) ? data : data?.items || [])

// Integration status from GET /v1/features. While loading or on error,
// features is null and callers should not disable anything yet.
export function useFeatures() {
  const { data } = useFetch('/v1/features')
  return data?.features || null
}

export const featureOf = (features, name) => features?.[name] || null
export const isComingSoon = (features, name) =>
  featureOf(features, name)?.status === 'coming_soon'
