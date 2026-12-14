import React, { useId } from 'react'
import { Pill } from './common'

// SolarVend mark v2: a sun arc rising over a tilted solar panel grid,
// drawn as one geometric glyph on a solar gradient tile.
export function BrandMark({ size = 40 }) {
  const uid = useId().replaceAll(':', '')
  const gid = 'sv-grad-' + uid
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SolarVend" className="brand-mark-svg">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFC53D" />
          <stop offset="55%" stopColor="#FFB224" />
          <stop offset="100%" stopColor="#FF8A3D" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill={'url(#' + gid + ')'} />
      <g stroke="#1D1202" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M13.5 17.5a6.5 6.5 0 0 1 12-3.4" />
        <path d="M19.5 8.6V6.4M13.2 10.8l-1.7-1.7M27.6 12.4l2-1.2" />
        <path d="M9 30.5 14 20h20l-3.5 10.5Z" />
        <path d="M20.8 20.4 18.6 30.5M27.4 20.4l-1.2 10.1M11.2 25.4h20.6" />
        <path d="M21 30.5v4.8M14.5 39.8h13" />
      </g>
    </svg>
  )
}

export function Wordmark({ compact = false }) {
  return (
    <div className={'brand' + (compact ? ' brand-compact' : '')}>
      <BrandMark size={compact ? 33 : 40} />
      <span className="brand-text">SolarVend<small>MINI-GRID BILLING</small></span>
    </div>
  )
}

export function Signal({ online }) {
  return online
    ? <Pill tone="ok">Online</Pill>
    : <Pill tone="muted">Offline</Pill>
}
