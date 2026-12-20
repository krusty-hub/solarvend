import React, { useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { featureOf, isComingSoon, post, useFeatures } from '../api'
import { Wordmark } from './Wordmark'
import { Icon } from './Icon'
import { ComingSoon, DrawnCheck, IconSwap, Notice, SwapText, useNotice } from './common'

// v3 login: split screen, form first. Auth logic unchanged: sign in,
// password reset, reset accept, invite accept. Demo rows prefill the
// demo email only; passwords are never embedded in the page.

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
  login: ['Sign in to your grid.', 'Operators, agents, and customers use the same door. Your role decides what you see.'],
  forgot: ['Reset your password', 'Enter your email and we will send reset instructions.'],
  'reset-accept': ['Choose a new password', 'Paste the token from your reset email and choose a new password.'],
  invite: ['Accept your invite', 'Paste the invite token you received, confirm your name, and choose a password.'],
}

const TABS = [
  ['login', 'Sign in'],
  ['forgot', 'Forgot password'],
  ['invite', 'Accept invite'],
]

const DEMO_ROLES = [
  { id: 'operator', label: 'Demo Operator', detail: 'Market Rd and Palm Court, full console', email: 'admin@demo.solarvend.local' },
  { id: 'agent', label: 'Demo Agent', detail: 'Float, sales, and token history', email: 'agent@demo.solarvend.local' },
  { id: 'customer', label: 'Demo Customer', detail: 'Balance, usage, and top-ups', email: 'customer@demo.solarvend.local' },
]

function PasswordField({ label, name, autoComplete }) {
  const [shown, setShown] = useState(false)
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="password-wrap">
        <input name={name} type={shown ? 'text' : 'password'} autoComplete={autoComplete} required placeholder="Your password" />
        <button
          type="button"
          className="password-toggle"
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          onClick={() => setShown(v => !v)}
        >
          {/* #6 icon swap: eye blurs out as eye-off springs in */}
          <IconSwap active={shown} iconOff="eye" iconOn="eyeOff" size={18} />
        </button>
      </span>
    </label>
  )
}

export function Login({ onLogin, onBack }) {
  const start = initialMode()
  const [mode, setMode] = useState(start.mode)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [demoRole, setDemoRole] = useState('')
  const [status, notice] = useNotice()
  const features = useFeatures()
  const emailSoon = isComingSoon(features, 'email_smtp')
  const reduce = useReducedMotion()
  const emailRef = useRef(null)
  const [shake, setShake] = useState(false)
  const [dissolving, setDissolving] = useState('')
  const [goneWords, setGoneWords] = useState(0)

  function switchMode(next) {
    setMode(next)
    notice.clear()
  }

  function pickRole(role) {
    setDemoRole(role.id)
    setEmail(role.email)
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
      // #10 decaying shake: the card shakes -8, +6, -4, +2, 0. Focus
      // stays in the field; the error notice lands below. Reduced
      // motion collapses the shake to nothing via the global block.
      setShake(true)
      notice.fail(err.status === 503 && mode === 'forgot'
        ? 'Coming soon: password reset email is not switched on yet. Contact your operator admin for help.'
        : err)
    } finally {
      setBusy(false)
    }
  }

  // #11 word-dissolve clear: words fade out one by one with a blur
  // and shadow trail, then the field empties and focus returns.
  // Under 300ms total; reduced motion clears instantly.
  function clearEmail() {
    if (!email) return
    if (reduce) {
      setEmail('')
      setDemoRole('')
      emailRef.current?.focus()
      return
    }
    const words = email.split(' ')
    setDissolving(email)
    setGoneWords(0)
    words.forEach((_, i) => {
      setTimeout(() => setGoneWords(i + 1), i * 30)
    })
    setTimeout(() => {
      setEmail('')
      setDemoRole('')
      setDissolving('')
      setGoneWords(0)
      emailRef.current?.focus()
    }, words.length * 30 + 200)
  }

  const [heading, sub] = copy[mode]
  const activeTab = mode === 'reset-accept' ? 'forgot' : mode

  return (
    <div className="login-shell">
      <div className="login-form">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <a href="#/" aria-label="SolarVend home"><Wordmark compact /></a>
          {onBack && (
            <button type="button" className="btn btn-ghost btn-small" style={{ marginLeft: 'auto' }} onClick={onBack}>
              Back to overview
            </button>
          )}
        </div>

        <div className={'login-box' + (shake ? ' shake' : '')} onAnimationEnd={() => setShake(false)}>
          {/* #3 blur swaps: heading and sub crossfade on mode change */}
          <h1><SwapText text={heading} /></h1>
          <p className="sub"><SwapText text={sub} /></p>

          <div className="mode-tabs" role="tablist" aria-label="Sign in options">
            {TABS.map(([value, labelText]) => (
              <button
                key={value}
                type="button"
                role="tab"
                className="mode-tab"
                aria-selected={activeTab === value}
                aria-pressed={activeTab === value}
                onClick={() => switchMode(value)}
              >
                {labelText}
              </button>
            ))}
          </div>

          <form onSubmit={submit} noValidate={false}>
            {(mode === 'login' || mode === 'forgot') && (
              <label className="field">
                <span className="field-label">Email</span>
                <span className="clear-wrap">
                  <input
                    ref={emailRef}
                    className={dissolving ? 'dissolving' : ''}
                    name="email" type="email" autoComplete="email" required placeholder="you@example.com"
                    value={email} onChange={e => { setEmail(e.target.value); setDemoRole('') }}
                  />
                  {dissolving && (
                    <span className="clear-ghost js" aria-hidden="true">
                      {dissolving.split(' ').map((word, i) => (
                        <span key={i} className={i < goneWords ? 'gone' : ''}>{word}{i < dissolving.split(' ').length - 1 ? ' ' : ''}</span>
                      ))}
                    </span>
                  )}
                  {email && !dissolving && (
                    <button type="button" className="clear-btn" aria-label="Clear email" onClick={clearEmail}>
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </span>
              </label>
            )}
            {mode === 'invite' && (
              <label className="field">
                <span className="field-label">Full name</span>
                <input name="name" autoComplete="name" required />
              </label>
            )}
            {(mode === 'invite' || mode === 'reset-accept') && (
              <label className="field">
                <span className="field-label">Token</span>
                <input name="token" defaultValue={start.token} required autoComplete="off" placeholder="Paste your token" />
              </label>
            )}
            {mode !== 'forgot' && (
              <PasswordField label={mode === 'login' ? 'Password' : 'New password'} name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            )}
            {(mode === 'invite' || mode === 'reset-accept') && (
              <PasswordField label="Confirm password" name="confirm" autoComplete="new-password" />
            )}
            {mode === 'forgot' && <ComingSoon feature={featureOf(features, 'email_smtp')} />}
            {mode === 'forgot' && emailSoon && <p className="small" style={{ marginTop: 10 }}>Contact your operator admin to reset your password.</p>}
            <Notice status={status} />
            <button type="submit" className="btn btn-primary" disabled={busy || (mode === 'forgot' && emailSoon)}>
              <SwapText text={mode === 'forgot' && emailSoon ? 'Coming soon' : busy ? 'Signing in...' : mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Send reset instructions' : mode === 'invite' ? 'Accept invite' : 'Update password'} />
            </button>
            <p className="small" role="status" style={{ marginTop: 12 }}>
              {busy ? 'The demo backend sleeps when idle, so the first sign-in can take up to a minute while it wakes.' : ''}
            </p>
            <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
              {mode === 'forgot' && <button type="button" className="linklike" onClick={() => switchMode('reset-accept')}>I have a reset token</button>}
              {mode === 'reset-accept' && <button type="button" className="linklike" onClick={() => switchMode('login')}>Back to sign in</button>}
            </div>
          </form>

          {mode === 'login' && (
            <div className="demo">
              <h2>Demo accounts</h2>
              <p>Seeded demo tenant. Pick a role to fill its email, then enter its demo password.</p>
              {DEMO_ROLES.map(role => (
                <div className="demo-row" key={role.id}>
                  <div><div className="dn">{role.label}</div><div className="dm">{role.detail}</div></div>
                  {/* #20 self-drawing check: the pressed toggle draws
                      its check in (no literal checkbox exists here) */}
                  <button type="button" className="use" aria-pressed={demoRole === role.id} onClick={() => pickRole(role)}>
                    {demoRole === role.id && <DrawnCheck size={15} />}
                    Use
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="login-foot">Demo build. Production authentication is on the Coming Soon list, and labeled that way.</p>
      </div>

      <div className="login-photo">
        <img src="/img/technician.jpg" alt="A technician in a hard hat fitting a prepaid meter" />
        <div className="cap"><b>Market Rd feeder.</b> 12 of 60 meters reporting now. Seeded demo data.</div>
      </div>
    </div>
  )
}
