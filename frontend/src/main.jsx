import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { api, post } from './api'
import { STAFF_ROLES, roleLabel, staffMenu } from './utils'
import { Wordmark } from './components/Wordmark'
import { Login } from './components/Login'
import { AlertsPage, Dashboard } from './components/Dashboard'
import { MetersPage } from './components/Meters'
import { RegistryPage } from './components/Registry'
import { IntegrationsPage, ReportsPage, TariffsPage, UsersPage } from './components/Admin'
import { AgentWorkspace, CustomerWorkspace } from './components/Workspaces'

const TITLES = {
  Dashboard: 'Grid overview',
  Meters: 'Meters',
  Alerts: 'Alerts',
  Registry: 'Registry',
  Tariffs: 'Tariffs',
  Users: 'Users',
  Reports: 'Reports and adjustments',
  Integrations: 'Integrations',
  Agent: 'Agent workspace',
  Customer: 'My account',
}

function menuFor(user) {
  if (STAFF_ROLES.includes(user.role)) return staffMenu
  if (user.role === 'agent') return ['Agent']
  if (user.role === 'customer') return ['Customer']
  return []
}

function Workspace({ user, onLogout }) {
  const menu = menuFor(user)
  const [page, setPage] = useState(menu[0])
  const [logoutError, setLogoutError] = useState('')
  const staff = STAFF_ROLES.includes(user.role)

  async function logout() {
    try {
      await post('/v1/auth/logout', {})
      onLogout()
    } catch (err) {
      setLogoutError(err.message)
    }
  }

  return (
    <div className="workspace">
      <aside>
        <Wordmark />
        <nav aria-label="Workspace pages">
          {menu.map(item => (
            <button key={item} aria-current={item === page ? 'page' : undefined} onClick={() => setPage(item)}>
              {item === 'Agent' ? 'Agent workspace' : item === 'Customer' ? 'My account' : item}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="role">{user.name || user.email}</span>
          <span className="role">{roleLabel(user.role)} workspace</span>
          <button onClick={logout}>Sign out</button>
          {logoutError && <span role="alert">{logoutError}</span>}
        </div>
      </aside>
      <div className="content">
        <header className="top">
          <span>SolarVend / <strong>{TITLES[page] || page}</strong></span>
          <span className="environment"><i /> {user.email}</span>
        </header>
        <main>
          <div className="title">
            <div className="context">{staff ? 'OPERATIONS' : user.role === 'agent' ? 'AGENT' : 'CUSTOMER ACCOUNT'}</div>
            <h1>{TITLES[page] || page}</h1>
          </div>
          {!menu.length && (
            <p role="alert" className="error">
              Your account role ({roleLabel(user.role)}) does not have a workspace yet. Contact your operator admin.
            </p>
          )}
          {page === 'Dashboard' && <Dashboard />}
          {page === 'Meters' && <MetersPage />}
          {page === 'Alerts' && <AlertsPage />}
          {page === 'Registry' && <RegistryPage user={user} />}
          {page === 'Tariffs' && <TariffsPage />}
          {page === 'Users' && <UsersPage />}
          {page === 'Reports' && <ReportsPage />}
          {page === 'Integrations' && <IntegrationsPage />}
          {page === 'Agent' && <AgentWorkspace />}
          {page === 'Customer' && <CustomerWorkspace user={user} />}
        </main>
      </div>
    </div>
  )
}

function App() {
  const [user, setUser] = useState(undefined)
  const [bootError, setBootError] = useState('')
  useEffect(() => {
    api('/v1/auth/me')
      .then(data => setUser(data.user))
      .catch(err => {
        setUser(null)
        if (err.status && err.status !== 401) setBootError(err.message)
      })
  }, [])

  if (user === undefined) return <div className="boot" role="status">Loading SolarVend...</div>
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

createRoot(document.getElementById('root')).render(<App />)
