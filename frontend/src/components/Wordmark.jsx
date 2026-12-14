import React from 'react'
import { Pill } from './common'

// SolarVend mark: a solar panel grid tilted under a rising sun arc,
// drawn as one geometric glyph.
export function BrandMark({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SolarVend" className="brand-mark-svg">
      <rect x="2" y="2" width="44" height="44" rx="11" fill="var(--accent)" />
      <g stroke="#0E2A1D" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M10 29 15 13h20l-3.5 16Z" />
        <path d="M21 13.5 19 29M27.5 13.8 26.5 29M12.2 21.2h21" />
        <path d="M24 29v5.5M16.5 38.5h15" />
      </g>
      <path d="M9.5 10.5a4.5 4.5 0 0 1 3-3" stroke="#0E2A1D" strokeWidth="2.7" strokeLinecap="round" fill="none" />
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
