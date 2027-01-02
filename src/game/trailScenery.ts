import * as THREE from 'three'
import { box, mesh } from './materials'
import { taperGeo } from './pixel'
import { glowTexture } from './packets'
import { canvasTexture } from './level'
import { TRAIL_WATER_Y } from './trailTerrain'
import { GLADE_S0, GLADE_Y, PLATEAU_END, riverW, riverX } from './trailPath'

const GLADE_S0_LOCAL = GLADE_S0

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

// ------------------------------------------------------------------ парящие островки
/**
 * Маленькие парящие острова с деревцами и кустами: висят по бокам подъёма и над озером.
 * Это обычные меши — оптимизатор склеивает их в крупные куски по чанкам.
 */
export function buildIslets(ctx: ScenCtx, spots: { x: number; y: number; z: number; w: number }[]) {
  const { group, rand } = ctx
  const bushGeo = new THREE.IcosahedronGeometry(1, 0)
  for (const sp of spots) {
    const g = buildRockBody(rand, { w: sp.w, down: sp.w * 1.3 + 2.5, round: true, end: 0.3 })
    g.position.set(sp.x, sp.y, sp.z)
    g.rotation.y = rand() * 6.28
    const r = sp.w / 2
    const nb = 2 + Math.floor(rand() * 3)
    for (let b = 0; b < nb; b++) {
      const a = rand() * 6.28
      const rr = rand() * r * 0.7
      const k = 0.4 + rand() * 0.45
      const bm = mesh(bushGeo, GREENS[Math.floor(rand() * GREENS.length)], Math.cos(a) * rr, k * 0.5, Math.sin(a) * rr, g, { flat: true })
      bm.scale.set(k * 1.2, k * 0.8, k)
      bm.rotation.y = rand() * 3
    }
    const roll = rand()
    if (sp.w > 3.2 && roll < 0.7) {
      const tx = (rand() - 0.5) * r * 0.6
      const tz = (rand() - 0.5) * r * 0.6
      const big = Math.min(1.5, 0.7 + sp.w * 0.12)
      if (roll < 0.4) {
        mesh(new THREE.CylinderGeometry(0.16 * big, 0.26 * big, 1.9 * big, 6), 0x7a4a2c, tx, 0.95 * big, tz, g)
        const col = rand() < 0.35 ? ACCENT[Math.floor(rand() * ACCENT.length)] : GREENS[Math.floor(rand() * GREENS.length)]
        const c1 = mesh(bushGeo, col, tx, 2.5 * big, tz, g, { flat: true, emissive: 0x335544, ei: 0.35 })
        c1.scale.set(1.3 * big, 1.05 * big, 1.3 * big)
        const c2 = mesh(bushGeo, col, tx + 0.5 * big, 3.3 * big, tz, g, { flat: true, emissive: 0x335544, ei: 0.35 })
        c2.scale.set(0.85 * big, 0.75 * big, 0.85 * big)
      } else {
        mesh(new THREE.CylinderGeometry(0.12 * big, 0.2 * big, 1.2 * big, 5), 0x6b4423, tx, 0.6 * big, tz, g)
        ;[1.2, 0.9, 0.6].forEach((rad, i) => mesh(new THREE.ConeGeometry(rad * big, 1.5 * big, 7), PINE[i % 3], tx, (1.5 + i * 0.95) * big, tz, g, { flat: true, emissive: 0x114433, ei: 0.3 }))
      }
    }
    // россыпь цветов
    for (let f = 0; f < 3; f++) {
      const a = rand() * 6.28
      const rr = r * (0.3 + rand() * 0.55)
      const fl = mesh(new THREE.OctahedronGeometry(0.12, 0), FLOWER[Math.floor(rand() * FLOWER.length)], Math.cos(a) * rr, 0.3, Math.sin(a) * rr, g, { plain: true })
      fl.castShadow = false
    }
    group.add(g)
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

// ------------------------------------------------------------------ река и водопад
/**
 * Река берёт начало на самом краю карты (у подножия дальних гор), извивается по всей лужайке
 * мимо домика Филина, утёнка и прудика, и падает с обрыва водопадом.
 * Одна лента по профилю рельефа с бегущей текстурой (один draw call), подмоченные берега,
 * камни, камыши и цветы у воды, пена на кромке, заводь и брызги у подножия.
 * На дальнем конце вода плавно растворяется в дымке (альфа по вершинам).
 */
export function buildRiver(ctx: ScenCtx) {
  const { group, updaters, terrain, rand } = ctx
  const tex = canvasTexture(64, 128, (c) => {
    const g = c.createLinearGradient(0, 0, 64, 0)
    g.addColorStop(0, '#7fdcff')
    g.addColorStop(0.5, '#c8f4ff')
    g.addColorStop(1, '#7fdcff')
    c.fillStyle = g
    c.fillRect(0, 0, 64, 128)
    for (let i = 0; i < 34; i++) {
      c.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.5})`
      const w = 1 + Math.random() * 3
      c.fillRect(Math.random() * 64, Math.random() * 128, w, 10 + Math.random() * 40)
    }
  })
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping

  // точки оси: от подножия обрыва вверх по течению до самого истока (gs = -z)
  const GS_FOOT = 183.4
  const samples: number[] = []
  for (let gs = GS_FOOT; gs < 208; gs += 0.6) samples.push(gs)
  for (let gs = 208; gs < PLATEAU_END; gs += 2.6) samples.push(gs)
  samples.push(PLATEAU_END)
  const FADE0 = PLATEAU_END - 70
  const x0 = riverX(GS_FOOT)

  /** лента по оси реки; widen — запас по ширине (берег), lift — подъём над землёй */
  const ribbon = (widen: number, lift: number, alphaMul: number, fade: boolean) => {
    const pos: number[] = []
    const uv: number[] = []
    const col: number[] = []
    const idx: number[] = []
    let run = 0
    let prev: [number, number, number] | null = null
    samples.forEach((gs, k) => {
      const z = -gs
      const cx = riverX(gs)
      const onCliff = gs < GLADE_S0_LOCAL - 0.2
      // касательная: для ширины по нормали к течению
      const dx = riverX(gs + 0.5) - riverX(gs - 0.5)
      const len = Math.hypot(dx, 1)
      const nx = 1 / len
      const nz = dx / len
      const w = (riverW(gs) + widen) / 2
      const far = Math.max(0, (gs - 250) / (PLATEAU_END - 250))
      const y = terrain(cx, z) + (onCliff ? 0.35 : lift + far * 0.22)
      const zz = z + (onCliff ? 0.6 : 0)
      if (prev) run += Math.hypot(y - prev[1], zz - prev[2], cx - prev[0])
      prev = [cx, y, zz]
      pos.push(cx - nx * w, y, zz - nz * w, cx + nx * w, y, zz + nz * w)
      uv.push(0, run / 5, 1, run / 5)
      const a = alphaMul * (fade ? 1 - Math.max(0, (gs - FADE0) / (PLATEAU_END - FADE0)) : 1)
      col.push(1, 1, 1, a, 1, 1, 1, a)
      if (k > 0) {
        const a0 = (k - 1) * 2
        idx.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3)
      }
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
    geo.setIndex(idx)
    geo.computeBoundingSphere()
    return geo
  }
  // мокрый берег под водой
  const bank = new THREE.Mesh(
    ribbon(1.5, 0.045, 0.55, true),
    new THREE.MeshBasicMaterial({ color: 0x3f7a44, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
  )
  bank.userData.noMerge = true
  bank.renderOrder = 1
  group.add(bank)
  const water = new THREE.Mesh(
    ribbon(0, 0.075, 0.9, true),
    new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  )
  water.castShadow = false
  water.receiveShadow = false
  water.userData.noMerge = true
  water.renderOrder = 2
  group.add(water)

  // пена на самой кромке обрыва
  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(riverW(GLADE_S0_LOCAL) + 0.9, 0.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
  )
  foam.position.set(x0, GLADE_Y + 0.11, -(GLADE_S0_LOCAL + 0.35))
  foam.userData.noMerge = true
  foam.renderOrder = 3
  group.add(foam)

  // заводь и брызги у подножия
  const by = Math.max(terrain(x0, -GS_FOOT), TRAIL_WATER_Y) + 0.06
  const pool = new THREE.Mesh(new THREE.CircleGeometry(3.4, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))
  pool.position.set(x0, by, -GS_FOOT + 1.2)
  pool.userData.noMerge = true
  group.add(pool)
  const mist: THREE.Sprite[] = []
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xe8fbff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }))
    sp.position.set(x0 + (i - 1) * 1.1, by + 0.9 + i * 0.3, -GS_FOOT + 0.7)
    sp.scale.setScalar(4.2)
    group.add(sp)
    mist.push(sp)
  }
  updaters.push((t) => {
    tex.offset.y = t * 0.85
    mist.forEach((sp, i) => {
      const k = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 2.1)
      ;(sp.material as THREE.SpriteMaterial).opacity = 0.3 + 0.3 * k
      sp.scale.setScalar(3.6 + k * 1.6)
    })
  })

  // ---- берега: камни, камыши, цветочки (вокруг домика и прудика — гуще, дальше — реже)
  const rockGeo = new THREE.DodecahedronGeometry(1, 0)
  const reedTop = new THREE.CylinderGeometry(0.06, 0.06, 0.32, 6)
  const PONDS = { a: 265, b: 273 } // здесь стоит прудик: берег украшен в trailDecor
  for (let gs = 193; gs < 340; gs += gs < 290 ? 1.9 : 3.4) {
    if (gs > PONDS.a && gs < PONDS.b) continue
    for (const side of [-1, 1]) {
      if (rand() < 0.22) continue
      const gj = gs + (rand() - 0.5) * 1.6
      const off = riverW(gj) / 2 + 0.25 + rand() * 1.0
      const x = riverX(gj) + side * off
      const z = -gj
      const y = terrain(x, z)
      const r = rand()
      if (r < 0.42) {
        const sc = 0.32 + rand() * 0.5
        const m = mesh(rockGeo, rand() < 0.5 ? 0x9b95bd : 0x8d8aa8, x, y + sc * 0.25, z, group, { flat: true })
        m.scale.set(sc * (0.9 + rand() * 0.5), sc * 0.62, sc * (0.8 + rand() * 0.4))
        m.rotation.set(rand() * 0.4, rand() * 3, rand() * 0.4)
      } else if (r < 0.74) {
        for (let k = 0; k < 4; k++) {
          const rx = x + (rand() - 0.5) * 0.7
          const rz = z + (rand() - 0.5) * 0.7
          const h = 1.0 + rand() * 0.8
          box(0.04, h, 0.04, 0x4a9a3a, rx, y + h / 2, rz, group, { plain: true })
          if (k % 2 === 0) mesh(reedTop, 0x6b3f22, rx, y + h + 0.05, rz, group, { plain: true }).castShadow = false
        }
      } else {
        for (let k = 0; k < 3; k++) {
          const f = mesh(new THREE.OctahedronGeometry(0.13, 0), FLOWER[Math.floor(rand() * FLOWER.length)], x + (rand() - 0.5) * 0.9, y + 0.3, z + (rand() - 0.5) * 0.9, group, { plain: true })
          f.castShadow = false
        }
      }
    }
  }
  // кувшинки на спокойных плёсах
  for (let gs = 230; gs < 330; gs += 17 + rand() * 9) {
    const cx = riverX(gs)
    for (let k = 0; k < 3; k++) {
      const a = rand() * 6.28
      const d = rand() * riverW(gs) * 0.3
      const pad = mesh(new THREE.CircleGeometry(0.34, 9).rotateX(-Math.PI / 2), 0x3fbf5a, cx + Math.cos(a) * d, terrain(cx, -gs) + 0.13, -gs + Math.sin(a) * 1.4, group, { plain: true })
      pad.castShadow = false
      if (k === 0) {
        const fl = mesh(new THREE.OctahedronGeometry(0.11, 0), 0xff9ad0, cx + Math.cos(a) * d, terrain(cx, -gs) + 0.22, -gs + Math.sin(a) * 1.4, group, { plain: true, emissive: 0x7a2a5a, ei: 0.4 })
        fl.castShadow = false
      }
    }
  }
}
