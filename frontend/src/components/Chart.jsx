import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { motion, useReducedMotion } from 'motion/react'
import { dateTime, timeShort } from '../utils'

const W = 720
const H = 260
const PAD = { left: 52, right: 16, top: 14, bottom: 34 }

// v3 series palette: green signal first, then ink and neutrals. Color
// stays signal, never decoration.
export const PASTEL = ['var(--green)', 'var(--ink)', 'var(--amber)', 'var(--faint)', 'var(--ink-2)']

function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1 }
  const ticks = []
  for (let i = 0; i <= count; i++) ticks.push(min + ((max - min) * i) / count)
  return ticks
}

// Multi-series SVG line/area chart with gradient fills, glow, crosshair
// tooltip, keyboard focusable points, direct legend labels and a data
// table fallback.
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
                <stop offset="0%" stopColor={s.color} stopOpacity="0.10" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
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
                  transition={{ duration: 0.9, ease: 'easeOut' }}
                />
              </g>
            )
          })}
          {hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={height - PAD.bottom} className="chart-crosshair" />
              {hoverRows.map(row => (
                <circle key={row.label} cx={x(row.t)} cy={y(row.value)} r="4.5" fill={row.color} className="chart-dot" />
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

export function Sparkline({ values, color = 'var(--green)', width = 120, height = 34, label }) {
  const uid = useId().replaceAll(':', '')
  const clean = (values || []).filter(v => Number.isFinite(v))
  if (clean.length < 2) return null
  const min = Math.min(...clean)
  const max = Math.max(...clean)
  const span = max - min || 1
  const pts = clean.map((v, i) => [(i / (clean.length - 1)) * width, height - 3 - ((v - min) / span) * (height - 6)])
  const line = pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')
  const area = 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ' L' + width + ' ' + height + ' L0 ' + height + ' Z'
  return (
    <svg className="sparkline" width={width} height={height} viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label={label || 'Trend'}>
      <defs>
        <linearGradient id={'spark-' + uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={'url(#spark-' + uid + ')'} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={width} cy={pts.at(-1)[1]} r="3.2" fill={color} />
    </svg>
  )
}

// Semicircular balance gauge with gradient stroke and a dot marker at
// the current value. value and threshold in the same unit (naira).
export function BalanceGauge({ value, threshold, max, label }) {
  const reduce = useReducedMotion()
  const uid = useId().replaceAll(':', '')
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
  const low = threshold && value < threshold
  const warn = threshold && value < threshold * 2
  const gradStops = low
    ? [['0%', 'var(--red)'], ['100%', 'var(--red)']]
    : warn
      ? [['0%', 'var(--amber)'], ['100%', 'var(--amber)']]
      : [['0%', 'var(--green)'], ['100%', 'var(--green)']]
  return (
    <svg className="gauge" viewBox="0 0 200 112" role="img" aria-label={label || 'Balance gauge'}>
      <defs>
        <linearGradient id={'gauge-' + uid} x1="0" y1="0" x2="1" y2="0">
          {gradStops.map(([off, c]) => <stop key={off} offset={off} stopColor={c} />)}
        </linearGradient>
      </defs>
      <path d={'M' + sx + ' ' + sy + ' A' + r + ' ' + r + ' 0 0 1 ' + ex + ' ' + ey} fill="none" stroke="var(--card-2)" strokeWidth="13" strokeLinecap="round" />
      <motion.path
        d={'M' + sx + ' ' + sy + ' A' + r + ' ' + r + ' 0 0 1 ' + vx + ' ' + vy}
        fill="none"
        stroke={'url(#gauge-' + uid + ')'}
        strokeWidth="13"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
      />
      <motion.circle
        cx={vx} cy={vy} r="6.5"
        fill="#fff" stroke="var(--ink)" strokeWidth="2.6"
        initial={reduce ? false : { scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.55, type: 'spring', stiffness: 300, damping: 18 }}
        style={{ transformOrigin: vx + 'px ' + vy + 'px' }}
      />
      {thresholdRatio != null && (
        <g>
          <line x1={tx} y1={ty - 10} x2={tx} y2={ty + 10} stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" />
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
    color: field === 'voltage_mv' ? 'var(--amber)' : 'var(--green)',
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

// Vertical bar chart with rounded caps and a pastel on-brand palette.
export function BarChart({ bars, formatValue, ariaLabel = 'Bar chart', color }) {
  const clean = (bars || []).filter(b => b && Number.isFinite(b.v))
  if (!clean.length) return <p className="empty chart-empty">No usage recorded in this period yet.</p>
  const max = Math.max(...clean.map(b => b.v), 0.0001)
  const fmt = formatValue || (v => v.toLocaleString('en-NG', { maximumFractionDigits: 2 }))
  const fmtAxis = max < 0.05 && formatValue ? (v => Math.round(v * 1000) + ' Wh') : fmt
  const bw = (720 - 52 - 16) / clean.length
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
          const h = Math.max(3, (b.v / max) * 180)
          const w = Math.min(46, bw * 0.62)
          return (
            <g key={b.label + i}>
              <motion.rect
                x={52 + i * bw + (bw - w) / 2}
                y={206 - h}
                width={w}
                height={h}
                rx={Math.min(11, w / 2)}
                fill={b.color || color || PASTEL[i % PASTEL.length]}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                style={{ transformOrigin: 'bottom', transformBox: 'fill-box' }}
                transition={{ duration: 0.5, delay: Math.min(i * 0.04, 0.45), type: 'spring', stiffness: 160, damping: 20 }}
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

// Donut for share-of-total data (sales mix). Segments get pastel colors;
// the center shows the total. Always paired with a labeled list beside it.
export function DonutChart({ segments, centerLabel, centerValue, ariaLabel = 'Share chart' }) {
  const reduce = useReducedMotion()
  const clean = (segments || []).filter(s => s && s.value > 0)
  const total = clean.reduce((sum, s) => sum + s.value, 0)
  if (!total) return null
  const r = 62
  const c = 80
  const circumference = 2 * Math.PI * r
  let acc = 0
  return (
    <svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label={ariaLabel} style={{ flex: 'none' }}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line)" strokeWidth="17" />
      {clean.map((s, i) => {
        const frac = s.value / total
        const dash = Math.max(0, frac * circumference - 3)
        const offset = -acc * circumference
        acc += frac
        return (
          <motion.circle
            key={s.label + i}
            cx={c} cy={c} r={r}
            fill="none"
            stroke={s.color || PASTEL[i % PASTEL.length]}
            strokeWidth="17"
            strokeLinecap="round"
            strokeDasharray={dash + ' ' + circumference}
            transform={'rotate(-90 ' + c + ' ' + c + ')'}
            initial={reduce ? false : { strokeDashoffset: offset + dash }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.8, delay: i * 0.12, ease: 'easeOut' }}
          >
            <title>{s.label}: {Math.round(frac * 100)}%</title>
          </motion.circle>
        )
      })}
      <text x={c} y={c - 2} textAnchor="middle" className="donut-center" fontSize="17">{centerValue}</text>
      <text x={c} y={c + 16} textAnchor="middle" className="donut-sub">{centerLabel}</text>
    </svg>
  )
}

// Clear-sky solar model for the expected generation curve. A bell
// peaking at 13:00 WAT, scaled so the curve passes through the measured
// PV reading at the current hour. The curve is a model, never presented
// as measured history.
export function expectedGenAt(hour, pvNow, nowHour) {
  const bell = h => Math.exp(-Math.pow(h - 13, 2) / (2 * 3.4 * 3.4))
  const base = bell(nowHour)
  const peak = base > 0.05 && pvNow > 0 ? pvNow / base : 6400
  return Math.max(0, peak * bell(hour))
}

export function watHourNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }).formatToParts(date)
  const hour = Number(parts.find(p => p.type === 'hour')?.value || 0)
  const minute = Number(parts.find(p => p.type === 'minute')?.value || 0)
  return hour + minute / 60
}

// Generation and load for one day, 06:00 to 19:00 WAT. Measured
// generation is solid up to the now point; expected generation is
// dashed and labeled. Load is measured points when supplied. Callers
// pass series in hour space: [{ h, v }] with v in watts.
export function GenerationChart({ genMeasured = [], genExpected = [], loadPoints = [], nowHour, pvNow, ariaLabel }) {
  const svgRef = useRef(null)
  const drawnRef = useRef(false)
  const gradId = useId().replace(/[^a-zA-Z0-9]/g, '')
  const GW = 880
  const GH = 300
  const padL = 58
  const padR = 16
  const padT = 18
  const padB = 30
  const x0 = 6
  const x1 = 19
  const allV = [...genMeasured, ...genExpected, ...loadPoints].map(p => p.v)
  const yMax = Math.max(1000, Math.ceil(Math.max(...allV, pvNow || 0, 1) * 1.12 / 1000) * 1000)
  const iw = GW - padL - padR
  const ih = GH - padT - padB
  const X = h => padL + ((h - x0) / (x1 - x0)) * iw
  const Y = v => padT + ih - (v / yMax) * ih
  const path = pts => pts.filter(p => p.h >= x0 && p.h <= x1).map((p, i) => (i ? 'L' : 'M') + X(p.h).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join(' ')
  const measuredPath = genMeasured.length >= 2 ? path(genMeasured) : ''
  const expectedPath = genExpected.length >= 2 ? path(genExpected) : ''
  const loadPath = loadPoints.length >= 2 ? path(loadPoints) : ''
  const areaPath = measuredPath
    ? measuredPath + ' L' + X(Math.min(nowHour, x1)).toFixed(1) + ' ' + Y(0) + ' L' + X(x0) + ' ' + Y(0) + ' Z'
    : ''
  const gridValues = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(yMax * f))
  const nowInRange = nowHour >= x0 && nowHour <= x1
  const nowY = pvNow != null ? Y(pvNow) : null
  const expectedLabelAt = genExpected.length ? genExpected[Math.floor(genExpected.length * 0.72)] : null
  const loadLabelAt = loadPoints.length ? loadPoints.at(-1) : null
  // One draw-in when the series first render: measured and load draw
  // left to right, expected fades in, the now dot lands last. Final
  // states are the default render, so reduced motion and no-JS both
  // show the finished chart.
  useEffect(() => {
    if (drawnRef.current || !svgRef.current) return
    if (!measuredPath && !expectedPath && !loadPath) return
    drawnRef.current = true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const svg = svgRef.current
    const draw = (sel, dur, delay) => {
      const el = svg.querySelector(sel)
      if (!el || typeof el.getTotalLength !== 'function') return
      const len = el.getTotalLength()
      gsap.fromTo(el, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: dur, delay, ease: 'power2.out', clearProps: 'strokeDasharray,strokeDashoffset' })
    }
    draw('.gc-measured', 0.9, 0.05)
    draw('.gc-load', 0.9, 0.15)
    const area = svg.querySelector('.gc-area')
    if (area) gsap.from(area, { opacity: 0, duration: 0.8, delay: 0.35, ease: 'power2.out' })
    const exp = svg.querySelector('.gc-expected')
    if (exp) gsap.from(exp, { opacity: 0, duration: 0.7, delay: 0.55, ease: 'power2.out' })
    const now = svg.querySelector('.gc-now')
    if (now) gsap.from(now, { scale: 0, transformOrigin: 'center', duration: 0.45, delay: 0.85, ease: 'back.out(1.6)' })
  }, [measuredPath, expectedPath, loadPath])

  return (
    <div className="chart-box">
      <svg ref={svgRef} viewBox={'0 0 ' + GW + ' ' + GH} role="img" aria-label={ariaLabel || 'Line chart of solar generation and load from 06:00 to 19:00 WAT. Measured generation is solid up to now, expected generation is dashed after now.'}>
        <defs>
          <linearGradient id={'gc-grad-' + gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="gc-stop-a" />
            <stop offset="100%" className="gc-stop-b" />
          </linearGradient>
        </defs>
        {gridValues.map(v => (
          <g key={v}>
            <line x1={padL} y1={Y(v)} x2={GW - padR} y2={Y(v)} className="gc-grid" strokeWidth="1" />
            <text x={padL - 8} y={Y(v) + 4} textAnchor="end" fontSize="11" className="gc-label">{v === 0 ? '0' : (Math.round(v / 100) / 10) + 'k W'}</text>
          </g>
        ))}
        {[6, 9, 12, 15, 18].map(h => (
          <text key={h} x={X(h)} y={GH - 8} textAnchor="middle" fontSize="11" className="gc-label">{h < 10 ? '0' + h : h}</text>
        ))}
        {areaPath && <path d={areaPath} className="gc-area" fill={'url(#gc-grad-' + gradId + ')'} />}
        {loadPath && <path d={loadPath} className="gc-load" fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />}
        {expectedPath && <path d={expectedPath} className="gc-expected" fill="none" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />}
        {measuredPath && <path d={measuredPath} className="gc-measured" fill="none" strokeWidth="2.25" strokeLinecap="round" />}
        {nowInRange && nowY != null && (
          <g className="gc-now">
            <circle cx={X(nowHour)} cy={nowY} r="4" className="gc-now-dot" strokeWidth="2" />
            <text x={X(nowHour) + 10} y={nowY - 8} fontSize="11.5" fontWeight="600" className="gc-now-label">now</text>
          </g>
        )}
        {expectedLabelAt && <text x={X(expectedLabelAt.h)} y={Y(expectedLabelAt.v) - 10} fontSize="11.5" className="gc-label">expected</text>}
        {loadLabelAt && <text x={Math.min(X(loadLabelAt.h), GW - padR - 34)} y={Y(loadLabelAt.v) - 8} fontSize="11.5" className="gc-label">load</text>}
      </svg>
    </div>
  )
}

// GitHub-style daily usage heatmap built from meter reading history.
// points: [{ t, wh }] cumulative watt-hours. Renders the last 12 weeks;
// days without readings stay empty cells, honestly.
export function UsageHeatmap({ points }) {
  const cells = useMemo(() => {
    const sorted = [...(points || [])].filter(p => p && Number.isFinite(p.t) && Number.isFinite(p.wh)).sort((a, b) => a.t - b.t)
    const byDay = new Map()
    for (let i = 1; i < sorted.length; i++) {
      const delta = Math.max(0, sorted[i].wh - sorted[i - 1].wh)
      const day = new Date(sorted[i].t)
      day.setHours(0, 0, 0, 0)
      const key = day.getTime()
      byDay.set(key, (byDay.get(key) || 0) + delta)
    }
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    // Align to the Sunday 12 weeks back so columns are whole weeks.
    const start = new Date(today)
    start.setDate(start.getDate() - start.getDay() - 7 * 11)
    const out = []
    const max = Math.max(...byDay.values(), 1)
    for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const key = d.getTime()
      const wh = byDay.get(key)
      const level = wh == null ? 0 : wh <= 0 ? 1 : Math.min(4, 1 + Math.floor((wh / max) * 3.999))
      out.push({ key, wh, level, date: new Date(d) })
    }
    return out
  }, [points])

  const activeDays = cells.filter(c => c.wh != null).length
  return (
    <div>
      <div className="heatmap" role="img" aria-label={'Daily energy usage heatmap for the last 12 weeks. ' + activeDays + ' days have readings.'}>
        {cells.map(cell => (
          <span
            key={cell.key}
            className={'heat-cell' + (cell.level ? ' heat-' + cell.level : '')}
            title={cell.wh == null
              ? dateTime.format(cell.date).split(' at ')[0] + ': no readings'
              : dateTime.format(cell.date).split(' at ')[0] + ': ' + (cell.wh / 1000).toFixed(2) + ' kWh'}
          />
        ))}
      </div>
      <div className="heat-legend" aria-hidden="true">
        <span>Less</span>
        <span className="heat-cell" />
        <span className="heat-cell heat-1" />
        <span className="heat-cell heat-2" />
        <span className="heat-cell heat-3" />
        <span className="heat-cell heat-4" />
        <span>More</span>
        <span style={{ marginLeft: 10 }}>{activeDays} of {cells.length} days have readings</span>
      </div>
    </div>
  )
}
