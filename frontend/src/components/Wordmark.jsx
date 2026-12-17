import React from 'react'
import { Pill } from './common'

// SolarVend mark v3: ink tile with a white bolt, measured from the
// lumaring reference system. Quiet chrome, no gradient.
export function BrandMark({ size = 26 }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" width={size * 0.54} height={size * 0.54}>
        <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z" fill="#fff" />
      </svg>
    </span>
  )
}

export function Signal({ online }) {
  return online
    ? <Pill tone="ok">Online</Pill>
    : <Pill tone="muted">Offline</Pill>
}

export function Wordmark({ compact = false }) {
  return (
    <span className="logo">
      <BrandMark size={compact ? 24 : 26} />
      <span className="brand-text">SolarVend{!compact && <small>Mini-grid billing</small>}</span>
    </span>
  )
}
