import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import '@fontsource/fira-sans/latin-400.css'
import '@fontsource/fira-sans/latin-500.css'
import '@fontsource/fira-sans/latin-600.css'
import '@fontsource/fira-sans/latin-700.css'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-500.css'
import '@fontsource/fira-code/latin-600.css'
import './style.css'
import { api, post, useFetch } from './api'
import { STAFF_ROLES, initialsOf, roleLabel, staffMenu, time } from './utils'
import { Wordmark } from './components/Wordmark'
import { Icon } from './components/Icon'
import { Login } from './components/Login'
import { ThemeToggle, initialTheme } from './components/common'
import { AlertsPage, Dashboard } from './components/Dashboard'
import { MetersPage } from './components/Meters'
import { RegistryPage } from './components/Registry'
import { IntegrationsPage, ReportsPage, TariffsPage, UsersPage } from './components/Admin'
import { AgentWorkspace, CustomerWorkspace } from './components/Workspaces'

const PAGES = {
  Dashboard: { title: 'Grid overview', icon: 'overview', context: 'OPERATIONS', desc: 'Live generation, feeder health, sales and alerts across the mini-grid.' },
  Meters: { title: 'Meters', icon: 'meter', context: 'OPERATIONS', desc: 'Every customer and feeder meter, its balance, supply state and readings.' },
  Alerts: { title: 'Alerts', icon: 'alert', context: 'OPERATIONS', desc: 'Open alerts from meter detection. Assign them or resolve with a note.' },
  Registry: { title: 'Registry', icon: 'registry', context: 'OPERATIONS', desc: 'Operators, sites, feeders, customers, meters and agents on the platform.' },
  Tariffs: { title: 'Tariffs', icon: 'tariff', context: 'BILLING', desc: 'Pricing plans per customer class, with lifeline blocks and daily charges.' },
  Users: { title: 'Users', icon: 'users', context: 'ACCESS', desc: 'People who can sign in, and invites for new team members.' },
  Reports: { title: 'Reports and adjustments', icon: 'reports', context: 'BILLING', desc: 'Sales totals, usage, balance adjustments and ledger reconciliation.' },
  Integrations: { title: 'Integrations', icon: 'plug', context: 'PLATFORM', desc: 'External services and what switches each one on.' },
  Agent: { title: 'Agent workspace', icon: 'cash', context: 'AGENT', desc: 'Sell top-ups from your float and track your commission.' },
  Customer: { title: 'My account', icon: 'home', context: 'CUSTOMER ACCOUNT', desc: 'Your credit, meter supply, top-ups and statement.' },
}

const MOBILE_PRIMARY = ['Dashboard', 'Meters', 'Alerts', 'Reports']

function menuFor(user) {
  if (STAFF_ROLES.includes(user.role)) return staffMenu
  if (user.role === 'agent') return ['Agent']
  if (user.role === 'customer') return ['Customer']
  return []
}


function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="clock"><Icon name="clock" size={15} /> {time.format(now)} WAT</span>
}

function Workspace({ user, onLogout }) {
  const menu = menuFor(user)
  const [page, setPage] = useState(menu[0])
  const [moreOpen, setMoreOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const staff = STAFF_ROLES.includes(user.role)
  const dashboard = useFetch(staff ? '/v1/dashboard' : null)
  const openAlerts = dashboard.data?.alerts_open
  const meta = PAGES[page] || { title: page, icon: 'overview', context: 'SOLARVEND', desc: '' }
  const mobilePrimary = staff ? MOBILE_PRIMARY : menu
  const mobileMore = menu.filter(item => !mobilePrimary.includes(item))

  async function logout() {
    try {
      await post('/v1/auth/logout', {})
      onLogout()
    } catch (err) {
      setLogoutError(err.message)
    }
  }

  function go(next) {
    setPage(next)
    setMoreOpen(false)
    window.scrollTo({ top: 0 })
  }

  const navButton = item => (
    <button key={item} type="button" className="nav-btn" aria-current={item === page ? 'page' : undefined} onClick={() => go(item)}>
      {item === page && <motion.span className="nav-active-bg" layoutId="nav-active" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
      <Icon name={PAGES[item]?.icon || 'overview'} size={19} />
      <span className="nav-label">{item === 'Agent' ? 'Agent workspace' : item === 'Customer' ? 'My account' : item}</span>
      {item === 'Alerts' && openAlerts > 0 && <span className="nav-badge" aria-label={openAlerts + ' open alerts'}>{openAlerts}</span>}
    </button>
  )

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Wordmark />
        <nav className="side-nav" aria-label="Workspace pages">
          {menu.map(navButton)}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-card">
            <span className="avatar" aria-hidden="true">{initialsOf(user.name || user.email)}</span>
            <span className="user-meta">
              <span className="user-name">{user.name || user.email}</span>
              <span className="user-role">{roleLabel(user.role)}</span>
            </span>
            <button type="button" className="sidebar-signout" aria-label="Sign out" title="Sign out" onClick={logout}>
              <Icon name="signout" size={19} />
            </button>
          </div>
          {logoutError && <p role="alert" className="error">{logoutError}</p>}
        </div>
      </aside>

      <div className="content">
        <header className="topbar">
          <span className="breadcrumb">
            <span className="crumb-brand"><Wordmark compact /></span>
            <span className="crumb-root">SolarVend</span>
            <span className="crumb-sep" aria-hidden="true"><Icon name="chevronRight" size={14} /></span>
            <strong>{meta.title}</strong>
          </span>
          <span className="topbar-spacer" />
          <Clock />
          <ThemeToggle />
          <span className="email-chip">
            <span className="avatar" aria-hidden="true">{initialsOf(user.name || user.email)}</span>
            <span>{user.email}</span>
          </span>
        </header>

        <main>
          <div className="page-head">
            <div>
              <div className="eyebrow">{meta.context}</div>
              <h1>{meta.title}</h1>
              {meta.desc && <p className="page-desc">{meta.desc}</p>}
            </div>
          </div>
          {!menu.length && (
            <p role="alert" className="error">
              Your account role ({roleLabel(user.role)}) does not have a workspace yet. Contact your operator admin.
            </p>
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {page === 'Dashboard' && <Dashboard goTo={go} />}
              {page === 'Meters' && <MetersPage />}
              {page === 'Alerts' && <AlertsPage />}
              {page === 'Registry' && <RegistryPage user={user} />}
              {page === 'Tariffs' && <TariffsPage />}
              {page === 'Users' && <UsersPage />}
              {page === 'Reports' && <ReportsPage />}
              {page === 'Integrations' && <IntegrationsPage />}
              {page === 'Agent' && <AgentWorkspace />}
              {page === 'Customer' && <CustomerWorkspace user={user} />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <nav className="mobile-tabs" aria-label="Workspace pages">
        {mobilePrimary.map(item => (
          <button key={item} type="button" className="mobile-tab" aria-current={item === page ? 'page' : undefined} onClick={() => go(item)}>
            <Icon name={PAGES[item]?.icon || 'overview'} size={21} />
            <span>{item === 'Agent' ? 'Agent' : item === 'Customer' ? 'My account' : item}</span>
            {item === 'Alerts' && openAlerts > 0 && <span className="nav-badge">{openAlerts}</span>}
          </button>
        ))}
        {mobileMore.length > 0 && (
          <button type="button" className="mobile-tab" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>
            <Icon name="more" size={21} />
            <span>More</span>
          </button>
        )}
        {!staff && (
          <button type="button" className="mobile-tab" onClick={logout}>
            <Icon name="signout" size={21} />
            <span>Sign out</span>
          </button>
        )}
      </nav>

      <AnimatePresence>
        {moreOpen && (
          <>
            <motion.div className="more-sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMoreOpen(false)} />
            <motion.div className="more-sheet" role="dialog" aria-modal="true" aria-label="More pages"
              initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: 'spring', stiffness: 340, damping: 32 }}>
              <h2>More pages</h2>
              {mobileMore.map(item => (
                <button key={item} type="button" className="more-item" aria-current={item === page ? 'page' : undefined} onClick={() => go(item)}>
                  <Icon name={PAGES[item]?.icon || 'overview'} size={20} />
                  {item}
                </button>
              ))}
              <button type="button" className="more-item" onClick={logout}>
                <Icon name="signout" size={20} />
                Sign out
              </button>
              {logoutError && <p role="alert" className="error">{logoutError}</p>}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}

function App() {
  const [user, setUser] = useState(undefined)
  const [bootError, setBootError] = useState('')
  useEffect(() => {
    document.documentElement.dataset.theme = initialTheme()
    api('/v1/auth/me')
      .then(data => setUser(data.user))
      .catch(err => {
        setUser(null)
        if (err.status && err.status !== 401) setBootError(err.message)
      })
  }, [])

  if (user === undefined) {
    return (
      <div className="boot" role="status">
        <Wordmark />
        <p>Loading SolarVend...</p>
      </div>
    )
  }
  if (!user) {
    return (
      <>
        {bootError && <p role="alert" className="error boot">{bootError}</p>}
        <Login onLogin={setUser} />
      </>
    )
  }
  return <Workspace key={user.id} user={user} onLogout={() => setUser(null)} />
}

createRoot(document.getElementById('root')).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
)
