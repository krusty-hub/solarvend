import React, { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'

// Konva energy-flow scene: sun and panels feed an inverter, which feeds
// homes and charges a battery. Particles travel the wires at a speed set
// by live power. Used on the landing hero and the dashboard energy panel.
// Konva is dynamically imported; with reduced motion a single static
// frame is drawn. Animation pauses while the tab is hidden.

const W = 720
const H = 340

const COL = {
  amber: '#FFB224',
  amber2: '#FF8A3D',
  volt: '#4ADE80',
  mint: '#6EE7B7',
  sky: '#7DD3FC',
  ink: '#E8EDF7',
  muted: '#94A3B8',
  panelFill: 'rgba(255,255,255,0.05)',
  panelLine: 'rgba(255,255,255,0.16)',
  wire: 'rgba(148,163,184,0.35)',
}

function pointAlong(points, t) {
  let total = 0
  const segs = []
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0]
    const dy = points[i][1] - points[i - 1][1]
    const len = Math.hypot(dx, dy)
    segs.push(len)
    total += len
  }
  let d = ((t % 1) + 1) % 1 * total
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i]) {
      const f = segs[i] ? d / segs[i] : 0
      return [
        points[i][0] + (points[i + 1][0] - points[i][0]) * f,
        points[i][1] + (points[i + 1][1] - points[i][1]) * f,
      ]
    }
    d -= segs[i]
  }
  return points[points.length - 1]
}

export function EnergyScene({ pv = 0, load = 0, soc = 0, inverterStatus = 'online', illustration = false, ariaLabel }) {
  const hostRef = useRef(null)
  const stateRef = useRef({ pv, load, soc, inverterStatus })
  const nodesRef = useRef(null)
  const reduce = useReducedMotion()
  stateRef.current = { pv, load, soc, inverterStatus }

  useEffect(() => {
    let stage = null
    let anim = null
    let cancelled = false
    let onVis = null
    const host = hostRef.current
    if (!host) return undefined

    import('konva').then(mod => {
      if (cancelled || !hostRef.current) return
      const Konva = mod.default || mod
      const width = host.clientWidth || W
      const scale = width / W
      stage = new Konva.Stage({ container: host, width, height: H * scale })
      const layer = new Konva.Layer()
      stage.add(layer)
      const root = new Konva.Group({ scaleX: scale, scaleY: scale })
      layer.add(root)

      const nodes = {}
      nodesRef.current = nodes

      // Backdrop grid dots.
      for (let gx = 30; gx < W; gx += 44) {
        for (let gy = 24; gy < H; gy += 44) {
          root.add(new Konva.Circle({ x: gx, y: gy, radius: 1.4, fill: 'rgba(148,163,184,0.16)' }))
        }
      }

      // Wires (drawn first, particles ride on top).
      const wirePV = [[196, 108], [300, 108]]
      const wireLoad = [[452, 108], [548, 108]]
      const wireBatt = [[376, 158], [376, 236]]
      const wire = pts => new Konva.Line({
        points: pts.flat(), stroke: COL.wire, strokeWidth: 2.5, lineCap: 'round',
      })
      root.add(wire(wirePV), wire(wireLoad), wire(wireBatt))

      // Sun with rotating rays.
      const sun = new Konva.Group({ x: 96, y: 74 })
      const rays = new Konva.Group()
      for (let i = 0; i < 8; i++) {
        rays.add(new Konva.Line({
          points: [0, -34, 0, -46], stroke: COL.amber, strokeWidth: 3.4, lineCap: 'round',
          rotation: i * 45, opacity: 0.85,
        }))
      }
      sun.add(rays)
      sun.add(new Konva.Circle({ radius: 27, fill: COL.amber, shadowColor: COL.amber, shadowBlur: 26, shadowOpacity: 0.55 }))
      sun.add(new Konva.Circle({ x: -7, y: -7, radius: 16, fill: '#FFD166', opacity: 0.75 }))
      root.add(sun)
      nodes.rays = rays
      nodes.sun = sun

      // Panel array under the sun.
      const panel = new Konva.Group({ x: 52, y: 128 })
      panel.add(new Konva.Line({
        points: [0, 26, 14, 0, 96, 0, 88, 26], closed: true,
        fill: 'rgba(125,211,252,0.14)', stroke: COL.sky, strokeWidth: 2,
      }))
      panel.add(new Konva.Line({ points: [26, 1, 22, 25], stroke: COL.sky, strokeWidth: 1.4, opacity: 0.7 }))
      panel.add(new Konva.Line({ points: [54, 1, 50, 25], stroke: COL.sky, strokeWidth: 1.4, opacity: 0.7 }))
      panel.add(new Konva.Line({ points: [2, 13, 92, 13], stroke: COL.sky, strokeWidth: 1.4, opacity: 0.7 }))
      panel.add(new Konva.Line({ points: [48, 26, 48, 38], stroke: COL.muted, strokeWidth: 2.4 }))
      panel.add(new Konva.Line({ points: [36, 39, 60, 39], stroke: COL.muted, strokeWidth: 2.4, lineCap: 'round' }))
      root.add(panel)

      const label = (x, y, text, size = 13, fill = COL.muted, weight = 'normal') => new Konva.Text({
        x, y, text, fontSize: size, fontFamily: 'Inter, sans-serif', fill, fontStyle: weight, align: 'center', width: 170, offsetX: 85,
      })
      const valueLabel = (x, y) => new Konva.Text({
        x, y, text: '', fontSize: 19, fontFamily: 'Sora, Inter, sans-serif', fontStyle: 'bold',
        fill: COL.ink, align: 'center', width: 170, offsetX: 85,
      })
      root.add(label(100, 186, 'Solar PV'))
      nodes.pvValue = valueLabel(100, 202)
      root.add(nodes.pvValue)

      // Inverter box with sine wave.
      const inv = new Konva.Group({ x: 300, y: 58 })
      inv.add(new Konva.Rect({
        width: 152, height: 100, cornerRadius: 16,
        fill: COL.panelFill, stroke: COL.panelLine, strokeWidth: 1.6,
        shadowColor: '#000', shadowBlur: 14, shadowOpacity: 0.3,
      }))
      inv.add(new Konva.Line({
        points: [22, 44, 40, 26, 58, 52, 76, 26, 94, 52, 112, 26, 130, 44],
        stroke: COL.mint, strokeWidth: 2.6, lineCap: 'round', lineJoin: 'round', tension: 0.4,
      }))
      inv.add(new Konva.Text({
        x: 76, y: 62, text: 'Inverter', fontSize: 12.5, fontFamily: 'Inter, sans-serif',
        fill: COL.muted, align: 'center', width: 152, offsetX: 76,
      }))
      nodes.invValue = new Konva.Text({
        x: 76, y: 76, text: '', fontSize: 16, fontFamily: 'Sora, Inter, sans-serif', fontStyle: 'bold',
        fill: COL.ink, align: 'center', width: 152, offsetX: 76,
      })
      inv.add(nodes.invValue)
      root.add(inv)
      nodes.invWave = inv.children[1]

      // Homes (load).
      const homes = new Konva.Group({ x: 548, y: 52 })
      const house = (x, s, lit) => {
        const g = new Konva.Group({ x, y: 30, scaleX: s, scaleY: s })
        g.add(new Konva.Line({
          points: [-26, 22, 0, -8, 26, 22], stroke: COL.ink, strokeWidth: 2.6, lineCap: 'round', lineJoin: 'round',
        }))
        g.add(new Konva.Rect({ x: -19, y: 22, width: 38, height: 30, cornerRadius: 3, fill: COL.panelFill, stroke: COL.panelLine, strokeWidth: 1.6 }))
        const win = new Konva.Rect({
          x: -6, y: 30, width: 12, height: 12, cornerRadius: 2.5,
          fill: lit ? COL.amber : 'rgba(148,163,184,0.3)',
          shadowColor: COL.amber, shadowBlur: lit ? 12 : 0, shadowOpacity: 0.7,
        })
        g.add(win)
        return { g, win }
      }
      const h1 = house(16, 0.92, true)
      const h2 = house(72, 1.1, true)
      const h3 = house(128, 0.85, false)
      homes.add(h1.g, h2.g, h3.g)
      root.add(homes)
      nodes.windows = [h1.win, h2.win, h3.win]
      root.add(label(620, 170, 'Homes and load'))
      nodes.loadValue = valueLabel(620, 186)
      root.add(nodes.loadValue)

      // Battery.
      const batt = new Konva.Group({ x: 318, y: 236 })
      batt.add(new Konva.Rect({
        width: 116, height: 56, cornerRadius: 13,
        fill: COL.panelFill, stroke: COL.panelLine, strokeWidth: 1.6,
      }))
      batt.add(new Konva.Rect({ x: 118, y: 18, width: 7, height: 20, cornerRadius: 3, fill: COL.panelLine }))
      nodes.battFill = new Konva.Rect({ x: 5, y: 5, width: 60, height: 46, cornerRadius: 9, fill: COL.sky, opacity: 0.9 })
      batt.add(nodes.battFill)
      nodes.battText = new Konva.Text({
        x: 58, y: 28, text: '', fontSize: 17, fontFamily: 'Sora, Inter, sans-serif', fontStyle: 'bold',
        fill: '#06202E', align: 'center', width: 116, offsetX: 58, offsetY: 10,
      })
      batt.add(nodes.battText)
      root.add(batt)
      root.add(label(376, 304, 'Battery'))
      nodes.battState = label(376, 320, '', 12)
      root.add(nodes.battState)

      // Particles.
      const mkParticles = (pts, color, count, radius) => {
        const list = []
        for (let i = 0; i < count; i++) {
          const c = new Konva.Circle({
            radius, fill: color, shadowColor: color, shadowBlur: 9, shadowOpacity: 0.8,
          })
          root.add(c)
          list.push({ node: c, offset: i / count })
        }
        return { pts, list }
      }
      nodes.pvFlow = mkParticles(wirePV, COL.amber, 5, 4)
      nodes.loadFlow = mkParticles(wireLoad, COL.mint, 5, 4)
      nodes.battFlow = mkParticles(wireBatt, COL.sky, 4, 3.6)

      const update = () => {
        const s = stateRef.current
        nodes.pvValue.text(Math.round(s.pv).toLocaleString('en-NG') + ' W')
        nodes.loadValue.text(Math.round(s.load).toLocaleString('en-NG') + ' W')
        nodes.invValue.text(s.inverterStatus === 'online' ? 'Online' : String(s.inverterStatus || 'Unknown'))
        const socClamped = Math.max(0, Math.min(100, s.soc || 0))
        nodes.battFill.width(Math.max(6, (106 * socClamped) / 100))
        nodes.battText.text(Math.round(socClamped) + '%')
        nodes.battState.text(s.pv > s.load ? 'Charging from surplus PV' : 'Supplying the load')
        nodes.windows[2].fill(s.load > 0 ? COL.amber : 'rgba(148,163,184,0.3)')
        nodes.windows[2].shadowBlur(s.load > 0 ? 12 : 0)
      }
      update()
      nodes.update = update

      const place = (flow, speed, time, reverse) => {
        flow.list.forEach(p => {
          const t = reverse ? 1 - ((time * speed + p.offset) % 1) : (time * speed + p.offset) % 1
          const [x, y] = pointAlong(flow.pts, t)
          p.node.position({ x, y })
        })
      }

      if (reduce) {
        place(nodes.pvFlow, 0.25, 0.4, false)
        place(nodes.loadFlow, 0.25, 0.4, false)
        place(nodes.battFlow, 0.25, 0.4, stateRef.current.pv <= stateRef.current.load)
        layer.draw()
      } else {
        anim = new Konva.Animation(frame => {
          const time = frame.time / 1000
          const s = stateRef.current
          const pvSpeed = 0.12 + Math.min(0.5, (s.pv || 0) / 9000)
          const loadSpeed = 0.12 + Math.min(0.5, (s.load || 0) / 4000)
          place(nodes.pvFlow, pvSpeed, time, false)
          place(nodes.loadFlow, loadSpeed, time, false)
          place(nodes.battFlow, 0.2, time, s.pv <= s.load)
          nodes.rays.rotation((time * 14) % 360)
          const pulse = 1 + Math.sin(time * 2.1) * 0.035
          nodes.sun.scale({ x: pulse, y: pulse })
          nodes.invWave.opacity(0.65 + Math.sin(time * 3) * 0.3)
          nodes.windows[0].opacity(0.85 + Math.sin(time * 1.7) * 0.15)
        }, layer)
        anim.start()
        onVis = () => {
          if (document.visibilityState === 'hidden') anim.stop()
          else anim.start()
        }
        document.addEventListener('visibilitychange', onVis)
      }

      const ro = new ResizeObserver(() => {
        if (!hostRef.current || !stage) return
        const w2 = hostRef.current.clientWidth || W
        stage.width(w2)
        stage.height(H * (w2 / W))
        root.scale({ x: w2 / W, y: w2 / W })
        layer.draw()
      })
      ro.observe(host)
      nodes.ro = ro
    }).catch(() => {})

    return () => {
      cancelled = true
      if (onVis) document.removeEventListener('visibilitychange', onVis)
      if (nodesRef.current?.ro) nodesRef.current.ro.disconnect()
      if (anim) anim.stop()
      if (stage) stage.destroy()
      nodesRef.current = null
    }
  }, [reduce])

  useEffect(() => {
    if (nodesRef.current?.update) nodesRef.current.update()
  }, [pv, load, soc, inverterStatus])

  return (
    <div
      className="scene-wrap"
      role="img"
      aria-label={ariaLabel || ('Energy flow. Solar PV ' + Math.round(pv) + ' watts, load ' + Math.round(load) + ' watts, battery ' + Math.round(soc) + ' percent, inverter ' + inverterStatus + '.')}
    >
      <div ref={hostRef} style={{ width: '100%' }} />
      {illustration && <span className="scene-caption">Product illustration</span>}
    </div>
  )
}
