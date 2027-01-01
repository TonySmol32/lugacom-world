import * as THREE from 'three'
import { box, mat, mesh } from './materials'
import { taperGeo } from './pixel'
import { glowTexture } from './packets'

// =====================================================================
//  Декорации «Тропы Филина»: скальные платформы-столбы, лес по склонам ущелья,
//  полки-садики на стенах, пыльца и бабочки.
// =====================================================================

type Upd = (t: number, dt: number, focus: THREE.Vector3) => void

export interface ScenCtx {
  group: THREE.Group
  updaters: Upd[]
  rand: () => number
  terrain: (x: number, z: number) => number
  /** ось тропы по x в зависимости от s */
  cx: (s: number) => number
}

const ROCK = [0x8f89ab, 0x7e7899, 0xa39cbb, 0x6f6a8c, 0xa8977f, 0x8a7d6e]
const VINE = [0x3f9a47, 0x2f8a4a, 0x57b84a]
const GREENS = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a]
const PINE = [0x1f8a5a, 0x2aa86a, 0x35c27a]
const ACCENT = [0xe05ab0, 0x7a52d6, 0xff9ad0, 0xffb347]
const FLOWER = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0x4fd8ff]

export interface RockOpts {
  w: number
  d?: number
  /** толщина скалы под поверхностью (столб до воды — большая) */
  down: number
  /** круглая (остров с грибом) */
  round?: boolean
  /** во сколько раз сужается низ */
  end?: number
}

/**
 * Платформа в виде куска скалы: мшистая «шапка» сверху (поверхность строго плоская, по ней ходят),
 * слоистая каменная порода со сколами, валуны по бокам, лианы и кристаллы. Начало координат — центр верха.
 */
export function buildRockBody(rand: () => number, o: RockOpts): THREE.Group {
  const g = new THREE.Group()
  const d = o.d ?? o.w
  const moss = 0x5aab4a
  if (o.round) {
    const r = o.w / 2
    mesh(new THREE.CylinderGeometry(r + 0.16, r + 0.04, 0.32, 10), moss, 0, -0.16, 0, g, { flat: true })
    mesh(new THREE.CylinderGeometry(r - 0.3, r - 0.3, 0.05, 10), 0x86e070, 0, 0.025, 0, g, { flat: true }).castShadow = false
  } else {
    box(o.w + 0.3, 0.3, d + 0.3, moss, 0, -0.15, 0, g)
    box(o.w - 0.5, 0.05, d - 0.5, 0x86e070, 0, 0.025, 0, g).castShadow = false
  }

  const edgePoint = (inset = 0.1) => {
    if (o.round) {
      const a = rand() * Math.PI * 2
      const r = o.w / 2 + 0.05 - inset
      return { x: Math.cos(a) * r, z: Math.sin(a) * r }
    }
    const t = rand() - 0.5
    if (rand() < 0.5) return { x: t * (o.w + 0.2), z: (rand() < 0.5 ? -1 : 1) * (d / 2 + 0.1 - inset) }
    return { x: (rand() < 0.5 ? -1 : 1) * (o.w / 2 + 0.1 - inset), z: t * (d + 0.2) }
  }

  // слои породы: каждый чуть повёрнут и сужается книзу
  const n = Math.max(2, Math.round(o.down / 1.7))
  const endS = o.end ?? (o.down > 6 ? 0.42 : 0.62)
  const k = Math.pow(endS, 1 / n)
  let y = -0.3
  let ww = o.w + 0.1
  let dd = d + 0.1
  const pick = Math.floor(rand() * ROCK.length)
  for (let i = 0; i < n; i++) {
    const h = (o.down / n) * (0.8 + rand() * 0.4)
    const col = ROCK[(pick + i + (rand() < 0.3 ? 1 : 0)) % ROCK.length]
    const rot = (rand() - 0.5) * (i === 0 ? 0.16 : 0.5)
    const jx = i === 0 ? 0 : (rand() - 0.5) * 0.35
    const jz = i === 0 ? 0 : (rand() - 0.5) * 0.35
    const geo = o.round ? new THREE.CylinderGeometry(ww / 2, (ww * 0.93) / 2, h, 8) : taperGeo(ww, h, dd, { bottom: 0.9, bottomZ: 0.9 })
    const m = mesh(geo, col, jx, y - h / 2, jz, g, { flat: true })
    m.rotation.y = rot
    if (i > 0 && rand() < 0.45) {
      const a = rand() * Math.PI * 2
      const b = mesh(new THREE.DodecahedronGeometry(1, 0), ROCK[Math.floor(rand() * ROCK.length)], Math.cos(a) * ww * 0.5, y - h * 0.5, Math.sin(a) * dd * 0.5, g, { flat: true })
      const s = 0.4 + rand() * 0.55
      b.scale.set(s * 1.2, s * 0.9, s * 1.2)
      b.rotation.set(rand(), rand() * 3, rand())
    }
    y -= h
    ww *= k
    dd *= k
  }
  const tipH = Math.max(1.5, ww * 1.6)
  const tip = mesh(new THREE.ConeGeometry(Math.max(0.5, ww * 0.42), tipH, 6), ROCK[pick], 0, y - tipH / 2, 0, g, { flat: true })
  tip.rotation.x = Math.PI

  // лианы под краем шапки
  const nv = o.down > 6 ? 5 : 3
  for (let i = 0; i < nv; i++) {
    const p = edgePoint(0)
    const len = 0.8 + rand() * (o.down > 6 ? 3.2 : 1.6)
    const col = VINE[Math.floor(rand() * VINE.length)]
    box(0.07, len, 0.07, col, p.x, -0.3 - len / 2, p.z, g, { plain: true }).castShadow = false
    for (let l = 0; l < 3; l++) {
      const lf = mesh(new THREE.IcosahedronGeometry(0.13 + rand() * 0.06, 0), col, p.x + (rand() - 0.5) * 0.12, -0.35 - rand() * len, p.z + (rand() - 0.5) * 0.12, g, { flat: true })
      lf.scale.y = 0.7
      lf.castShadow = false
    }
  }
  // травинки, пара цветочков и кристаллы по краю — сверху только мелочи (не мешают ходить)
  const nt = o.round ? 5 : 3 + Math.round((o.w * d) / 10)
  for (let i = 0; i < nt; i++) {
    const p = edgePoint(0.22)
    for (let b = 0; b < 3; b++) {
      const bl = mesh(new THREE.ConeGeometry(0.07, 0.34 + rand() * 0.2, 4), GREENS[Math.floor(rand() * GREENS.length)], p.x + (b - 1) * 0.08, 0.17, p.z + (rand() - 0.5) * 0.08, g, { plain: true })
      bl.rotation.z = (b - 1) * 0.3
      bl.castShadow = false
    }
  }
  if (rand() < 0.5) {
    const p = edgePoint(0.3)
    const f = mesh(new THREE.OctahedronGeometry(0.11, 0), FLOWER[Math.floor(rand() * FLOWER.length)], p.x, 0.32, p.z, g, { plain: true })
    f.castShadow = false
  }
  if (rand() < 0.55) {
    const p = edgePoint(0.18)
    for (let c = 0; c < 3; c++) {
      const cr = mesh(new THREE.OctahedronGeometry(0.16, 0), 0x59e0ff, p.x + (c - 1) * 0.2, 0.28 + (c === 1 ? 0.1 : 0), p.z + (rand() - 0.5) * 0.15, g, { emissive: 0x2aa8ff, ei: 0.9, plain: true })
      cr.scale.y = 2.1
      cr.castShadow = false
    }
  }
  return g
}

// ------------------------------------------------------------------ лес по склонам и полки на стенах
export function buildWallForest(ctx: ScenCtx, s0: number, s1: number, wallTop: (s: number) => number) {
  const { group, rand, terrain, cx } = ctx
  const X = (s: number, lat: number) => cx(s) + lat

  // --- деревья на склонах
  interface Spot {
    x: number
    y: number
    z: number
    sc: number
    col: number
    pine: boolean
  }
  const spots: Spot[] = []
  for (let s = s0; s < s1; s += 3.0 + rand() * 1.8) {
    for (const side of [-1, 1]) {
      for (let row = 0; row < 6; row++) {
        const ss = s + rand() * 2.4
        const lat = side * (11.4 + row * 3.4 + rand() * 1.8)
        const x = X(ss, lat)
        const z = -ss
        const y = terrain(x, z)
        if (y < 2.5) continue
        const far = row >= 3
        const sc = (far ? 1.3 : 0.9) + rand() * 0.7
        const pine = rand() < 0.38
        const col = pine ? PINE[Math.floor(rand() * PINE.length)] : rand() < 0.2 ? ACCENT[Math.floor(rand() * ACCENT.length)] : GREENS[Math.floor(rand() * GREENS.length)]
        spots.push({ x, y, z, sc, col, pine })
      }
    }
  }
  const broad = spots.filter((p) => !p.pine)
  const pines = spots.filter((p) => p.pine)
  const o = new THREE.Object3D()
  const tc = new THREE.Color()
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.7, 1, 7), mat(0x7a4a2c), spots.length)
  const blobs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(0xffffff, { flat: true, emissive: 0x335544, ei: 0.35 }), Math.max(1, broad.length * 3))
  const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), mat(0xffffff, { flat: true, emissive: 0x114433, ei: 0.3 }), Math.max(1, pines.length * 3))
  let ti = 0
  broad.forEach((t, i) => {
    const th = 3.2 * t.sc
    o.rotation.set(0, 0, 0)
    o.position.set(t.x, t.y + th / 2 - 0.3, t.z)
    o.scale.set(t.sc, th, t.sc)
    o.updateMatrix()
    trunks.setMatrixAt(ti++, o.matrix)
    const base = t.y + th + 0.2
    const parts: [number, number, number, number, number][] = [
      [0, 0.8 * t.sc, 0, 2.2 * t.sc, 1.8 * t.sc],
      [0.4 * t.sc, 2.2 * t.sc, -0.2 * t.sc, 1.4 * t.sc, 1.2 * t.sc],
      [-1.3 * t.sc, 0.5 * t.sc, 0.5 * t.sc, 1.3 * t.sc, 1.0 * t.sc],
    ]
    parts.forEach((p, k) => {
      o.position.set(t.x + p[0], base + p[1], t.z + p[2])
      o.scale.set(p[3], p[4], p[3])
      o.rotation.set(0, rand() * 3, 0)
      o.updateMatrix()
      blobs.setMatrixAt(i * 3 + k, o.matrix)
      blobs.setColorAt(i * 3 + k, tc.setHex(t.col).offsetHSL(0, 0, (rand() - 0.5) * 0.06))
    })
  })
  pines.forEach((t, i) => {
    const h = 1.7 * t.sc
    o.rotation.set(0, 0, 0)
    o.position.set(t.x, t.y + h / 2 - 0.3, t.z)
    o.scale.set(0.8 * t.sc, h, 0.8 * t.sc)
    o.updateMatrix()
    trunks.setMatrixAt(ti++, o.matrix)
    ;[2.0, 1.55, 1.1].forEach((rad, k) => {
      o.position.set(t.x, t.y + h + (0.6 + k * 1.5) * t.sc, t.z)
      o.scale.set(rad * t.sc, 2.4 * t.sc, rad * t.sc)
      o.rotation.set(0, rand() * 3, 0)
      o.updateMatrix()
      cones.setMatrixAt(i * 3 + k, o.matrix)
      cones.setColorAt(i * 3 + k, tc.setHex(t.col).offsetHSL(0, 0, k * 0.03 + (rand() - 0.5) * 0.04))
    })
  })
  trunks.count = ti
  blobs.count = broad.length * 3
  cones.count = pines.length * 3
  trunks.castShadow = blobs.castShadow = cones.castShadow = true
  group.add(trunks, blobs, cones)

  // --- полки-садики, вросшие в стены: кусты, деревца, кристаллы, лианы
  const wallLat = (s: number, side: number, h: number) => {
    for (let al = 6.4; al < 24; al += 0.12) if (terrain(X(s, side * al), -s) >= h) return al
    return -1
  }
  const bushGeo = new THREE.IcosahedronGeometry(1, 0)
  let k = 0
  for (let s = s0 + 3; s < s1 - 3; s += 6 + rand() * 4) {
    const first = k++ % 2 ? 1 : -1
    for (const sd of rand() < 0.55 ? [first] : [first, -first]) {
      const top = wallTop(s)
      const h = 3 + rand() * Math.max(2, top * 0.8 - 3)
      const al = wallLat(s, sd, h)
      if (al < 0) continue
      const sx = X(s, sd * (al - 0.35))
      const sz = -s
      const g = new THREE.Group()
      g.position.set(sx, h, sz)
      const w = 3.0 + rand() * 1.6
      const d = 2.2 + rand() * 1.3
      box(w + 0.2, 0.3, d + 0.2, 0x5aab4a, 0, -0.15, 0, g)
      const under = mesh(taperGeo(w, 1.7, d, { bottom: 0.45, bottomZ: 0.5 }), ROCK[Math.floor(rand() * ROCK.length)], 0, -1.15, 0, g, { flat: true })
      under.rotation.y = (rand() - 0.5) * 0.4
      // кусты
      const nb = 2 + Math.floor(rand() * 3)
      for (let b = 0; b < nb; b++) {
        const sc = 0.55 + rand() * 0.6
        const bm = mesh(bushGeo, GREENS[Math.floor(rand() * GREENS.length)], (rand() - 0.5) * (w - 0.8), sc * 0.55, (rand() - 0.5) * (d - 0.6), g, { flat: true })
        bm.scale.set(sc * 1.1, sc * 0.8, sc)
        bm.rotation.y = rand() * 3
      }
      // деревце
      if (rand() < 0.5) {
        const tx = (rand() - 0.5) * (w - 1.2)
        const tz = (rand() - 0.5) * (d - 1.2)
        mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.7, 6), 0x7a4a2c, tx, 0.85, tz, g)
        const col = rand() < 0.35 ? ACCENT[Math.floor(rand() * ACCENT.length)] : GREENS[Math.floor(rand() * GREENS.length)]
        const cr = mesh(bushGeo, col, tx, 2.15, tz, g, { flat: true, emissive: 0x335544, ei: 0.35 })
        cr.scale.set(1.1, 0.95, 1.1)
      }
      // кристаллы данных
      if (rand() < 0.5) {
        const cxp = (rand() - 0.5) * (w - 0.8)
        for (let c = 0; c < 3; c++) {
          const cr = mesh(new THREE.OctahedronGeometry(0.18, 0), c % 2 ? 0x59ffa0 : 0x59e0ff, cxp + (c - 1) * 0.22, 0.32 + (c === 1 ? 0.12 : 0), d * 0.2 + (rand() - 0.5) * 0.2, g, { emissive: 0x2aa8ff, ei: 0.9, plain: true })
          cr.scale.y = 2.2
          cr.castShadow = false
        }
      }
      // лианы с передней (обращённой к тропе) кромки
      const nv = 3 + Math.floor(rand() * 3)
      for (let v = 0; v < nv; v++) {
        const len = 1 + rand() * 3
        const vx = -sd * (w / 2) + (rand() - 0.5) * 0.4
        const vz = (rand() - 0.5) * d
        const col = VINE[Math.floor(rand() * VINE.length)]
        box(0.07, len, 0.07, col, vx, -0.3 - len / 2, vz, g, { plain: true }).castShadow = false
        const lf = mesh(bushGeo, col, vx, -0.3 - len, vz, g, { flat: true })
        lf.scale.set(0.16, 0.13, 0.16)
        lf.castShadow = false
      }
      group.add(g)
    }
  }
}

// ------------------------------------------------------------------ пыльца
/** Золотистая пыльца плавает в воздухе вокруг героя (мировая решётка, замкнутая вокруг него) */
export function buildPollen(ctx: ScenCtx, N = 120) {
  const { group, updaters, rand } = ctx
  const RX = 34
  const RY = 12
  const RZ = 46
  const bx = new Float32Array(N)
  const by = new Float32Array(N)
  const bz = new Float32Array(N)
  const vx = new Float32Array(N)
  const vy = new Float32Array(N)
  const vz = new Float32Array(N)
  const ph = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    bx[i] = rand() * RX
    by[i] = rand() * RY
    bz[i] = rand() * RZ
    vx[i] = (rand() - 0.5) * 0.35
    vy[i] = 0.05 + rand() * 0.12
    vz[i] = (rand() - 0.5) * 0.3
    ph[i] = rand() * 10
  }
  const pos = new Float32Array(N * 3)
  const col = new Float32Array(N * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const mt = new THREE.PointsMaterial({ size: 0.36, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  const pts = new THREE.Points(geo, mt)
  pts.frustumCulled = false
  group.add(pts)
  const base = [new THREE.Color(0xfff1a8), new THREE.Color(0xffe07a), new THREE.Color(0xffffff), new THREE.Color(0xffd0f0)]
  const wrap = (d: number, R: number) => d - R * Math.floor(d / R + 0.5)
  updaters.push((t, _dt, f) => {
    for (let i = 0; i < N; i++) {
      const wx = bx[i] + vx[i] * t + Math.sin(t * 0.6 + ph[i]) * 0.9
      const wy = by[i] + vy[i] * t + Math.sin(t * 0.9 + ph[i] * 2) * 0.35
      const wz = bz[i] + vz[i] * t + Math.cos(t * 0.5 + ph[i]) * 0.9
      pos[i * 3] = f.x + wrap(wx - f.x, RX)
      pos[i * 3 + 1] = f.y + 1.4 + wrap(wy - (f.y + 1.4), RY)
      pos[i * 3 + 2] = f.z + wrap(wz - f.z, RZ)
      const c = base[i % base.length]
      const tw = 0.45 + 0.55 * Math.max(0, Math.sin(t * 1.7 + ph[i] * 3))
      col[i * 3] = c.r * tw
      col[i * 3 + 1] = c.g * tw
      col[i * 3 + 2] = c.b * tw
    }
    geo.attributes.position.needsUpdate = true
    geo.attributes.color.needsUpdate = true
  })
}

// ------------------------------------------------------------------ бабочки
export function buildButterflies(ctx: ScenCtx, spots: { x: number; y: number; z: number }[]) {
  const { group, updaters, rand } = ctx
  const N = spots.length
  const wing = new THREE.BufferGeometry()
  wing.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0.02, 0, 0.34, 0.22, 0, 0.3, -0.14, 0, 0, 0.02, 0, 0.3, -0.14, 0, 0.06, -0.22, 0]), 3),
  )
  wing.computeVertexNormals()
  const im = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), N * 2)
  im.frustumCulled = false
  const palette = [0xff9ad0, 0xffd84a, 0x59e0ff, 0xffffff, 0xb48cff, 0xff8a3d]
  const tc = new THREE.Color()
  const P = spots.map((s, i) => ({
    ...s,
    r: 1.6 + rand() * 2.2,
    w: 0.35 + rand() * 0.3,
    ph: rand() * 10,
    fl: 15 + rand() * 6,
    col: palette[i % palette.length],
  }))
  P.forEach((b, i) => {
    im.setColorAt(i * 2, tc.setHex(b.col))
    im.setColorAt(i * 2 + 1, tc.setHex(b.col))
  })
  group.add(im)
  const body = new THREE.Matrix4()
  const wm = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const pos = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  updaters.push((t) => {
    for (let i = 0; i < N; i++) {
      const b = P[i]
      const a = t * b.w + b.ph
      const px = b.x + Math.cos(a) * b.r
      const pz = b.z + Math.sin(a * 1.3) * b.r
      const py = b.y + Math.sin(a * 2.1) * 0.7
      const dx = -Math.sin(a) * b.r * b.w
      const dz = Math.cos(a * 1.3) * 1.3 * b.r * b.w
      q.setFromAxisAngle(up, Math.atan2(dx, dz))
      pos.set(px, py, pz)
      body.compose(pos, q, one)
      const flap = 0.25 + Math.abs(Math.sin(t * b.fl + b.ph)) * 1.0
      wm.makeRotationZ(flap)
      im.setMatrixAt(i * 2, body.clone().multiply(wm))
      wm.makeRotationZ(-flap).scale(new THREE.Vector3(-1, 1, 1))
      im.setMatrixAt(i * 2 + 1, body.clone().multiply(wm))
    }
    im.instanceMatrix.needsUpdate = true
  })
}
