import React from 'react'
import { Pill } from './common'

// SolarVend mark: a solar panel grid tilted under a rising sun arc,
// drawn as one geometric glyph.
export function BrandMark({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SolarVend" className="brand-mark-svg">
      <rect x="2" y="2" width="44" height="44" rx="11" fill="var(--accent)" />
      <g stroke="#0E2A1D" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M12 30 18 14h18l-4 16Z" />
        <path d="M21.5 14.5 19 30M27.5 14.8 26 30M14.4 22.2h19.2" />
        <path d="M24 30v5M17 38.5h14" />
      </g>
      <circle cx="13.5" cy="12.5" r="3.4" fill="#0E2A1D" />
    </svg>
  )
}

export function Wordmark({ compact = false }) {
  return (
    <div className={'brand' + (compact ? ' brand-compact' : '')}>
      <BrandMark size={compact ? 32 : 38} />
      <span className="brand-text">SolarVend<small>MINI-GRID BILLING</small></span>
    </div>
  )
}

export function Signal({ online }) {
  return online
    ? <Pill tone="ok">Online</Pill>
    : <Pill tone="muted">Offline</Pill>
}
