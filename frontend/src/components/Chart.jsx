import React, { useId, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { dateTime, timeShort } from '../utils'

const W = 720
const H = 260
const PAD = { left: 52, right: 16, top: 14, bottom: 34 }

function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1 }
  const ticks = []
  for (let i = 0; i <= count; i++) ticks.push(min + ((max - min) * i) / count)
  return ticks
}

// Multi-series SVG line/area chart with crosshair tooltip, keyboard
// focusable points, direct legend labels and a data table fallback.
export function LineChart({ series, unit = '', formatValue, height = H, showTableToggle = true, ariaLabel = 'Chart' }) {
  const [hover, setHover] = useState(null)
  const [showTable, setShowTable] = useState(false)
  const svgRef = useRef(null)
  const reduce = useReducedMotion()
  const uid = useId().replaceAll(':', '')

  const prepared = useMemo(() => series.map(s => ({
    ...s,
    points: [...(s.points || [])].filter(p => p && Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t),
  })).filter(s => s.points.length >= 2), [series])

  if (!prepared.length) {
    return <p className="empty chart-empty">Not enough readings in this period to draw a chart.</p>
  }

  const allPoints = prepared.flatMap(s => s.points)
  const tMin = Math.min(...allPoints.map(p => p.t))
  const tMax = Math.max(...allPoints.map(p => p.t))
  const values = allPoints.map(p => p.v)
  let vMin = Math.min(...values)
  let vMax = Math.max(...values)
  const padV = (vMax - vMin || 1) * 0.12
  vMin -= padV
  vMax += padV
  if (vMin > 0 && vMin < vMax * 0.35) vMin = 0

  const x = t => PAD.left + ((t - tMin) / (tMax - tMin || 1)) * (W - PAD.left - PAD.right)
  const y = v => (height - PAD.bottom) - ((v - vMin) / (vMax - vMin || 1)) * (height - PAD.top - PAD.bottom)
  const fmt = formatValue || (v => v.toLocaleString('en-NG', { maximumFractionDigits: Math.abs(vMax - vMin) < 5 ? 2 : 1 }) + (unit ? ' ' + unit : ''))
  const ticks = niceTicks(vMin, vMax)
  const timeTicks = [0, 0.25, 0.5, 0.75, 1].map(f => tMin + (tMax - tMin) * f)

  function onMove(event) {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    const px = ((event.clientX - rect.left) / rect.width) * W
    const t = tMin + ((px - PAD.left) / (W - PAD.left - PAD.right)) * (tMax - tMin)
    let best = null
    prepared.forEach(s => {
      s.points.forEach(p => {
        const d = Math.abs(p.t - t)
        if (!best || d < best.d) best = { d, t: p.t }
      })
    })
    if (best) setHover(best.t)
  }

  const hoverRows = hover == null ? [] : prepared.map(s => {
    let nearest = s.points[0]
    s.points.forEach(p => { if (Math.abs(p.t - hover) < Math.abs(nearest.t - hover)) nearest = p })
    return { label: s.label, color: s.color, value: nearest.v, t: nearest.t }
  })

  return (
    <div className="chart-wrap">
      <div className="chart-legend">
        {prepared.map(s => (
          <span key={s.label} className="legend-item">
            <span className="legend-swatch" style={{ background: s.color }} aria-hidden="true" />
            {s.label}
            <strong className="mono">{fmt(s.points.at(-1).v)}</strong>
          </span>
        ))}
        {showTableToggle && (
          <button type="button" className="btn btn-ghost btn-small" aria-pressed={showTable} onClick={() => setShowTable(v => !v)}>
            {showTable ? 'Hide data' : 'View data'}
          </button>
        )}
      </div>
      <div className="chart-stage">
        <svg
          ref={svgRef}
          className="chart-svg"
          viewBox={'0 0 ' + W + ' ' + height}
          role="img"
          aria-label={ariaLabel + '. ' + prepared.map(s => s.label + ' latest ' + fmt(s.points.at(-1).v)).join('. ')}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            {prepared.map((s, i) => (
              <linearGradient key={s.label} id={'fill-' + uid + '-' + i} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((tick, i) => (
            <g key={i}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
              <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" className="chart-axis">{fmt(tick)}</text>
            </g>
          ))}
          {timeTicks.map((t, i) => (
            <text key={i} x={x(t)} y={height - 10} textAnchor={i === 0 ? 'start' : i === timeTicks.length - 1 ? 'end' : 'middle'} className="chart-axis">
              {timeShort.format(new Date(t))}
            </text>
          ))}
          {prepared.map((s, i) => {
            const line = s.points.map((p, j) => (j ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ')
            const area = line + ' L' + x(s.points.at(-1).t).toFixed(1) + ' ' + (height - PAD.bottom) + ' L' + x(s.points[0].t).toFixed(1) + ' ' + (height - PAD.bottom) + ' Z'
            return (
              <g key={s.label}>
                {s.area !== false && <path d={area} fill={'url(#fill-' + uid + '-' + i + ')'} className="chart-area" />}
                <motion.path
                  d={line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2.2"
                  strokeDasharray={s.dash || undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  initial={reduce ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                />
              </g>
            )
          })}
          {hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={height - PAD.bottom} className="chart-crosshair" />
              {hoverRows.map(row => (
                <circle key={row.label} cx={x(row.t)} cy={y(row.value)} r="4" fill={row.color} className="chart-dot" />
              ))}
            </g>
          )}
          {prepared.map(s => s.points.filter((_, i) => i % Math.max(1, Math.floor(s.points.length / 24)) === 0).map(p => (
            <circle
              key={s.label + p.t}
              cx={x(p.t)}
              cy={y(p.v)}
              r="7"
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={s.label + ' ' + fmt(p.v) + ' at ' + dateTime.format(new Date(p.t)) + ' WAT'}
              onFocus={() => setHover(p.t)}
              onBlur={() => setHover(null)}
            />
          )))}
        </svg>
        {hover != null && (
          <div className="chart-tooltip" role="status" style={{ left: Math.min(82, Math.max(4, (x(hover) / W) * 100)) + '%' }}>
            <div className="chart-tooltip-time">{dateTime.format(new Date(hover))} WAT</div>
            {hoverRows.map(row => (
              <div key={row.label} className="chart-tooltip-row">
                <span className="legend-swatch" style={{ background: row.color }} aria-hidden="true" />
                <span>{row.label}</span>
                <strong className="mono">{fmt(row.value)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
      {showTable && (
        <div className="table-scroll chart-table">
          <table>
            <thead>
              <tr><th>Time (WAT)</th>{prepared.map(s => <th key={s.label}>{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {prepared[0].points.slice(-40).map((p, i) => (
                <tr key={p.t + '-' + i}>
                  <td className="mono">{dateTime.format(new Date(p.t))}</td>
                  {prepared.map(s => {
                    let nearest = s.points[0]
                    s.points.forEach(q => { if (Math.abs(q.t - p.t) < Math.abs(nearest.t - p.t)) nearest = q })
                    return <td key={s.label} className="numeric">{fmt(nearest.v)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function Sparkline({ values, color = 'var(--brand)', width = 120, height = 34, label }) {
  const clean = (values || []).filter(v => Number.isFinite(v))
  if (clean.length < 2) return null
  const min = Math.min(...clean)
  const max = Math.max(...clean)
  const span = max - min || 1
  const points = clean.map((v, i) => (i / (clean.length - 1)) * width + ',' + (height - 3 - ((v - min) / span) * (height - 6))).join(' ')
  return (
    <svg className="sparkline" width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label={label || 'Trend'}>
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={width} cy={height - 3 - ((clean.at(-1) - min) / span) * (height - 6)} r="3" fill={color} />
    </svg>
  )
}

// Semicircular balance gauge. value and threshold in the same unit (naira).
export function BalanceGauge({ value, threshold, max, label }) {
  const reduce = useReducedMotion()
  const top = max || Math.max(value * 1.25, (threshold || 0) * 3, 100)
  const ratio = Math.max(0, Math.min(1, value / top))
  const thresholdRatio = threshold ? Math.max(0, Math.min(1, threshold / top)) : null
  const r = 78
  const cx = 100
  const cy = 96
  const arc = ratioValue => {
    const angle = Math.PI * (1 - ratioValue)
    return [cx + r * Math.cos(angle), cy - r * Math.sin(angle)]
  }
  const [sx, sy] = arc(0)
  const [ex, ey] = arc(1)
  const [vx, vy] = arc(ratio)
  const [tx, ty] = thresholdRatio == null ? [0, 0] : arc(thresholdRatio)
  const tone = threshold && value < threshold ? 'var(--bad)' : threshold && value < threshold * 2 ? 'var(--warn)' : 'var(--ok)'
  return (
    <svg className="gauge" viewBox="0 0 200 112" role="img" aria-label={label || 'Balance gauge'}>
      <path d={'M' + sx + ' ' + sy + ' A' + r + ' ' + r + ' 0 0 1 ' + ex + ' ' + ey} fill="none" stroke="var(--line-strong)" strokeWidth="13" strokeLinecap="round" />
      <motion.path
        d={'M' + sx + ' ' + sy + ' A' + r + ' ' + r + ' 0 0 1 ' + vx + ' ' + vy}
        fill="none"
        stroke={tone}
        strokeWidth="13"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
      />
      {thresholdRatio != null && (
        <g>
          <line x1={tx} y1={ty - 9} x2={tx} y2={ty + 9} stroke="var(--ink)" strokeWidth="2.4" />
          <text x="100" y="10" textAnchor="middle" className="gauge-label">Low credit mark</text>
        </g>
      )}
    </svg>
  )
}

export function ReadingsChart({ points }) {
  const [field, setField] = useState('voltage_mv')
  const series = useMemo(() => [{
    label: field === 'voltage_mv' ? 'Voltage' : 'Current',
    color: field === 'voltage_mv' ? '#D97706' : '#16A34A',
    points: (points || []).filter(p => p[field] != null).map(p => ({ t: Date.parse(p.recorded_at), v: Number(p[field]) / 1000 })),
  }], [points, field])
  return (
    <div className="chart">
      <div className="segmented" role="group" aria-label="Measurement">
        {[['voltage_mv', 'Voltage'], ['current_ma', 'Current']].map(([value, labelText]) => (
          <button key={value} type="button" aria-pressed={field === value} onClick={() => setField(value)}>{labelText}</button>
        ))}
      </div>
      <LineChart series={series} unit={field === 'voltage_mv' ? 'V' : 'A'} ariaLabel="Meter readings chart" />
    </div>
  )
}

// Vertical bar chart for session-style data (usage per period).
export function BarChart({ bars, formatValue, ariaLabel = 'Bar chart', color = '#16A34A' }) {
  const clean = (bars || []).filter(b => b && Number.isFinite(b.v))
  if (!clean.length) return <p className="empty chart-empty">No usage recorded in this period yet.</p>
  const max = Math.max(...clean.map(b => b.v), 0.0001)
  const fmt = formatValue || (v => v.toLocaleString('en-NG', { maximumFractionDigits: 2 }))
  // Tiny kWh values read better as watt-hours on the axis.
  const fmtAxis = max < 0.05 && formatValue ? (v => Math.round(v * 1000) + ' Wh') : fmt
  const bw = 720 / clean.length
  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox="0 0 720 240" role="img" aria-label={ariaLabel}>
        {[0.25, 0.5, 0.75, 1].map(f => (
          <g key={f}>
            <line x1="52" x2="704" y1={206 - 180 * f} y2={206 - 180 * f} className="chart-grid" />
            <text x="44" y={210 - 180 * f} textAnchor="end" className="chart-axis">{fmtAxis(max * f)}</text>
          </g>
        ))}
        {clean.map((b, i) => {
          const h = Math.max(2, (b.v / max) * 180)
          return (
            <g key={b.label + i}>
              <motion.rect
                x={52 + i * bw + bw * 0.18}
                y={206 - h}
                width={bw * 0.64}
                height={h}
                rx="4"
                fill={b.color || color}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                style={{ transformOrigin: 'bottom', transformBox: 'fill-box' }}
                transition={{ duration: 0.45, delay: Math.min(i * 0.03, 0.4), ease: 'easeOut' }}
              >
                <title>{b.label}: {fmt(b.v)}</title>
              </motion.rect>
              {(clean.length <= 14 || i % Math.ceil(clean.length / 12) === 0) && (
                <text x={52 + i * bw + bw / 2} y="226" textAnchor="middle" className="chart-axis">{b.label}</text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
