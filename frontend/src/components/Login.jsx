import React, { useState } from 'react'
import { post } from '../api'
import { Wordmark } from './Wordmark'
import { Notice, useNotice } from './common'

function initialMode() {
  const params = new URLSearchParams(window.location.search)
  if (params.get('invite_token') || params.get('invite') || params.get('mode') === 'invite') {
    return { mode: 'invite', token: params.get('invite_token') || params.get('invite') || params.get('token') || '' }
  }
  if (params.get('reset_token') || params.get('reset') || params.get('mode') === 'reset') {
    return { mode: 'reset-accept', token: params.get('reset_token') || params.get('reset') || params.get('token') || '' }
  }
  return { mode: 'login', token: '' }
}

const copy = {
  login: ['Sign in', 'Sign in with your email and password. Your workspace opens based on your role.'],
  forgot: ['Reset your password', 'Enter your email and we will send reset instructions if email delivery is configured.'],
  'reset-accept': ['Choose a new password', 'Paste the token from your reset email and choose a new password.'],
  invite: ['Accept your invite', 'Paste the invite token you received, confirm your name, and choose a password.'],
}

export function Login({ onLogin }) {
  const start = initialMode()
  const [mode, setMode] = useState(start.mode)
  const [busy, setBusy] = useState(false)
  const [status, notice] = useNotice()

  function switchMode(next) {
    setMode(next)
    notice.clear()
  }

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    setBusy(true)
    notice.clear()
    try {
      if (mode === 'login') {
        const data = await post('/v1/auth/login', { email: values.email.trim(), password: values.password })
        onLogin(data.user)
      } else if (mode === 'forgot') {
        const data = await post('/v1/auth/password-reset', { email: values.email.trim() })
        notice.ok(data?.status || 'If that email has an account, reset instructions are on the way.')
      } else if (mode === 'reset-accept') {
        if (values.password !== values.confirm) throw new Error('The two passwords do not match.')
        await post('/v1/auth/password-reset/accept', { token: values.token.trim(), password: values.password })
        notice.ok('Password updated. Sign in with your new password.')
        setMode('login')
      } else if (mode === 'invite') {
        if (values.password !== values.confirm) throw new Error('The two passwords do not match.')
        await post('/v1/auth/invites/accept', { token: values.token.trim(), password: values.password, name: values.name.trim() })
        notice.ok('Invite accepted. Sign in with your email and new password.')
        setMode('login')
      }
    } catch (err) {
      notice.fail(err.status === 503 && mode === 'forgot'
        ? 'Password reset email is not available right now. Contact your operator admin for help.'
        : err)
    } finally {
      setBusy(false)
    }
  }

  const [heading, sub] = copy[mode]
  return (
    <main className="login">
      <div className="login-brand">
        <Wordmark />
        <div className="sun-grid" aria-hidden="true" />
      </div>
      <div className="login-content">
        <form onSubmit={submit}>
          <div className="context">SOLARVEND</div>
          <h1>{heading}</h1>
          <p>{sub}</p>
          {(mode === 'login' || mode === 'forgot') && (
            <label>Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
          )}
          {mode === 'invite' && (
            <label>Full name
              <input name="name" autoComplete="name" required />
            </label>
          )}
          {(mode === 'invite' || mode === 'reset-accept') && (
            <label>Token
              <input name="token" defaultValue={start.token} required autoComplete="off" />
            </label>
          )}
          {mode !== 'forgot' && (
            <label>{mode === 'login' ? 'Password' : 'New password'}
              <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            </label>
          )}
          {(mode === 'invite' || mode === 'reset-accept') && (
            <label>Confirm password
              <input name="confirm" type="password" autoComplete="new-password" required />
            </label>
          )}
          <Notice status={status} />
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Send reset instructions' : mode === 'invite' ? 'Accept invite' : 'Update password'}
          </button>
          <div className="login-links">
            {mode !== 'login' && <button type="button" className="linklike" onClick={() => switchMode('login')}>Back to sign in</button>}
            {mode === 'login' && <button type="button" className="linklike" onClick={() => switchMode('forgot')}>Forgot password?</button>}
            {mode === 'login' && <button type="button" className="linklike" onClick={() => switchMode('invite')}>Accept an invite</button>}
            {mode === 'forgot' && <button type="button" className="linklike" onClick={() => switchMode('reset-accept')}>I have a reset token</button>}
          </div>
        </form>
      </div>
    </main>
  )
}
