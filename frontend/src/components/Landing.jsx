import React, { useEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { IconSwap, PopNumber, SwapText } from './common'
import { Icon } from './Icon'

gsap.registerPlugin(ScrollTrigger)
import { useReducedMotion } from 'motion/react'
import { useFeatures } from '../api'
import { Wordmark } from './Wordmark'
import { GenerationChart, expectedGenAt, watHourNow } from './Chart'

// v3 landing. One seeded demo state object drives the hero stats, the
// chart, and the feeder split, so the numbers cannot disagree. Every
// figure is labeled seeded demo data. The honest status section reads
// live feature flags from the server.

const FEATURE_LABELS = {
  paystack_checkout: 'Paystack card checkout',
  paystack_virtual_accounts: 'Paystack virtual accounts',
  sms_termii: 'SMS notifications and purchasing',
  email_smtp: 'Email notifications',
  hardware_gateway: 'Physical meter hardware gateway',
}

const REAL_NOW = [
  'Prepaid credit purchase via agent float',
  'STS token generation',
  'Meter heartbeat monitoring',
  'Revenue and agent float ledger',
  'Operator, agent, and customer dashboards',
]

const fmt = n => Math.round(n).toLocaleString('en-NG')

// #19 learn-more arrow: on hover the shaft draws in and the arrow
// opens as it moves, instead of a chevron just shifting pixels.
function ArrowOpen() {
  return (
    <svg className="arrow-open" width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="shaft" d="M1 7h13" />
      <path d="M10 2l5 5-5 5" />
    </svg>
  )
}

function useDemoState() {
  const reduce = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const [state, setState] = useState({ pv: 5656, load: 240, soc: 72, meters: 20, sales: 48250, topups: 214 })
  useEffect(() => {
    if (reduce || paused) return undefined
    const timer = setInterval(() => {
      setState(prev => {
        const pv = Math.max(4200, Math.min(6400, prev.pv + Math.round((Math.random() - 0.46) * 90)))
        const load = Math.max(205, Math.min(290, prev.load + Math.round((Math.random() - 0.5) * 10)))
        const soc = Math.random() < 0.3 ? Math.min(96, prev.soc + 1) : prev.soc
        return { ...prev, pv, load, soc }
      })
    }, 3000)
    return () => clearInterval(timer)
  }, [reduce, paused])
  return { state, paused, setPaused, reduce }
}

function FeederBlock({ name, online, total, load, soc, loadMax }) {
  return (
    <div className="feeder">
      <div className="fh"><span className="fn">{name}</span><span className="fm num">{online} / {total} meters online</span></div>
      <div className="meter-row"><span>Load now</span><span className="mv num">{fmt(load)} W</span></div>
      <div className="bar"><i style={{ transform: 'scaleX(' + Math.min(1, load / loadMax) + ')' }} /></div>
      <div className="meter-row"><span>Battery</span><span className="mv num">{soc}%</span></div>
      <div className="bar green"><i style={{ transform: 'scaleX(' + soc / 100 + ')' }} /></div>
    </div>
  )
}

function StatusSection({ features }) {
  const soon = features
    ? Object.entries(FEATURE_LABELS)
        .filter(([key]) => features[key]?.status === 'coming_soon')
        .map(([key, label]) => ({ key, label, reason: features[key]?.reason }))
    : null
  return (
    <section className="section wrap" id="status">
      <h2>Honest status, read live from the server.</h2>
      <p className="lede">Read from the server feature flags, so it cannot drift from the truth.</p>
      <div className="status-grid">
        <div className="status-col">
          <h3>In the demo today</h3>
          <ul>
            {REAL_NOW.map(item => <li key={item}><span>{item}</span></li>)}
          </ul>
        </div>
        <div className="status-col">
          <h3>Coming soon</h3>
          {soon == null ? (
            // #12 skeleton + #14 soft shimmer: rows shaped like the
            // coming-soon list hold the space while the backend wakes,
            // then the real list blur-crossfades in (#12, .blur-in).
            <div role="status" aria-label="The demo backend sleeps when idle and is waking up. The live feature list will appear here as soon as it answers.">
              <p className="shimmer-text" aria-hidden="true">Waking the demo backend</p>
              <div className="status-skeleton" aria-hidden="true">
                <div className="skeleton-row" style={{ width: '86%' }} />
                <div className="skeleton-row" style={{ width: '72%' }} />
                <div className="skeleton-row" style={{ width: '79%' }} />
                <div className="skeleton-row" style={{ width: '64%' }} />
              </div>
              <p className="status-note">The demo backend sleeps when idle. The live feature list will appear here as soon as it answers.</p>
            </div>
          ) : soon.length ? (
            <ul className="soon blur-in">
              {soon.map(item => (
                <li key={item.key}><span>{item.label}</span><span className="pill pill-accent">Coming soon</span></li>
              ))}
            </ul>
          ) : (
            <p className="status-note">Every integration is switched on.</p>
          )}
        </div>
      </div>
      <p className="status-note">Payments, SMS, email, and the hardware gateway switch on through environment configuration. Until then they are labeled Coming Soon, here and in the product.</p>
    </section>
  )
}

export function Landing({ onSignIn }) {
  const rootRef = useRef(null)
  const mediaRef = useRef(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const features = useFeatures()
  const { state, paused, setPaused, reduce } = useDemoState()
  const nowHour = useMemo(() => watHourNow(), [])
  const chartNow = Math.max(6.2, Math.min(18.8, nowHour))

  const feeders = useMemo(() => {
    const f1Load = Math.round(state.load * 0.58)
    return [
      { name: 'Market Rd', online: 12, total: 60, load: f1Load, soc: state.soc },
      { name: 'Palm Court', online: 8, total: 40, load: state.load - f1Load, soc: Math.max(40, state.soc - 9) },
    ]
  }, [state])

  const { genMeasured, genExpected, loadPoints } = useMemo(() => {
    const measured = []
    const expected = []
    const load = []
    for (let h = 6; h <= 19.001; h += 0.15) {
      const g = expectedGenAt(h, state.pv, chartNow)
      if (h <= chartNow) measured.push({ h, v: g })
      if (h >= chartNow - 0.15) expected.push({ h, v: g })
      if (h <= chartNow) load.push({ h, v: 210 + 60 * Math.exp(-Math.pow(h - 19.5, 2) / 18) + 18 * Math.sin(h * 1.7) })
    }
    return { genMeasured: measured, genExpected: expected, loadPoints: load }
  }, [state.pv, chartNow])

  const surplus = state.pv >= state.load

  // One orchestrated moment: hero lines rise, then sub, actions, and
  // photo settle; below the fold, sections reveal once as they enter.
  // Initial states come from GSAP only, so the page reads complete
  // with scripting off, and reduced motion gets final states.
  useGSAP(() => {
    const mm = gsap.matchMedia()
    mm.add({ reduceMotion: '(prefers-reduced-motion: reduce)' }, context => {
      if (context.conditions.reduceMotion) return undefined
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      // #13 text reveal: line two trails line one by a beat (120ms).
      tl.from('.hero .line', { yPercent: 115, duration: 0.75, stagger: 0.12 })
        .from('.hero-sub', { y: 16, autoAlpha: 0, duration: 0.55 }, '-=0.4')
        .from('.hero-actions', { y: 12, autoAlpha: 0, duration: 0.5 }, '-=0.35')
        .from('.hero-note', { autoAlpha: 0, duration: 0.45 }, '-=0.3')
        .from('.media', { clipPath: 'inset(0 0 100% 0)', duration: 0.8, ease: 'power3.inOut' }, '-=0.35')
        .from('.media img', { scale: 1.06, duration: 1.1, ease: 'power3.out' }, '<')
        .from('.stats .stat', { y: 14, autoAlpha: 0, duration: 0.5, stagger: 0.07 }, '-=0.7')
      const revealTargets = '.section h2, .section .lede, .live-panel, .row, .frow, .role, .status-col, .cta h2, .cta p, .cta .hero-actions'
      gsap.set(revealTargets, { autoAlpha: 0 })
      ScrollTrigger.batch(revealTargets, {
        start: 'top 88%',
        once: true,
        onEnter: els => gsap.fromTo(els, { y: 18, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, ease: 'power3.out', stagger: 0.06, overwrite: true }),
      })
      return undefined
    })
    return () => mm.revert()
  }, { scope: rootRef })

  // #1 3D tilt + glare: the hero photo tilts toward the cursor and a
  // radial glare tracks the pointer. Fine pointers only; touch and
  // reduced motion get a still photo. Spring reset on leave.
  useEffect(() => {
    const el = mediaRef.current
    if (!el || reduce) return undefined
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined
    gsap.set(el, { transformPerspective: 900 })
    const rotX = gsap.quickTo(el, 'rotationX', { duration: 0.5, ease: 'power3.out' })
    const rotY = gsap.quickTo(el, 'rotationY', { duration: 0.5, ease: 'power3.out' })
    function onMove(event) {
      const rect = el.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      rotY((x - 0.5) * 5)
      rotX((0.5 - y) * 5)
      el.style.setProperty('--gx', (x * 100) + '%')
      el.style.setProperty('--gy', (y * 100) + '%')
      el.classList.add('tilting')
    }
    function onLeave() {
      rotX(0)
      rotY(0)
      el.classList.remove('tilting')
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      gsap.set(el, { clearProps: 'transform' })
    }
  }, [reduce])

  // Mobile menu: Escape closes, matching the drawer's behavior.
  useEffect(() => {
    if (!menuOpen) return undefined
    const onKey = event => { if (event.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <div className="landing" ref={rootRef}>
      <header className="nav">
        <div className="wrap nav-in">
          <a href="#/" aria-label="SolarVend home"><Wordmark compact /></a>
          <nav className="nav-links" aria-label="Primary">
            <a href="#live">Live grid</a>
            <a href="#how">How it works</a>
            <a href="#roles">Roles</a>
            <a href="#status">Status</a>
          </nav>
          {/* #16 dropdown morph: under 900px the links fold into this
              button; the menu grows out of its corner, pill radius
              relaxing to the menu radius. #6 swaps menu/close icons. */}
          <button
            type="button"
            className="nav-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen(v => !v)}
          >
            <IconSwap active={menuOpen} iconOff="menu" iconOn="close" size={20} />
          </button>
          <div id="mobile-menu" className={'mobile-menu' + (menuOpen ? ' open' : '')} aria-hidden={!menuOpen}>
            <a href="#live" tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)}>Live grid</a>
            <a href="#how" tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#roles" tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)}>Roles</a>
            <a href="#status" tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)}>Status</a>
          </div>
          <button type="button" className="btn btn-ink btn-sm" style={{ marginLeft: 8 }} onClick={onSignIn}>Open live demo</button>
        </div>
      </header>

      <main>
        <section className="hero wrap">
          <h1><span className="line-mask"><span className="line">Prepaid power for the grids</span></span><span className="line-mask"><span className="line soft">the big utilities forgot.</span></span></h1>
          <p className="hero-sub">Billing and monitoring for solar mini-grids, with every naira and every watt on one ledger.</p>
          <div className="hero-actions">
            <button type="button" className="btn btn-ink" onClick={onSignIn}>Open the live demo</button>
            <a className="textlink" href="#how">See how it works <ArrowOpen /></a>
          </div>
          <p className="hero-note">Demo tenant with seeded data. No card required, nothing to install.</p>

          <figure className="media" ref={mediaRef}>
            <img src="/img/hero-panels.jpg" alt="Rows of solar panels in a mini-grid array under a wide sky" width="1800" height="647" />
            <span className="media-glare" aria-hidden="true" />
          </figure>

          <div className="stats" role="group" aria-label="Live demo grid figures">
            <div className="stat">
              <div className="v num"><PopNumber value={state.pv} format={fmt} /> <small>W</small></div>
              <div className="k"><span className="live-dot" aria-hidden="true" />Solar generation</div>
              <div className="d"><SwapText text={'Seeded demo telemetry' + (reduce || paused ? ', held still' : ', updates every 3 seconds')} /></div>
            </div>
            <div className="stat">
              <div className="v num"><PopNumber value={state.soc} format={v => String(Math.round(v))} /><small>%</small></div>
              <div className="k">Battery</div>
              <div className="d">Reserve holds past 21:00 at current load</div>
            </div>
            <div className="stat">
              <div className="v num"><PopNumber value={state.meters} format={v => String(Math.round(v))} /> <small>/ 100</small></div>
              <div className="k">Meters online</div>
              <div className="d">Reporting now across 2 feeders</div>
            </div>
            <div className="stat">
              <div className="v num">₦<PopNumber value={state.sales} format={fmt} /></div>
              <div className="k">Sales today</div>
              <div className="d">{state.topups} top-ups, all on the ledger</div>
            </div>
          </div>
        </section>

        <section className="section wrap" id="live">
          <h2>The grid, as it stands right now.</h2>
          <p className="lede">One state drives every number here, so chart, feeders, and counters cannot disagree. Measured is solid; the rest of the day is dashed and labeled expected.</p>

          <div className="live-panel">
            <div className="live-head">
              <span className="t">Generation and load, today</span>
              <span className="s">Watts, seeded demo data</span>
              <span className="sp">
                <span className="legend" aria-hidden="true">
                  <span><i style={{ background: 'var(--green)' }} />Generation</span>
                  <span><i style={{ background: 'var(--faint)' }} />Load</span>
                  <span><i style={{ background: 'repeating-linear-gradient(90deg,var(--green) 0 4px,transparent 4px 7px)' }} />Expected</span>
                </span>
                <button type="button" className="btn btn-quiet btn-sm pause-btn" aria-pressed={paused} onClick={() => setPaused(v => !v)}>
                  <IconSwap active={paused} iconOff="pause" iconOn="play" size={16} />
                  <SwapText text={paused ? 'Resume live updates' : 'Pause live updates'} />
                </button>
              </span>
            </div>
            <p className="live-now">Now generating <b className="num">{fmt(state.pv)} W</b> against <b className="num">{fmt(state.load)} W</b> of load. {surplus ? 'The surplus is charging the battery.' : 'The battery covers the shortfall.'}</p>
            <GenerationChart
              genMeasured={genMeasured}
              genExpected={genExpected}
              loadPoints={loadPoints}
              nowHour={chartNow}
              pvNow={state.pv}
              ariaLabel="Line chart of solar generation and load from 06:00 to 19:00 WAT, seeded demo data. Generation is measured up to now and dashed after."
            />
            <div className="feeders">
              {feeders.map(f => <FeederBlock key={f.name} {...f} loadMax={300} />)}
            </div>
          </div>
        </section>

        <section className="section wrap" id="how">
          <h2>How a top-up becomes light.</h2>
          <div className="rows">
            <div className="row">
              <span className="n">01</span>
              <span className="rt">Customer pays an agent</span>
              <span className="rd">Cash or transfer, any amount. The agent sells from a prepaid float, so the sale is recorded the moment it happens, not at end of day.</span>
            </div>
            <div className="row">
              <span className="n">02</span>
              <span className="rt">A token is generated</span>
              <span className="rd">SolarVend issues an STS token for the exact amount bought. The customer keys it into the meter and the credit lands on that meter only.</span>
            </div>
            <div className="row">
              <span className="n">03</span>
              <span className="rt">The meter reports back</span>
              <span className="rd">Heartbeat, balance, and consumption flow to the operator console. When credit runs low, the operator sees it before the customer goes dark.</span>
            </div>
            <div className="row">
              <span className="n">04</span>
              <span className="rt">Every naira reconciles</span>
              <span className="rd">Agent float, token sales, and meter credit sit in one double-entry ledger. If the numbers disagree, the ledger shows where.</span>
            </div>
          </div>
        </section>

        <section className="section wrap">
          <h2>What it does, without the noise.</h2>
          <div className="flist">
            <div className="frow"><span className="fn2">Prepaid credit purchase</span><span className="fd">Customers buy before they consume, through agents selling from float. No postpaid debt, no month-end surprises.</span></div>
            <div className="frow"><span className="fn2">STS token generation</span><span className="fd">Standard transfer specification tokens, generated per purchase and bound to one meter.</span></div>
            <div className="frow"><span className="fn2">Meter heartbeat monitoring</span><span className="fd">Every meter reports in. Silent meters surface as alerts with the last balance attached.</span></div>
            <div className="frow"><span className="fn2">Revenue and agent float ledger</span><span className="fd">Double-entry from the first sale. Agent float, revenue, and customer credit always balance.</span></div>
            <div className="frow"><span className="fn2">Three role dashboards</span><span className="fd">Operator, agent, and customer each see their own view of the same numbers. Nobody sees a different truth.</span></div>
          </div>
        </section>

        <section className="section wrap" id="roles">
          <h2>Three ways in, one set of numbers.</h2>
          <div className="roles">
            <article className="role">
              <span className="role-media"><img src="/img/technician.jpg" alt="A technician in a hard hat fitting a prepaid meter" width="1800" height="1202" loading="lazy" /></span>
              <div className="rn">Operator</div>
              <p className="rd2">Runs the grid. Watches generation, battery, feeders, and alerts, and sees sales reconcile in real time.</p>
              <p className="rm"><b>Sees:</b> every meter, every feeder, the full ledger</p>
            </article>
            <article className="role">
              <span className="role-media"><img src="/img/agent-home.jpg" alt="A home with rooftop solar panels" width="1800" height="1200" loading="lazy" /></span>
              <div className="rn">Agent</div>
              <p className="rd2">Sells credit in the community from a prepaid float. Every sale draws the float down and lands on the ledger instantly.</p>
              <p className="rm"><b>Sees:</b> float balance, own sales, token history</p>
            </article>
            <article className="role">
              <span className="role-media"><img src="/img/customer-panels.jpg" alt="Solar panels at golden hour" width="1800" height="1198" loading="lazy" /></span>
              <div className="rn">Customer</div>
              <p className="rd2">Buys credit, keys in a token, and watches the balance. Low credit is visible before the light goes out, not after.</p>
              <p className="rm"><b>Sees:</b> balance, usage, top-up history</p>
            </article>
          </div>
        </section>

        <StatusSection features={features} />

        <section className="cta wrap">
          <h2>Run your grid like it is already big.</h2>
          <p>Open the demo and watch a seeded grid sell power, charge its battery, and reconcile every naira.</p>
          <div className="hero-actions">
            <button type="button" className="btn btn-ink" onClick={onSignIn}>Open the live demo</button>
            <button type="button" className="textlink" onClick={onSignIn}>Sign in to the demo <ArrowOpen /></button>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div className="foot">
            <div className="col" style={{ minWidth: 220 }}>
              <Wordmark compact />
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '14px 0 0', maxWidth: '26ch' }}>Billing and monitoring for solar mini-grids.</p>
            </div>
            <div className="col"><h3>Product</h3><a href="#live">Live grid</a><a href="#how">How it works</a><a href="#roles">Roles</a><a href="#status">Status</a></div>
            <div className="col"><h3>Demo</h3><button type="button" className="textlink" style={{ border: 0, padding: '10px 0', fontSize: 14, color: 'var(--muted)', minHeight: 40 }} onClick={onSignIn}>Operator console</button><button type="button" className="textlink" style={{ border: 0, padding: '10px 0', fontSize: 14, color: 'var(--muted)', display: 'block', minHeight: 40 }} onClick={onSignIn}>Sign in</button></div>
          </div>
          <div className="foot-base">
            <span>SolarVend, demo build. All figures on this page are seeded demo data.</span>
            <span>Market Rd and Palm Court feeders</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
