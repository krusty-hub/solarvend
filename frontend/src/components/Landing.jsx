import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useFeatures } from '../api'
import { Wordmark } from './Wordmark'
import { Icon } from './Icon'
import { EnergyScene } from './EnergyScene'
import { Sparkline } from './Chart'
import { Reveal } from './common'
import { Lottie } from './Lottie'
import { successCheck } from './lottieData'

// Public landing page: the hackathon pitch surface. Unauthenticated root
// shows this; "Open live demo" and "Sign in" go to the login page.
// Demo numbers are labeled as demo or illustration, and the honesty
// strip reads GET /v1/features live so it is always true.

function useInViewOnce() {
  const ref = useRef(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setSeen(true)
        io.disconnect()
      }
    }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, seen]
}

// Animated counter driven by anime.js when scrolled into view. The final
// value renders immediately, so first paint never reads 0 while the backend
// or the animation library is still loading; counting up from 0 is an
// enhancement that runs only once the counter is in view.
function AnimeCounter({ value, suffix = '', format }) {
  const [ref, seen] = useInViewOnce()
  const [display, setDisplay] = useState(value)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!seen) return undefined
    if (reduce) { setDisplay(value); return undefined }
    let cancelled = false
    import('animejs').then(mod => {
      if (cancelled) return
      const animate = mod.animate || mod.default?.animate
      if (!animate) { setDisplay(value); return }
      const obj = { v: 0 }
      animate(obj, {
        v: value,
        duration: 1700,
        ease: 'outExpo',
        onUpdate: () => setDisplay(Math.round(obj.v)),
      })
    }).catch(() => setDisplay(value))
    return () => { cancelled = true }
  }, [seen, value, reduce])
  return <span ref={ref}>{(format ? format(display) : display.toLocaleString('en-NG')) + suffix}</span>
}

// One shared illustrative tick drives both the energy-flow diagram and the
// tiles under it, so the two can never show contradictory numbers. Under
// reduced motion the values hold still everywhere.
function useHeroTick() {
  const [tick, setTick] = useState({ pv: 5656, load: 240, soc: 72, homes: 20 })
  const reduce = useReducedMotion()
  useEffect(() => {
    if (reduce) return undefined
    const timer = setInterval(() => {
      setTick(prev => ({
        pv: Math.max(4200, Math.min(7100, prev.pv + Math.round((Math.random() - 0.46) * 220))),
        load: Math.max(180, Math.min(320, prev.load + Math.round((Math.random() - 0.5) * 36))),
        soc: Math.max(64, Math.min(86, prev.soc + (Math.random() > 0.72 ? 1 : 0))),
        homes: Math.max(18, Math.min(24, prev.homes + (Math.random() > 0.8 ? (Math.random() > 0.5 ? 1 : -1) : 0))),
      }))
    }, 2400)
    return () => clearInterval(timer)
  }, [reduce])
  return tick
}

function HeroTickers({ tick }) {
  return (
    <div className="scene-tickers" aria-label="Illustrative live values">
      <div className="scene-ticker">
        <span className="t-label">Solar PV</span>
        <div className="t-value">{tick.pv.toLocaleString('en-NG')} W</div>
      </div>
      <div className="scene-ticker">
        <span className="t-label">Battery</span>
        <div className="t-value">{tick.soc}%</div>
      </div>
      <div className="scene-ticker">
        <span className="t-label">Meters online</span>
        <div className="t-value">{tick.homes} / 100</div>
      </div>
    </div>
  )
}

const BENTO = [
  {
    id: 'billing', icon: 'receipt', span: 'bento-wide',
    title: 'Prepaid billing engine',
    copy: 'Every watt-hour is debited against a double-entry ledger, so balances always reconcile to the kobo.',
    detail: 'Usage debits, daily charges, grace credit and refunds all post as balanced ledger entries. Run reconciliation any time and get a straight answer: balanced, or the exact accounts that mismatch.',
    visual: (
      <div className="mini-ledger" aria-hidden="true">
        <div className="row"><span>Top-up, agent cash</span><span className="pos">+₦500.00</span></div>
        <div className="row"><span>Usage, 24 Wh lifeline</span><span className="neg">-₦0.72</span></div>
        <div className="row"><span>Daily charge</span><span className="neg">-₦20.00</span></div>
        <div className="row"><span>Agent commission 2%</span><span className="pos">+₦10.00</span></div>
      </div>
    ),
  },
  {
    id: 'loss', icon: 'feeder', span: 'bento-third',
    title: 'Feeder loss detection',
    copy: 'Feeder meters are checked against the customer meters behind them, so theft and faults surface early.',
    detail: 'Loss is computed per feeder from live readings and graded healthy, watch, or investigate. Operators see exactly which feeder is leaking energy before it becomes lost revenue.',
    visual: (
      <div className="mini-loss" aria-hidden="true">
        <div className="row"><span>Market Rd</span><span className="range-bar"><span className="range-dot" style={{ left: '18%' }} /></span><span>4.2%</span></div>
        <div className="row"><span>Palm Court</span><span className="range-bar"><span className="range-dot" style={{ left: '52%' }} /></span><span>11.8%</span></div>
      </div>
    ),
  },
  {
    id: 'agent', icon: 'cash', span: 'bento-third',
    title: 'Agent float sales',
    copy: 'Agents sell cash top-ups from a float in three steps, with commission calculated on every sale.',
    detail: 'Search a customer, enter the amount, confirm. The customer is credited instantly, the float drops, and commission lands in the agent balance. No spreadsheets, no end-of-day surprises.',
    visual: (
      <div className="mini-stepper" aria-hidden="true">
        <span className="st on">Find</span>
        <span className="st on">Amount</span>
        <span className="st">Confirm</span>
      </div>
    ),
  },
  {
    id: 'telemetry', icon: 'meter', span: 'bento-third',
    title: 'Live telemetry',
    copy: 'Meters report voltage, current and energy over signed telemetry. Dashboards update every few seconds.',
    detail: 'Each reading is HMAC-signed by the meter and checked for replay. Operators see online state, supply state and relay confirmation as separate, honest signals.',
    visual: <Sparkline values={[12, 14, 13, 17, 16, 21, 19, 24, 22, 26]} color="var(--sky)" width={210} height={44} label="Telemetry trend illustration" />,
  },
  {
    id: 'alerts', icon: 'alert', span: 'bento-wide',
    title: 'Alerts that route themselves',
    copy: 'Low balance, tamper, feeder loss and offline meters raise alerts grouped by severity, ready to assign.',
    detail: 'Detection runs continuously over meter data. New alerts slide into the queue with a fresh marker, counts tick up in the sidebar, and any alert can be assigned or resolved with a note.',
    visual: (
      <div className="mini-chips" aria-hidden="true">
        <span className="pill pill-bad">Critical</span>
        <span className="pill pill-warn">Warning</span>
        <span className="pill pill-info">Information</span>
        <span className="pill pill-fresh">just now</span>
      </div>
    ),
  },
  {
    id: 'reports', icon: 'scale', span: 'bento-half',
    title: 'Reports and reconciliation',
    copy: 'Sales by provider, energy usage and a one-click ledger reconciliation, exportable to CSV.',
    detail: 'Totals on the dashboard, in reports and in the agent workspace all come from the same ledger, so they agree. Adjustments need approval and leave an audit trail.',
    visual: (
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }} aria-hidden="true">
        <Lottie data={successCheck} loop={false} className="success-lottie" label="Ledger balanced animation" />
        <div>
          <strong style={{ fontFamily: 'var(--font-display)' }}>Ledger balanced</strong>
          <p className="small">Every wallet matches the double-entry ledger.</p>
        </div>
      </div>
    ),
  },
]

function BentoCard({ card, index }) {
  const [open, setOpen] = useState(false)
  return (
    <Reveal delay={index * 0.06} className={card.span}>
      <motion.article
        className="bento-card"
        layout
        transition={{ type: 'spring', stiffness: 220, damping: 28 }}
        style={{ height: '100%' }}
      >
        <span className="bento-icon"><Icon name={card.icon} size={20} /></span>
        <h3>{card.title}</h3>
        <p>{card.copy}</p>
        <div className="bento-visual">{card.visual}</div>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 200, damping: 26 }}
              style={{ overflow: 'hidden' }}
            >
              <p style={{ paddingTop: 12 }}>{card.detail}</p>
            </motion.div>
          )}
        </AnimatePresence>
        <button
          type="button"
          className="bento-more"
          aria-expanded={open}
          onClick={() => setOpen(v => !v)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}
        >
          {open ? 'Show less' : 'How it works'} <Icon name={open ? 'arrowDown' : 'arrowRight'} size={14} />
        </button>
      </motion.article>
    </Reveal>
  )
}

const HOW_STEPS = [
  {
    n: '1', title: 'Meter reports',
    copy: 'Smart meters send signed readings every few seconds: voltage, current, energy, relay state.',
    detail: 'Readings arrive over MQTT with an HMAC signature per meter. Sequence gaps are detected and handled through an audited skip path, so billing never double-charges or stalls.',
    tag: 'HMAC telemetry',
  },
  {
    n: '2', title: 'Ledger bills',
    copy: 'Energy is debited per watt-hour against the tariff, lifeline block first, daily charge included.',
    detail: 'The first block of daily energy prices at the lifeline rate so small users pay less. When credit runs out, friendly hours and grace credit keep lights on while the customer tops up.',
    tag: 'Per-Wh debits, lifeline tariff',
  },
  {
    n: '3', title: 'Customer tops up',
    copy: 'Credit comes from an agent with cash, or online checkout when payments switch on.',
    detail: 'Agent sales credit instantly from float. Card checkout and bank-transfer virtual accounts are built and switch on with provider approval, shown honestly in the demo.',
    tag: 'Agent cash today, checkout coming soon',
  },
]

function HowItWorks() {
  const [ref, seen] = useInViewOnce()
  const [openStep, setOpenStep] = useState(0)
  const pathRef = useRef(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!seen || !pathRef.current) return undefined
    const pathEl = pathRef.current
    const len = pathEl.getTotalLength()
    pathEl.style.strokeDasharray = String(len)
    if (reduce) { pathEl.style.strokeDashoffset = '0'; return undefined }
    pathEl.style.strokeDashoffset = String(len)
    let cancelled = false
    import('animejs').then(mod => {
      if (cancelled) return
      const animate = mod.animate || mod.default?.animate
      if (!animate) { pathEl.style.strokeDashoffset = '0'; return }
      const obj = { p: 0 }
      animate(obj, {
        p: 1, duration: 1500, ease: 'inOutQuad',
        onUpdate: () => { pathEl.style.strokeDashoffset = String(len * (1 - obj.p)) },
      })
    }).catch(() => { pathEl.style.strokeDashoffset = '0' })
    return () => { cancelled = true }
  }, [seen, reduce])

  return (
    <div className="how-grid" ref={ref}>
      <svg className="how-line" viewBox="0 0 800 4" preserveAspectRatio="none" aria-hidden="true">
        <path ref={pathRef} d="M0 2 H800" stroke="var(--amber)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
      {HOW_STEPS.map((step, i) => (
        <Reveal key={step.n} delay={i * 0.12}>
          <article className="how-card">
            <span className="how-num" aria-hidden="true">{step.n}</span>
            <h3>{step.title}</h3>
            <p>{step.copy}</p>
            <span className="mono-tag">{step.tag}</span>
            <div>
              <button
                type="button"
                className="how-toggle"
                aria-expanded={openStep === i}
                onClick={() => setOpenStep(openStep === i ? -1 : i)}
              >
                {openStep === i ? 'Hide detail' : 'More detail'} <Icon name="arrowDown" size={14} />
              </button>
            </div>
            <AnimatePresence initial={false}>
              {openStep === i && (
                <motion.div
                  className="how-detail"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 210, damping: 27 }}
                >
                  <p>{step.detail}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </article>
        </Reveal>
      ))}
    </div>
  )
}

const ROLES = [
  {
    id: 'operator', icon: 'overview', title: 'Operator',
    copy: 'The control room. Generation, feeder health, sales and alerts for the whole mini-grid on one live screen.',
    points: ['Grid overview with live energy flow', 'Meter registry, supply override, credentials', 'Tariffs, reports, reconciliation'],
    visual: (
      <div>
        <div className="rv-lbl">Sales today</div>
        <div className="rv-num">₦4,100</div>
        <Sparkline values={[8, 11, 10, 14, 13, 17, 19, 22]} color="var(--mint)" width={230} height={52} label="Sales trend illustration" />
        <div className="mini-chips" style={{ marginTop: 10 }}>
          <span className="pill pill-ok">20 / 100 online</span>
          <span className="pill pill-warn">18 alerts</span>
        </div>
      </div>
    ),
  },
  {
    id: 'agent', icon: 'cash', title: 'Agent',
    copy: 'The street-level seller. Float in, cash top-ups out, commission on every sale without touching a spreadsheet.',
    points: ['Three-step sale: find, amount, confirm', 'Float and commission always visible', 'Receipt for every credit sold'],
    visual: (
      <div>
        <div className="rv-lbl">Float available</div>
        <div className="rv-num">₦4,900</div>
        <div className="mini-stepper" style={{ marginTop: 12 }} aria-hidden="true">
          <span className="st on">Find</span>
          <span className="st on">Amount</span>
          <span className="st on">Done</span>
        </div>
        <div className="mini-chips" style={{ marginTop: 12 }}>
          <span className="pill pill-accent">Earns 2% per sale</span>
          <span className="pill pill-fresh">just now</span>
        </div>
      </div>
    ),
  },
  {
    id: 'customer', icon: 'home', title: 'Customer',
    copy: 'The household view. Credit, supply state and usage in plain language, with top-ups in two taps.',
    points: ['Balance hero with low-credit warning', 'Usage in kWh and naira, day by day', 'Full statement of top-ups and debits'],
    visual: (
      <div>
        <div className="rv-lbl">Available credit</div>
        <div className="rv-num">₦3,670</div>
        <div style={{ marginTop: 12 }} aria-hidden="true">
          <div className="range-bar"><span className="range-dot" style={{ left: '72%' }} /></div>
        </div>
        <div className="mini-chips" style={{ marginTop: 12 }}>
          <span className="pill pill-ok">Supply on</span>
          <span className="pill pill-info">Meter M001</span>
        </div>
      </div>
    ),
  },
]

function RoleStack() {
  const [front, setFront] = useState(0)
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (paused || held || reduce) return undefined
    const timer = setInterval(() => setFront(f => (f + 1) % ROLES.length), 3600)
    return () => clearInterval(timer)
  }, [paused, held, reduce])

  return (
    <div
      className="role-stack"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="role-peek" role="group" aria-label="Choose a role card">
        {ROLES.map((role, i) => (
          <button key={role.id} type="button" aria-pressed={front === i} onClick={() => setFront(i)}>
            {role.title}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={held}
          aria-label={held ? 'Resume automatic card cycling' : 'Pause automatic card cycling'}
          onClick={() => setHeld(v => !v)}
        >
          {held ? 'Play' : 'Pause'}
        </button>
      </div>
      {ROLES.map((role, i) => {
        const offset = (i - front + ROLES.length) % ROLES.length
        const isFront = offset === 0
        return (
          <motion.article
            key={role.id}
            className="role-stack-card"
            style={{ zIndex: ROLES.length - offset, pointerEvents: isFront ? 'auto' : 'none' }}
            animate={{
              y: offset * 16,
              scale: 1 - offset * 0.045,
              rotate: offset === 0 ? 0 : offset === 1 ? 1.1 : -1.1,
              opacity: offset === 2 ? 0.55 : 1,
            }}
            transition={{ type: 'spring', stiffness: 190, damping: 24 }}
            aria-hidden={!isFront}
            onClick={() => { if (!isFront) setFront(i) }}
          >
            <div className="role-card-grid">
              <div>
                <span className="bento-icon"><Icon name={role.icon} size={20} /></span>
                <h3>{role.title}</h3>
                <p>{role.copy}</p>
                <ul>
                  {role.points.map(point => (
                    <li key={point}><Icon name="check" size={16} /> {point}</li>
                  ))}
                </ul>
              </div>
              <div className="role-visual" aria-hidden="true">{role.visual}</div>
            </div>
          </motion.article>
        )
      })}
    </div>
  )
}

function DashboardPreview() {
  return (
    <div className="preview-wrap">
      <div className="preview-glow" aria-hidden="true" />
      <motion.div
        className="preview-frame"
        initial={{ opacity: 0, y: 34 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-80px' }}
        transition={{ duration: 0.6, type: 'spring', stiffness: 110, damping: 20 }}
      >
        <div className="scene-head">
          <span className="dot live" aria-hidden="true" />
          <span>solarvend demo | operator console</span>
          <span style={{ marginLeft: 'auto' }}>sample data</span>
        </div>
        <div className="preview-body">
          <div className="preview-side" aria-hidden="true">
            <Wordmark compact />
            <div className="preview-nav">
              <span className="on"><Icon name="overview" size={15} /> Dashboard</span>
              <span><Icon name="meter" size={15} /> Meters</span>
              <span><Icon name="alert" size={15} /> Alerts</span>
              <span><Icon name="registry" size={15} /> Registry</span>
              <span><Icon name="reports" size={15} /> Reports</span>
            </div>
          </div>
          <div className="preview-main">
            <div className="preview-kpis">
              <div className="preview-kpi"><div className="l">Meters online</div><div className="v">20 / 100</div></div>
              <div className="preview-kpi"><div className="l">Customers</div><div className="v">100</div></div>
              <div className="preview-kpi"><div className="l">Sales today</div><div className="v">₦4,100</div></div>
              <div className="preview-kpi"><div className="l">Open alerts</div><div className="v">18</div></div>
            </div>
            <div className="preview-chart">
              <div className="l" style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
                Feeder throughput
              </div>
              <Sparkline values={[9, 11, 10, 13, 15, 14, 17, 16, 19, 21, 20, 23]} color="var(--mint)" width={760} height={92} label="Feeder throughput preview" />
            </div>
            <div className="preview-bottom" aria-hidden="true">
              <div className="preview-mini">
                <div className="l">Feeder loss</div>
                <div className="mini-loss">
                  <div className="row"><span>Market Rd</span><span className="range-bar"><span className="range-dot" style={{ left: '17%' }} /></span><span>4.2%</span></div>
                  <div className="row"><span>Palm Court</span><span className="range-bar"><span className="range-dot" style={{ left: '47%' }} /></span><span>11.8%</span></div>
                </div>
              </div>
              <div className="preview-mini">
                <div className="l">Open alerts</div>
                <div className="mini-chips">
                  <span className="pill pill-warn">Feeder loss high</span>
                  <span className="pill pill-fresh">just now</span>
                  <span className="pill pill-info">Meter offline</span>
                </div>
                <p className="preview-note">18 open, 0 critical. New alerts land at the top as they happen.</p>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
      <p className="preview-caption">The operator console, live in the demo. Preview uses sample data.</p>
    </div>
  )
}

const LIVE_TODAY = [
  ['Prepaid metering and billing', 'Per-Wh debits, lifeline tariffs, daily charges, grace credit.'],
  ['Agent cash vending', 'Float sales with automatic commission, working in the demo today.'],
  ['Signed meter telemetry', 'HMAC-checked readings with replay protection and gap handling.'],
  ['Alerts and feeder loss checks', 'Detection runs continuously; assign and resolve from the queue.'],
  ['Reports and reconciliation', 'Sales by provider, usage totals, CSV export, ledger checks.'],
]

function HonestyStrip() {
  const features = useFeatures()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (features) return undefined
    const timer = setTimeout(() => setSlow(true), 2500)
    return () => clearTimeout(timer)
  }, [features])
  const comingSoon = features
    ? Object.values(features).filter(f => f.status === 'coming_soon')
    : []
  return (
    <div className="honesty">
      <Reveal>
        <div className="honesty-card" style={{ height: '100%' }}>
          <h3><Icon name="check" size={19} /> In the demo today</h3>
          <ul>
            {LIVE_TODAY.map(([title, sub]) => (
              <li key={title}>
                <Icon name="check" size={17} className="ok-ic" />
                <span>{title}<small>{sub}</small></span>
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
      <Reveal delay={0.1}>
        <div className="honesty-card" style={{ height: '100%' }}>
          <h3><Icon name="clock" size={19} /> Coming soon</h3>
          {!features ? (
            <p className="small">
              {slow
                ? 'The demo backend sleeps when idle and is waking up. The live feature list will appear here as soon as it answers.'
                : 'Checking the live feature list from the server.'}
            </p>
          ) : (
            <ul>
              {comingSoon.map(f => (
                <li key={f.name}>
                  <Icon name="clock" size={17} className="soon-ic" />
                  <span>{f.label}<small>{f.reason}</small></span>
                </li>
              ))}
            </ul>
          )}
          <p className="small" style={{ marginTop: 12 }}>
            This list is read live from the server feature flags, so it cannot drift from the truth.
          </p>
        </div>
      </Reveal>
    </div>
  )
}

export function Landing({ onSignIn }) {
  const tick = useHeroTick()
  return (
    <div className="landing">
      <header className="landing-nav">
        <Wordmark compact />
        <nav className="landing-links" aria-label="Landing sections">
          <a href="#product">Product</a>
          <a href="#how">How it works</a>
          <a href="#roles">Roles</a>
          <a href="#demo">Live demo</a>
        </nav>
        <div className="landing-nav-actions">
          <button type="button" className="btn btn-ghost" onClick={onSignIn}>Sign in</button>
          <button type="button" className="btn btn-primary" onClick={onSignIn}>
            Open live demo <Icon name="arrowRight" size={16} />
          </button>
        </div>
      </header>

      <div className="landing-inner">
        <section className="hero">
          <div className="hero-grid-landing">
            <motion.div
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, type: 'spring', stiffness: 110, damping: 20 }}
            >
              <span className="hero-eyebrow"><Icon name="sunArc" size={14} /> Solar mini-grid operations</span>
              <h1>Prepaid power for the grids the <span className="grad">big utilities forgot.</span></h1>
              <p className="hero-sub">
                SolarVend meters every connection, bills per watt-hour on a double-entry ledger,
                sells credit through local agents, and watches feeder losses so operators see
                problems before customers do.
              </p>
              <div className="hero-ctas">
                <button type="button" className="btn btn-primary btn-hero" onClick={onSignIn}>
                  Open live demo <Icon name="arrowRight" size={17} />
                </button>
                <a className="btn btn-hero" href="#how">See how it works</a>
              </div>
              <div className="hero-proof">
                <span><Icon name="check" size={15} /> Works today in the demo</span>
                <span><Icon name="check" size={15} /> No card needed to explore</span>
                <span><Icon name="check" size={15} /> Operator, agent and customer views</span>
              </div>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 34, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.65, delay: 0.12, type: 'spring', stiffness: 100, damping: 20 }}
            >
              <div className="scene-frame">
                <div className="scene-head">
                  <span className="dot live" aria-hidden="true" />
                  <span>energy flow | demo site</span>
                  <span style={{ marginLeft: 'auto' }}>product illustration</span>
                </div>
                <EnergyScene pv={tick.pv} load={tick.load} soc={tick.soc} inverterStatus="online" illustration />
                <HeroTickers tick={tick} />
              </div>
            </motion.div>
          </div>

          <Reveal>
            <div className="stats-band" aria-label="Demo tenant at a glance">
              <div className="stat-band-item">
                <div className="num"><AnimeCounter value={110} /></div>
                <div className="lbl">Meters in the demo fleet</div>
              </div>
              <div className="stat-band-item">
                <div className="num"><AnimeCounter value={100} /></div>
                <div className="lbl">Prepaid customers</div>
              </div>
              <div className="stat-band-item">
                <div className="num"><AnimeCounter value={3} suffix="s" /></div>
                <div className="lbl">Telemetry cadence</div>
              </div>
              <div className="stat-band-item">
                <div className="num">2-way</div>
                <div className="lbl">Double-entry ledger, reconciled</div>
              </div>
              <div className="stats-band-note">Live demo tenant, seeded data</div>
            </div>
          </Reveal>
        </section>

        <section className="section" id="product">
          <Reveal>
            <div className="section-head">
              <div className="eyebrow">Product</div>
              <h2>Everything a mini-grid operator runs on, in one console.</h2>
              <p>Tap a card to see how each piece works. Every feature below is live in the demo tenant.</p>
            </div>
          </Reveal>
          <div className="bento">
            {BENTO.map((card, i) => <BentoCard key={card.id} card={card} index={i} />)}
          </div>
        </section>

        <section className="section" id="how">
          <Reveal>
            <div className="section-head">
              <div className="eyebrow">How it works</div>
              <h2>From sunlight to a paid-up meter in three steps.</h2>
              <p>Readings flow in, the ledger bills, customers top up. Expand a step for the engineering detail.</p>
            </div>
          </Reveal>
          <HowItWorks />
        </section>

        <section className="section" id="demo">
          <Reveal>
            <div className="section-head">
              <div className="eyebrow">Live demo</div>
              <h2>The operator console, exactly as you will use it.</h2>
              <p>Sign in as the operator, an agent, or a customer and every number moves with the live demo grid.</p>
            </div>
          </Reveal>
          <DashboardPreview />
        </section>

        <section className="section" id="roles">
          <Reveal>
            <div className="section-head">
              <div className="eyebrow">Roles</div>
              <h2>Three workspaces, one ledger.</h2>
              <p>Cards cycle on their own. Pick a role to bring its workspace to the front, or pause the cycle.</p>
            </div>
          </Reveal>
          <Reveal>
            <RoleStack />
          </Reveal>
        </section>

        <section className="section">
          <Reveal>
            <div className="section-head">
              <div className="eyebrow">Honest status</div>
              <h2>What works today, and what is still switching on.</h2>
              <p>No roadmap theater. The coming-soon list below is read live from the server.</p>
            </div>
          </Reveal>
          <HonestyStrip />
        </section>

        <Reveal>
          <div className="cta-band">
            <h2>See the grid breathe.</h2>
            <p>Open the live demo and watch meters report, balances move, and alerts arrive in real time. Demo passwords are in the run report shared with you.</p>
            <div className="hero-ctas">
              <button type="button" className="btn btn-primary btn-hero" onClick={onSignIn}>
                Open live demo <Icon name="arrowRight" size={17} />
              </button>
              <a className="btn btn-hero" href="#product" style={{ background: 'rgba(255,255,255,0.08)', color: '#EAF3EA', borderColor: 'rgba(255,255,255,0.25)' }}>
                Explore the product
              </a>
            </div>
          </div>
        </Reveal>

        <footer className="landing-footer">
          <Wordmark compact />
          <span>SolarVend, prepaid billing for solar mini-grids. Demo tenant data is seeded and resettable.</span>
          <span className="footer-spacer" />
          <a href="https://github.com/krusty-hub/solarvend" target="_blank" rel="noreferrer">GitHub</a>
          <button type="button" className="linklike" onClick={onSignIn}>Sign in</button>
        </footer>
      </div>
    </div>
  )
}
