// Locally authored Lottie animations for SolarVend (no external assets).
// Sun pulse (landing/login), success check (top-up and agent receipt),
// meter gauge (empty states). Each is small hand-built vector JSON.

const AMBER = [1, 0.7, 0.14, 1]
const AMBER2 = [1, 0.54, 0.24, 1]
const VOLT = [0.29, 0.87, 0.5, 1]
const SKY = [0.49, 0.83, 0.99, 1]
const MUTED = [0.58, 0.64, 0.72, 1]

const ease = { i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } }

function layer(ind, name, shapes, ks = {}, op = 90) {
  return {
    ddd: 0, ind, ty: 4, nm: name, sr: 1,
    ks: {
      o: ks.o || { a: 0, k: 100 },
      r: ks.r || { a: 0, k: 0 },
      p: ks.p || { a: 0, k: [100, 100, 0] },
      a: ks.a || { a: 0, k: [0, 0, 0] },
      s: ks.s || { a: 0, k: [100, 100, 100] },
    },
    ao: 0, shapes, ip: 0, op, st: 0, bm: 0,
  }
}

function group(name, items) {
  return { ty: 'gr', nm: name, it: [...items, { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }] }
}

const fill = (c, o = 100) => ({ ty: 'fl', c: { a: 0, k: c }, o: { a: 0, k: o } })
const stroke = (c, w, o = 100, dash) => ({
  ty: 'st', c: { a: 0, k: c }, o: { a: 0, k: o }, w: { a: 0, k: w }, lc: 2, lj: 2,
  ...(dash ? { d: [{ n: 'd', nm: 'dash', v: { a: 0, k: dash[0] } }, { n: 'g', nm: 'gap', v: { a: 0, k: dash[1] } }, { n: 'o', nm: 'offset', v: { a: 0, k: 0 } }] } : {}),
})
const ellipse = (w, h, x = 0, y = 0) => ({ ty: 'el', p: { a: 0, k: [x, y] }, s: { a: 0, k: [w, h] } })
const rect = (w, h, r, x = 0, y = 0) => ({ ty: 'rc', p: { a: 0, k: [x, y] }, s: { a: 0, k: [w, h] }, r: { a: 0, k: r } })
const path = (points, closed = false) => ({
  ty: 'sh',
  ks: {
    a: 0,
    k: {
      i: points.map(() => [0, 0]),
      o: points.map(() => [0, 0]),
      v: points,
      c: closed,
    },
  },
})
const trim = (startFrame, endFrame, from = 0, to = 100) => ({
  ty: 'tm',
  s: { a: 0, k: 0 },
  e: { a: 1, k: [{ t: startFrame, s: [from], e: [to], ...ease }, { t: endFrame, s: [to] }] },
  o: { a: 0, k: 0 },
})

export const sunPulse = {
  v: '5.7.4', fr: 30, ip: 0, op: 90, w: 200, h: 200, nm: 'SolarVend sun pulse', ddd: 0, assets: [],
  layers: [
    layer(1, 'rays', [
      group('rays', [ellipse(150, 150), stroke(AMBER, 7, 85, [4, 15])]),
    ], {
      r: { a: 1, k: [{ t: 0, s: [0], e: [45], ...ease }, { t: 45, s: [45], e: [0], ...ease }, { t: 90, s: [0] }] },
    }),
    layer(2, 'glow ring', [
      group('glow', [ellipse(104, 104), stroke(AMBER2, 3, 55)]),
    ], {
      s: { a: 1, k: [{ t: 0, s: [92, 92, 100], e: [112, 112, 100], ...ease }, { t: 45, s: [112, 112, 100], e: [92, 92, 100], ...ease }, { t: 90, s: [92, 92, 100] }] },
      o: { a: 1, k: [{ t: 0, s: [80], e: [30], ...ease }, { t: 45, s: [30], e: [80], ...ease }, { t: 90, s: [80] }] },
    }),
    layer(3, 'sun core', [
      group('core', [ellipse(76, 76), fill(AMBER)]),
      group('core inner', [ellipse(52, 52, -6, -6), fill([1, 0.82, 0.35, 1], 70)]),
    ], {
      s: { a: 1, k: [{ t: 0, s: [94, 94, 100], e: [105, 105, 100], ...ease }, { t: 45, s: [105, 105, 100], e: [94, 94, 100], ...ease }, { t: 90, s: [94, 94, 100] }] },
    }),
  ],
}

export const successCheck = {
  v: '5.7.4', fr: 30, ip: 0, op: 75, w: 200, h: 200, nm: 'SolarVend success check', ddd: 0, assets: [],
  layers: [
    layer(1, 'ring', [
      group('ring', [ellipse(132, 132), stroke(VOLT, 9), trim(0, 20)]),
    ], {}, 75),
    layer(2, 'ring fill', [
      group('fill', [ellipse(132, 132), fill(VOLT, 14)]),
    ], {
      o: { a: 1, k: [{ t: 0, s: [0], e: [100], ...ease }, { t: 22, s: [100] }] },
      s: { a: 1, k: [{ t: 0, s: [70, 70, 100], e: [100, 100, 100], ...ease }, { t: 22, s: [100, 100, 100] }] },
    }, 75),
    layer(3, 'check', [
      group('check', [path([[-30, 2], [-9, 22], [32, -20]]), stroke(VOLT, 11), trim(14, 32)]),
    ], {}, 75),
    layer(4, 'sparkles', [
      group('s1', [ellipse(9, 9, -62, -48), fill(AMBER)]),
      group('s2', [ellipse(7, 7, 60, -38), fill(SKY)]),
      group('s3', [ellipse(6, 6, 52, 52), fill(AMBER2)]),
      group('s4', [ellipse(5, 5, -56, 44), fill(VOLT)]),
    ], {
      o: { a: 1, k: [{ t: 26, s: [0], e: [100], ...ease }, { t: 38, s: [100], e: [0], ...ease }, { t: 55, s: [0] }] },
      s: { a: 1, k: [{ t: 26, s: [40, 40, 100], e: [110, 110, 100], ...ease }, { t: 40, s: [110, 110, 100] }] },
    }, 75),
  ],
}

export const meterEmpty = {
  v: '5.7.4', fr: 30, ip: 0, op: 120, w: 200, h: 200, nm: 'SolarVend meter gauge', ddd: 0, assets: [],
  layers: [
    layer(1, 'body', [
      group('body', [rect(120, 92, 16, 0, 6), stroke(MUTED, 6, 90)]),
      group('base', [path([[-52, 62], [52, 62]]), stroke(MUTED, 6, 90)]),
    ], {}, 120),
    layer(2, 'arc', [
      group('arc', [path([[-36, 24], [-30, -6], [-12, -24], [12, -24], [30, -6], [36, 24]]), stroke(SKY, 5, 80)]),
    ], {}, 120),
    layer(3, 'needle', [
      group('needle', [rect(6, 46, 3, 0, -18), fill(AMBER)]),
      group('hub', [ellipse(13, 13, 0, 4), fill(AMBER2)]),
    ], {
      p: { a: 0, k: [100, 104, 0] },
      a: { a: 0, k: [0, 4, 0] },
      r: { a: 1, k: [{ t: 0, s: [-34], e: [30], ...ease }, { t: 60, s: [30], e: [-34], ...ease }, { t: 120, s: [-34] }] },
    }, 120),
  ],
}
