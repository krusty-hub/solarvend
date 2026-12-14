import React, { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { featureOf, isComingSoon, post, useFeatures } from '../api'
import { Wordmark } from './Wordmark'
import { Icon } from './Icon'
import { ComingSoon, Notice, ThemeToggle, useNotice } from './common'
import { EnergyScene } from './EnergyScene'
import { Lottie } from './Lottie'
import { sunPulse } from './lottieData'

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
  forgot: ['Reset your password', 'Enter your email and we will send reset instructions.'],
  'reset-accept': ['Choose a new password', 'Paste the token from your reset email and choose a new password.'],
  invite: ['Accept your invite', 'Paste the invite token you received, confirm your name, and choose a password.'],
}

const TABS = [
  ['login', 'Sign in'],
  ['forgot', 'Forgot password'],
  ['invite', 'Accept invite'],
]

// Demo role quick-select. Prefills the demo email only; passwords are
// never embedded in the page (they live in the run report).
const DEMO_ROLES = [
  { id: 'operator', label: 'Operator', icon: 'overview', email: 'admin@demo.solarvend.local' },
  { id: 'agent', label: 'Agent', icon: 'cash', email: 'agent@demo.solarvend.local' },
  { id: 'customer', label: 'Customer', icon: 'home', email: 'customer@demo.solarvend.local' },
]

function PasswordField({ label, name, autoComplete }) {
  const [shown, setShown] = useState(false)
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="password-wrap">
        <input name={name} type={shown ? 'text' : 'password'} autoComplete={autoComplete} required />
        <button
          type="button"
          className="password-toggle"
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          onClick={() => setShown(v => !v)}
        >
          <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
        </button>
      </span>
    </label>
  )
}

export function Login({ onLogin, onBack }) {
  const start = initialMode()
  const [mode, setMode] = useState(start.mode)
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)
  const [email, setEmail] = useState('')
  const [demoRole, setDemoRole] = useState('')
  const [status, notice] = useNotice()
  const features = useFeatures()
  const emailSoon = isComingSoon(features, 'email_smtp')
  const reduce = useReducedMotion()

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
      setShake(count => count + 1)
      notice.fail(err.status === 503 && mode === 'forgot'
        ? 'Coming soon: password reset email is not switched on yet. Contact your operator admin for help.'
        : err)
    } finally {
      setBusy(false)
    }
  }

  const [heading, sub] = copy[mode]
  const activeTab = mode === 'reset-accept' ? 'forgot' : mode
  return (
    <main className="login">
      <div className="login-brand">
        <Wordmark />
        <div className="login-scene" aria-hidden="true">
          <EnergyScene pv={5656} load={240} soc={72} inverterStatus="online" illustration />
        </div>
        <div className="login-brand-copy">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <Lottie data={sunPulse} className="sun-lottie" label="Pulsing sun animation" />
            <h2>Prepaid power for solar mini-grids, run from one control room.</h2>
          </div>
          <p>SolarVend meters every connection, sells credit through agents, and watches feeder losses so operators see problems before customers do.</p>
          <div className="proof-points">
            <div className="proof-point">
              <Icon name="meter" size={20} />
              <span><strong>Prepaid metering</strong>Balances, supply control and readings for every meter.</span>
            </div>
            <div className="proof-point">
              <Icon name="cash" size={20} />
              <span><strong>Agent vending</strong>Cash top-ups with float and commission handled for you.</span>
            </div>
            <div className="proof-point">
              <Icon name="feeder" size={20} />
              <span><strong>Feeder loss detection</strong>Feeder meters checked against customer meters, alerts raised early.</span>
            </div>
          </div>
        </div>
      </div>
      <div className="login-content">
        <div className="login-theme">
          {onBack && (
            <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
              <Icon name="arrowRight" size={14} /> Back to overview
            </button>
          )}
          <ThemeToggle />
        </div>
        <motion.form
          className="login-card"
          onSubmit={submit}
          key={shake}
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={reduce || !shake ? { x: 0, opacity: 1, y: 0 } : { x: [0, -7, 7, -4, 0], opacity: 1, y: 0 }}
          transition={{ duration: 0.35, type: 'spring', stiffness: 160, damping: 22 }}
        >
          <div className="mode-tabs" role="tablist" aria-label="Sign in options">
            {TABS.map(([value, labelText]) => (
              <button
                key={value}
                type="button"
                role="tab"
                className="mode-tab"
                aria-selected={activeTab === value}
                onClick={() => switchMode(value)}
              >
                {activeTab === value && <motion.span className="mode-tab-bg" layoutId="login-tab" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span>{labelText}</span>
              </button>
            ))}
          </div>
          <div className="eyebrow">SOLARVEND</div>
          <h1>{heading}</h1>
          <p className="login-sub">{sub}</p>
          {mode === 'login' && (
            <>
              <span className="field-label">Explore the demo as</span>
              <div className="role-chips" role="group" aria-label="Demo role quick select">
                {DEMO_ROLES.map(role => (
                  <button
                    key={role.id}
                    type="button"
                    className="role-chip"
                    aria-pressed={demoRole === role.id}
                    onClick={() => pickRole(role)}
                  >
                    <Icon name={role.icon} size={15} /> {role.label}
                  </button>
                ))}
              </div>
              <p className="role-hint">Picking a role fills the demo email. Demo passwords are in the run report shared with you.</p>
            </>
          )}
          {(mode === 'login' || mode === 'forgot') && (
            <label className="field">
              <span className="field-label">Email</span>
              <input
                name="email" type="email" autoComplete="email" required placeholder="you@example.com"
                value={email} onChange={e => { setEmail(e.target.value); setDemoRole('') }}
              />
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
          {mode === 'forgot' && emailSoon && <p>Contact your operator admin to reset your password.</p>}
          <Notice status={status} />
          <button type="submit" className="btn btn-primary btn-block" disabled={busy || (mode === 'forgot' && emailSoon)}>
            {mode === 'forgot' && emailSoon ? 'Coming soon' : busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Send reset instructions' : mode === 'invite' ? 'Accept invite' : 'Update password'}
          </button>
          <div className="login-links">
            {mode === 'forgot' && <button type="button" className="linklike" onClick={() => switchMode('reset-accept')}>I have a reset token</button>}
            {mode === 'reset-accept' && <button type="button" className="linklike" onClick={() => switchMode('login')}>Back to sign in</button>}
          </div>
        </motion.form>
      </div>
    </main>
  )
}
