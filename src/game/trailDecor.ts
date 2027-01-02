import * as THREE from 'three'
import { box, lerp, mat, mesh, smooth, type MatOpts } from './materials'
import { glowTexture } from './packets'
import type { Collider } from './level'
import type { OccluderFader } from './camFade'
import { riverW, riverX } from './trailPath'

// =====================================================================
//  Опушка Филина: декорации вокруг дома на вершине «Тропы Филина».
//  Мощёная дорожка и площадка у двери, палисадник с калиткой, клумбы,
//  флажки и шарики, фонари, деревья по краям (прозрачнеют, если загораживают героя),
//  большое дерево у дома, прудик с утёнком, светлячки и дым из трубы.
//  Всё, что стоит на пути героя, — либо низкое и плоское, либо с коллайдером.
// =====================================================================

export interface GladeCtx {
  group: THREE.Group
  colliders: Collider[]
  updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[]
  fader: OccluderFader
  rand: () => number
  /** высота опушки */
  y: number
  /** начало опушки по s */
  s0: number
  /** дом Филина (его дети прозрачнеют вместе с ним) */
  house: THREE.Group
  /** центр дома в мире */
  hx: number
  hz: number
}

const PINKS = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff, 0xff7a7a]

export function buildGladeDecor(c: GladeCtx) {
  const { group, colliders, updaters, fader, rand, y: Y, s0, house, hx, hz } = c
  const fz = hz + 8.4 // линия палисадника
  const GATE = 2.2 // полуширина калитки
  const pathLat = (s: number) => lerp(Math.sin(s * 0.2) * 0.5, hx, smooth(214, 250, s))
  const glowMat = (col: number, op: number) =>
    new THREE.SpriteMaterial({ map: glowTexture(), color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })
  const glow = (x: number, y: number, z: number, col: number, size: number, op = 0.65) => {
    const s = new THREE.Sprite(glowMat(col, op))
    s.position.set(x, y, z)
    s.scale.setScalar(size)
    group.add(s)
    return s
  }
  const solidCyl = (x: number, z: number, r: number) => colliders.push({ type: 'cyl', x, z, r, top: 1000, solid: true })
  const solidBox = (x: number, z: number, hw: number, hd: number) => colliders.push({ type: 'box', x, z, hw, hd, top: 1000, solid: true })

  // ---------------------------------------------------------------- цветы (общий инстанс-меш)
  const FL: { x: number; y: number; z: number; col: number; sc: number }[] = []
  const flowerPatch = (cx: number, cz: number, rx: number, rz: number, n: number, y = Y) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2
      const d = Math.sqrt(rand())
      FL.push({ x: cx + Math.cos(a) * rx * d, z: cz + Math.sin(a) * rz * d, y, col: PINKS[Math.floor(rand() * PINKS.length)], sc: 0.9 + rand() * 0.7 })
    }
  }

  // ---------------------------------------------------------------- дорожка из плиток и площадка у двери
  const stoneGeo = new THREE.CylinderGeometry(1, 1.08, 0.1, 7)
  const stoneCols = [0xb8bdd6, 0xc6c2dc, 0xaab2d0, 0xd3cde6]
  for (let s = s0 + 2, i = 0; s < 252.5; s += 1.9 + rand() * 0.7, i++) {
    const lat = pathLat(s) + (i % 2 ? 0.34 : -0.34) + (rand() - 0.5) * 0.2
    const r = 0.5 + rand() * 0.26
    const m = mesh(stoneGeo, stoneCols[i % 4], lat, Y + 0.04, -s, group, { flat: true })
    m.scale.set(r, 1, r * (0.85 + rand() * 0.3))
    m.rotation.y = rand() * 3
    m.castShadow = false
    // цветочки по краям дорожки
    if (i % 6 === 0) flowerPatch(lat + (i % 12 === 0 ? 1.4 : -1.4), -s, 0.7, 0.9, 2)
  }
  const plazaZ = hz + 6.0
  mesh(new THREE.CylinderGeometry(3.3, 3.4, 0.07, 28), 0xd9d3ea, hx, Y + 0.035, plazaZ, group, { flat: true }).castShadow = false
  mesh(new THREE.RingGeometry(2.15, 2.55, 32).rotateX(-Math.PI / 2), 0xa59fce, hx, Y + 0.078, plazaZ, group, { flat: true }).castShadow = false
  mesh(new THREE.CircleGeometry(1.25, 24).rotateX(-Math.PI / 2), 0xf0c9e0, hx, Y + 0.08, plazaZ, group, { flat: true }).castShadow = false
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    mesh(new THREE.CircleGeometry(0.28, 6).rotateX(-Math.PI / 2), i % 2 ? 0xffd84a : 0x8fe8ff, hx + Math.cos(a) * 1.7, Y + 0.082, plazaZ + Math.sin(a) * 1.7, group, { flat: true, plain: true }).castShadow = false
  }

  // ---------------------------------------------------------------- палисадник
  const WHITE = 0xf8f2e4
  const fence = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const g = new THREE.Group()
    g.position.set(x0, Y, z0)
    g.rotation.y = Math.atan2(x1 - x0, z1 - z0)
    const np = Math.max(1, Math.round(len / 0.3))
    for (let i = 0; i <= np; i++) box(0.05, i % 2 ? 0.86 : 0.98, 0.15, WHITE, 0, 0.47, (i / np) * len, g)
    for (const yy of [0.3, 0.7]) box(0.06, 0.09, len, WHITE, -0.05, yy, len / 2, g)
    const nposts = Math.max(1, Math.round(len / 1.6))
    for (let i = 0; i <= nposts; i++) {
      box(0.15, 1.1, 0.15, 0xe9e0ce, 0, 0.55, (i / nposts) * len, g)
      box(0.2, 0.07, 0.2, 0xe05a8a, 0, 1.13, (i / nposts) * len, g)
    }
    group.add(g)
  }
  fence(hx - GATE, fz, -11.7, fz)
  fence(hx + GATE, fz, -0.3, fz)
  fence(-0.3, fz, -0.3, hz + 4.0)
  solidBox((-11.7 + hx - GATE) / 2, fz, (hx - GATE + 11.7) / 2, 0.1)
  solidBox((hx + GATE - 0.3) / 2, fz, (-0.3 - hx - GATE) / 2, 0.1)
  solidBox(-0.3, (fz + hz + 4.0) / 2, 0.1, (fz - hz - 4.0) / 2)

  // столбы калитки с фонариками (прозрачнеют, если камера оказывается прямо за ними)
  const gateTop: THREE.Vector3[] = []
  for (const sx of [-1, 1]) {
    const x = hx + sx * GATE
    const pg = new THREE.Group()
    box(0.34, 2.6, 0.34, 0xe9e0ce, x, Y + 1.3, fz, pg)
    box(0.5, 0.12, 0.5, 0xe05a8a, x, Y + 2.64, fz, pg)
    box(0.3, 0.34, 0.3, 0xffe9a0, x, Y + 2.9, fz, pg, { emissive: 0xffc54a, ei: 1.1, plain: true })
    box(0.42, 0.08, 0.42, 0x3a2a60, x, Y + 3.13, fz, pg)
    group.add(pg)
    fader.add(pg, { kind: 'cyl', x, z: fz, r: 0.3, bottom: Y, top: Y + 3.3 }, 0.18)
    glow(x, Y + 2.9, fz, 0xffd98a, 2.6)
    gateTop.push(new THREE.Vector3(x, Y + 2.5, fz))
    solidCyl(x, fz, 0.2)
  }

  // ---------------------------------------------------------------- флажки
  const flagGeo = new THREE.ShapeGeometry(
    (() => {
      const s = new THREE.Shape()
      s.moveTo(-0.17, 0)
      s.lineTo(0.17, 0)
      s.lineTo(0, -0.4)
      s.closePath()
      return s
    })(),
  )
  const flagCols = [0xff5fa8, 0xffd84a, 0x59e0ff, 0x7dffb0, 0xb48cff, 0xff8a3d]
  const bunting = (a: THREE.Vector3, b: THREE.Vector3, sag: number, nf: number) => {
    const at = (u: number) => new THREE.Vector3(lerp(a.x, b.x, u), lerp(a.y, b.y, u) - sag * 4 * u * (1 - u), lerp(a.z, b.z, u))
    const SEG = 12
    let prev = at(0)
    for (let i = 1; i <= SEG; i++) {
      const p = at(i / SEG)
      const len = prev.distanceTo(p)
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, len), mat(0x6b4a3a, { plain: true }))
      r.position.copy(prev).add(p).multiplyScalar(0.5)
      r.lookAt(p)
      group.add(r)
      prev = p
    }
    const ang = Math.atan2(-(b.z - a.z), b.x - a.x)
    for (let k = 0; k < nf; k++) {
      const p = at((k + 0.5) / nf)
      const f = new THREE.Mesh(flagGeo, mat(flagCols[k % flagCols.length], { plain: true, side: THREE.DoubleSide }))
      f.position.set(p.x, p.y - 0.02, p.z)
      f.rotation.y = ang
      group.add(f)
    }
  }
  bunting(gateTop[0], gateTop[1], 0.42, 11)
  bunting(gateTop[0], new THREE.Vector3(hx - 4.15, Y + 3.95, hz + 3.6), 0.5, 8)
  bunting(gateTop[1], new THREE.Vector3(hx + 4.15, Y + 3.95, hz + 3.6), 0.5, 8)

  // воздушные шарики у калитки
  const balloonGeo = new THREE.SphereGeometry(0.4, 10, 8)
  const balloon = (px: number, py: number, pz: number, col: number, len: number, ph: number) => {
    const g = new THREE.Group()
    g.position.set(px, py, pz)
    box(0.015, len, 0.015, 0xffffff, 0, len / 2, 0, g, { plain: true })
    const b = mesh(balloonGeo, col, 0, len + 0.42, 0, g, { plain: true, emissive: col, ei: 0.3 })
    b.scale.y = 1.18
    b.castShadow = false
    group.add(g)
    updaters.push((t) => {
      g.rotation.z = Math.sin(t * 0.9 + ph) * 0.1
      g.rotation.x = Math.cos(t * 0.7 + ph) * 0.08
    })
  }
  balloon(hx - GATE - 0.1, Y + 3.2, fz + 0.1, 0xff5fa8, 1.6, 0)
  balloon(hx - GATE + 0.1, Y + 3.2, fz - 0.1, 0xffd84a, 2.2, 1.7)
  balloon(hx + GATE + 0.1, Y + 3.2, fz + 0.1, 0x59e0ff, 1.9, 3.1)
  balloon(hx + GATE - 0.1, Y + 3.2, fz - 0.1, 0xb48cff, 2.5, 4.4)
  balloon(hx + GATE, Y + 3.2, fz, 0x7dffb0, 1.4, 5.3)

  // ---------------------------------------------------------------- клумбы в палисаднике
  const bed = (cx: number, cz: number, w: number, d: number) => {
    const g = new THREE.Group()
    g.position.set(cx, Y, cz)
    for (const sz of [-1, 1]) box(w, 0.22, 0.12, 0x8a5a36, 0, 0.11, sz * (d / 2), g)
    for (const sx of [-1, 1]) box(0.12, 0.22, d, 0x8a5a36, sx * (w / 2), 0.11, 0, g)
    box(w - 0.1, 0.16, d - 0.1, 0x4a2f1e, 0, 0.08, 0, g)
    group.add(g)
    flowerPatch(cx, cz, w / 2 - 0.2, d / 2 - 0.12, Math.round(w * d * 5), Y + 0.08)
  }
  bed(hx - 4.6, fz - 0.95, 3.2, 1.0)
  bed(hx + 3.3, fz - 0.95, 1.6, 1.0)
  flowerPatch(hx - 3.0, hz + 5.3, 0.9, 0.6, 2)
  flowerPatch(hx + 2.7, hz + 5.6, 0.9, 0.6, 2)

  // ---------------------------------------------------------------- дом: ящики с цветами, плющ, флюгер
  for (const sx of [-1, 1]) {
    box(1.5, 0.3, 0.38, 0x8a5a36, sx * 2.7, 2.16, 3.86, house)
    box(1.4, 0.05, 0.3, 0x4a2f1e, sx * 2.7, 2.33, 3.86, house)
    for (let i = 0; i < 7; i++) {
      const fx = sx * 2.7 + (i - 3) * 0.2
      box(0.04, 0.22, 0.04, 0x2e8a3a, fx, 2.45, 3.86, house, { plain: true })
      const h = mesh(new THREE.OctahedronGeometry(0.13, 0), PINKS[(i + (sx > 0 ? 3 : 0)) % PINKS.length], fx, 2.62 + (i % 2) * 0.05, 3.9, house, { plain: true })
      h.castShadow = false
    }
  }
  for (let i = 0; i < 9; i++) {
    const z = -2.8 + i * 0.7 + rand() * 0.3
    const h = 1.3 + rand() * 2.2
    box(0.08, h, 0.12, 0x2f9e4a, 4.06, 0.5 + h / 2, z, house)
    for (let k = 0; k < 3; k++) {
      const l = box(0.08, 0.3, 0.3, k % 2 ? 0x39d27d : 0x2f9e4a, 4.1, 0.7 + rand() * h, z + (rand() - 0.5) * 0.4, house)
      l.rotation.x = rand() * 1.2
    }
  }
  // флюгер-сова на коньке
  box(0.07, 1.6, 0.07, 0x3a2a60, 0, 10.2, 0.2, house)
  box(1.2, 0.06, 0.06, 0x3a2a60, 0, 10.55, 0.2, house)
  box(0.55, 0.6, 0.1, 0xf3dcae, 0, 11.2, 0.2, house)
  for (const sx of [-1, 1]) {
    box(0.14, 0.24, 0.1, 0x5b3f9a, sx * 0.18, 11.6, 0.2, house)
    box(0.13, 0.13, 0.12, 0xffc400, sx * 0.13, 11.3, 0.26, house, { emissive: 0xffc400, ei: 0.8, plain: true })
  }

  // дым из трубы
  const smoke: THREE.Mesh[] = []
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 7, 5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: true }))
    m.castShadow = false
    group.add(m)
    smoke.push(m)
  }
  updaters.push((t) => {
    smoke.forEach((m, i) => {
      const u = (t * 0.18 + i / smoke.length) % 1
      m.position.set(hx - 2.4 + u * 2.4 + Math.sin(u * 6 + i) * 0.3, Y + 10.4 + u * 5.5, hz - 1.8 + Math.cos(u * 4 + i) * 0.25)
      m.scale.setScalar(0.5 + u * 1.9)
      ;(m.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI) * 0.42
    })
  })

  // ---------------------------------------------------------------- деревья
  const blobGeo = new THREE.IcosahedronGeometry(1, 0)
  const trunkGeo = new THREE.CylinderGeometry(0.42, 0.7, 1, 7)
  const coneGeo = new THREE.ConeGeometry(1, 1, 8)
  const greens = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a]
  const pinks = [0xff9ad0, 0xffb3de, 0xf77fbd]
  const addTree = (kind: number, x: number, z: number, sc: number) => {
    const tg = new THREE.Group()
    const part = (geo: THREE.BufferGeometry, col: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number, o: MatOpts = {}) => {
      const m = new THREE.Mesh(geo, mat(col, o))
      m.position.set(px, py, pz)
      m.scale.set(sx, sy, sz)
      m.rotation.y = rand() * 3
      m.castShadow = true
      tg.add(m)
    }
    let h = 3.2 * sc
    let r = 2.3 * sc
    if (kind === 0) {
      part(trunkGeo, 0x7a4a2c, x, Y + h / 2 - 0.3, z, sc, h, sc)
      const b = Y + h + 0.2
      const col = greens[Math.floor(rand() * greens.length)]
      part(blobGeo, col, x, b + 0.8 * sc, z, 2.2 * sc, 1.8 * sc, 2.2 * sc, { flat: true, emissive: 0x335544, ei: 0.35 })
      part(blobGeo, col, x + 0.4 * sc, b + 2.2 * sc, z - 0.2 * sc, 1.4 * sc, 1.2 * sc, 1.4 * sc, { flat: true, emissive: 0x335544, ei: 0.35 })
      part(blobGeo, greens[1], x - 1.3 * sc, b + 0.5 * sc, z + 0.5 * sc, 1.3 * sc, 1.0 * sc, 1.3 * sc, { flat: true, emissive: 0x335544, ei: 0.35 })
    } else if (kind === 1) {
      h = 2.8 * sc
      part(trunkGeo, 0x6b4a3a, x, Y + h / 2 - 0.3, z, sc * 0.9, h, sc * 0.9)
      const b = Y + h + 0.2
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + rand()
        const rr = i === 0 ? 0 : 1.2 * sc
        part(blobGeo, pinks[i % 3], x + Math.cos(a) * rr, b + (i === 0 ? 1.1 : 0.6 + (i % 2) * 0.8) * sc, z + Math.sin(a) * rr, (i === 0 ? 2.2 : 1.4) * sc, (i === 0 ? 1.8 : 1.15) * sc, (i === 0 ? 2.2 : 1.4) * sc, {
          flat: true,
          emissive: 0x7a2a5a,
          ei: 0.3,
        })
      }
    } else if (kind === 2) {
      h = 1.7 * sc
      r = 1.9 * sc
      part(trunkGeo, 0x6b4423, x, Y + h / 2 - 0.3, z, 0.8 * sc, h, 0.8 * sc)
      const cols = [0x1f8a5a, 0x2aa86a, 0x35c27a]
      ;[2.0, 1.55, 1.1].forEach((rad, i) => part(coneGeo, cols[i], x, Y + h + 0.6 * sc + i * 1.5 * sc, z, rad * sc, 2.4 * sc, rad * sc, { flat: true, emissive: 0x114433, ei: 0.3 }))
    } else {
      h = 4.4 * sc
      part(trunkGeo, 0xeeeae0, x, Y + h / 2 - 0.3, z, 0.6 * sc, h, 0.6 * sc)
      const b = Y + h
      part(blobGeo, 0xa8e05a, x, b + 0.7 * sc, z, 1.7 * sc, 1.5 * sc, 1.7 * sc, { flat: true, emissive: 0x556622, ei: 0.3 })
      part(blobGeo, 0xc8f07a, x + 0.3 * sc, b + 1.9 * sc, z, 1.2 * sc, 1.1 * sc, 1.2 * sc, { flat: true, emissive: 0x556622, ei: 0.3 })
      part(blobGeo, 0x8fd44a, x - 0.9 * sc, b + 0.3 * sc, z + 0.4 * sc, 1.0 * sc, 0.9 * sc, 1.0 * sc, { flat: true, emissive: 0x556622, ei: 0.3 })
    }
    group.add(tg)
    fader.add(tg, { kind: 'cyl', x, z, r, bottom: Y - 0.4, top: Y + 6.4 * sc }, 0.14)
  }
  // по краям опушки: липы, вишни, ёлки и берёзы вперемешку
  let ti = 0
  for (const side of [-1, 1]) {
    for (let s = s0 + 7 + (side > 0 ? 3 : 0); s < 270; s += 6.4 + rand() * 2.4) {
      if (side < 0 && s > 246) continue
      const kinds = [0, 1, 2, 3, 1, 0, 2]
      addTree(kinds[ti++ % kinds.length], side * (10.6 + rand() * 0.9), -s, 1 + rand() * 0.35)
    }
  }

  // ---------------------------------------------------------------- кусты, камни, грибы
  const bushGeo = new THREE.IcosahedronGeometry(1, 0)
  const bush = (x: number, z: number, sc: number) => {
    for (let k = 0; k < 3; k++) {
      const m = mesh(bushGeo, greens[Math.floor(rand() * 4)], x + (k - 1) * sc * 0.85, Y + sc * 0.42, z + (rand() - 0.5) * sc * 0.6, group, { flat: true })
      m.scale.set(sc * (0.8 + rand() * 0.3), sc * 0.75, sc * 0.85)
      m.rotation.y = rand() * 3
    }
    for (let k = 0; k < 2; k++) {
      const a = rand() * Math.PI * 2
      const f = mesh(new THREE.OctahedronGeometry(0.1, 0), PINKS[Math.floor(rand() * PINKS.length)], x + Math.cos(a) * sc * 1.3, Y + sc * (0.6 + rand() * 0.5), z + Math.sin(a) * sc * 0.8, group, { plain: true })
      f.castShadow = false
    }
  }
  const rockGeo = new THREE.DodecahedronGeometry(1, 0)
  const rock = (x: number, z: number, sc: number) => {
    const m = mesh(rockGeo, rand() < 0.5 ? 0x9b95bd : 0x8d8aa8, x, Y + sc * 0.3, z, group, { flat: true })
    m.scale.set(sc * (0.9 + rand() * 0.4), sc * 0.6, sc * (0.8 + rand() * 0.4))
    m.rotation.set(rand() * 0.4, rand() * 3, rand() * 0.4)
  }
  const capGeo = new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)
  const shroom = (x: number, z: number, sc: number) => {
    const g = new THREE.Group()
    g.position.set(x, Y, z)
    g.scale.setScalar(sc)
    mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.3, 6), 0xf6ecd0, 0, 0.15, 0, g, { plain: true })
    mesh(capGeo, 0xe0483a, 0, 0.28, 0, g, { plain: true })
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6
      mesh(new THREE.SphereGeometry(0.035, 5, 4), 0xffffff, Math.cos(a) * 0.12, 0.4 - (i % 2) * 0.05, Math.sin(a) * 0.12, g, { plain: true })
    }
    group.add(g)
  }
  for (const side of [-1, 1]) {
    for (let s = s0 + 3; s < 270; s += 4.6 + rand() * 3.2) {
      if (side < 0 && s > 244) continue
      const x = side * (9.95 + rand() * 1.5)
      // река извивается по лужайке: в воде кустов и камней нет
      if (Math.abs(x - riverX(s)) < riverW(s) / 2 + 1.5) continue
      const r = rand()
      if (r < 0.5) bush(x, -s, 0.7 + rand() * 0.5)
      else if (r < 0.8) rock(x, -s, 0.5 + rand() * 0.6)
      else shroom(x + side * -0.3, -s, 1.2 + rand() * 0.8)
      if (rand() < 0.3) flowerPatch(x, -s + 1.2, 1.0, 0.9, 3)
    }
  }

  // ---------------------------------------------------------------- большое дерево у дома
  {
    const bx = -11.3
    const bz = hz - 0.5
    const tg = new THREE.Group()
    const add = (geo: THREE.BufferGeometry, col: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number, o: MatOpts = {}) => {
      const m = new THREE.Mesh(geo, mat(col, o))
      m.position.set(px, py, pz)
      m.scale.set(sx, sy, sz)
      m.rotation.y = rand() * 3
      m.castShadow = true
      tg.add(m)
      return m
    }
    add(new THREE.CylinderGeometry(0.85, 1.35, 1, 9), 0x7a4a2c, bx, Y + 4.2, bz, 1, 8.6, 1, { flat: true })
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + 0.3
      const m = add(new THREE.ConeGeometry(0.5, 1.8, 5), 0x6b4423, bx + Math.cos(a) * 1.3, Y + 0.6, bz + Math.sin(a) * 1.3, 1, 1, 1, { flat: true })
      m.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9)
    }
    // ветка к дому
    const br = add(new THREE.CylinderGeometry(0.2, 0.32, 1, 6), 0x7a4a2c, bx + 1.6, Y + 7.2, bz, 1, 3.6, 1, { flat: true })
    br.rotation.set(0, 0, -1.2)
    const canopy: [number, number, number, number, number][] = [
      [-1.0, 11.2, 0, 4.2, 3.2],
      [1.4, 10.0, 1.6, 3.1, 2.4],
      [-3.0, 9.4, -1.8, 3.0, 2.3],
      [0.6, 12.6, -1.0, 2.6, 2.0],
      [-2.2, 8.6, 2.6, 2.4, 1.8],
      [1.0, 9.0, -2.8, 2.5, 1.9],
    ]
    canopy.forEach((p, i) => {
      const col = i === 3 || i === 5 ? 0xff9ad0 : greens[i % 4]
      add(blobGeo, col, bx + p[0], Y + p[1], bz + p[2], p[3], p[4], p[3], { flat: true, emissive: i === 3 || i === 5 ? 0x7a2a5a : 0x335544, ei: 0.35 })
    })
    // скворечник-совушка на стволе
    const hbx = bx + 1.25
    tg.add(
      (() => {
        const g = new THREE.Group()
        box(0.6, 0.7, 0.5, 0xd9a55a, hbx, Y + 3.6, bz + 0.1, g)
        box(0.8, 0.1, 0.7, 0x5b3f9a, hbx, Y + 4.05, bz + 0.1, g)
        box(0.25, 0.25, 0.06, 0x2a1608, hbx + 0.31, Y + 3.65, bz + 0.1, g, { plain: true }).rotation.y = Math.PI / 2
        return g
      })(),
    )
    // фонарики на ветвях и гирлянда
    const lanterns: THREE.Object3D[] = []
    const lp: [number, number, number][] = [[1.2, 7.4, 1.6], [2.4, 7.0, -0.6], [0.2, 7.9, -2.4], [3.2, 6.6, 0.9], [-0.8, 8.2, 2.9]]
    lp.forEach((p, i) => {
      const g = new THREE.Group()
      g.position.set(bx + p[0], Y + p[1], bz + p[2])
      box(0.02, 1.2, 0.02, 0x3a2a60, 0, 0.6, 0, g, { plain: true })
      box(0.34, 0.42, 0.34, i % 2 ? 0xffc8e8 : 0xffe9a0, 0, -0.12, 0, g, { emissive: i % 2 ? 0xff7ac0 : 0xffc54a, ei: 1.2, plain: true })
      box(0.42, 0.07, 0.42, 0x3a2a60, 0, 0.14, 0, g)
      tg.add(g)
      lanterns.push(g)
      glow(bx + p[0], Y + p[1] - 0.12, bz + p[2], i % 2 ? 0xff9ad0 : 0xffd98a, 2.4, 0.6)
    })
    updaters.push((t) => lanterns.forEach((g, i) => (g.rotation.z = Math.sin(t * 1.1 + i * 1.3) * 0.07)))
    const bulbGeo = new THREE.SphereGeometry(0.09, 5, 4)
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2
      const e = 0.1 + rand() * 0.8
      const m = mesh(bulbGeo, [0xfff0a0, 0xff9ad0, 0x9fffd8][i % 3], bx - 1 + Math.cos(a) * 3.6 * Math.cos(e), Y + 9.4 + Math.sin(e) * 2.8 - 1.4, bz + Math.sin(a) * 3.2 * Math.cos(e), tg, { emissive: 0xffffff, ei: 1, plain: true })
      m.castShadow = false
    }
    group.add(tg)
    fader.add(tg, { kind: 'cyl', x: bx - 1, z: bz, r: 4.8, bottom: Y - 0.4, top: Y + 15 }, 0.12)
    flowerPatch(bx + 2.2, bz + 2.2, 1.8, 1.4, 4)
    shroom(bx + 1.6, bz + 1.6, 1.5)
    shroom(bx + 2.0, bz + 1.2, 1.0)
    rock(bx + 1.9, bz - 2.0, 0.8)
  }

  // ---------------------------------------------------------------- фонари вдоль дорожки
  const lamp = (x: number, z: number) => {
    box(0.16, 3.0, 0.16, 0x3a2a60, x, Y + 1.5, z, group)
    box(0.36, 0.1, 0.36, 0x3a2a60, x, Y + 0.1, z, group)
    box(0.34, 0.4, 0.34, 0xfff0b0, x, Y + 3.2, z, group, { emissive: 0xffd066, ei: 1.2, plain: true })
    box(0.5, 0.08, 0.5, 0x5b3f9a, x, Y + 3.48, z, group)
    box(0.22, 0.16, 0.22, 0x5b3f9a, x, Y + 3.62, z, group)
    glow(x, Y + 3.2, z, 0xffd98a, 3.0)
    solidCyl(x, z, 0.2)
  }
  ;[198, 212, 226, 240].forEach((s, i) => lamp(pathLat(s) + (i % 2 ? 2.6 : -2.6), -s))

  // почтовый ящик Филина
  {
    const x = -0.9
    const z = fz + 1.3
    box(0.1, 1.2, 0.1, 0x7a4a2c, x, Y + 0.6, z, group)
    box(0.5, 0.36, 0.7, 0xe0483a, x, Y + 1.35, z, group)
    box(0.5, 0.1, 0.7, 0xb8352a, x, Y + 1.58, z, group)
    box(0.05, 0.3, 0.05, 0xffd84a, x + 0.3, Y + 1.5, z - 0.1, group)
    solidCyl(x, z, 0.3)
  }

  // ---------------------------------------------------------------- прудик с утёнком
  {
    // прудик — широкая заводь на реке: вода втекает с севера и вытекает на юг
    const pz = hz - 6.3
    const px = riverX(-pz)
    const R = 2.5
    const inChannel = (a: number) => Math.abs(Math.sin(a)) > 0.8
    const water = mesh(new THREE.CylinderGeometry(R, R, 0.05, 28), 0x4fd8ff, px, Y + 0.06, pz, group, { emissive: 0x1a8fd0, ei: 0.7, plain: true })
    water.castShadow = false
    mesh(new THREE.CylinderGeometry(R + 0.35, R + 0.35, 0.03, 28), 0x6b6a88, px, Y + 0.025, pz, group, { flat: true }).castShadow = false
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      if (inChannel(a)) continue
      const m = mesh(rockGeo, i % 2 ? 0x9b95bd : 0x8d8aa8, px + Math.cos(a) * (R + 0.35), Y + 0.2, pz + Math.sin(a) * (R + 0.35), group, { flat: true })
      m.scale.set(0.45 + rand() * 0.25, 0.3 + rand() * 0.15, 0.45 + rand() * 0.25)
      m.rotation.y = rand() * 3
    }
    solidCyl(px, pz, R + 0.6)
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + rand()
      const d = 0.6 + rand() * 1.5
      const pad = mesh(new THREE.CircleGeometry(0.4, 10).rotateX(-Math.PI / 2), 0x3fbf5a, px + Math.cos(a) * d, Y + 0.095, pz + Math.sin(a) * d, group, { plain: true })
      pad.castShadow = false
      if (i % 3 === 0) {
        for (let k = 0; k < 5; k++) {
          const p = mesh(new THREE.ConeGeometry(0.11, 0.3, 5), 0xff8fc8, px + Math.cos(a) * d + Math.cos(k * 1.256) * 0.13, Y + 0.24, pz + Math.sin(a) * d + Math.sin(k * 1.256) * 0.13, group, { plain: true, emissive: 0x7a2a5a, ei: 0.4 })
          p.castShadow = false
        }
      }
    }
    // камыши
    for (let i = 0; i < 12; i++) {
      const a = 3.6 + i * 0.36 + rand() * 0.2
      if (inChannel(a)) continue
      const d = R + 0.9 + rand() * 0.5
      const x = px + Math.cos(a) * d
      const z = pz + Math.sin(a) * d
      box(0.04, 1.4, 0.04, 0x4a9a3a, x, Y + 0.7, z, group, { plain: true })
      mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 6), 0x6b3f22, x, Y + 1.35, z, group, { plain: true }).castShadow = false
    }
    // кольца на воде и утёнок
    const rings: THREE.Mesh[] = []
    for (let i = 0; i < 2; i++) {
      const rm = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.9, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }))
      rm.position.set(px + (i ? 0.9 : -0.7), Y + 0.1, pz + (i ? -0.5 : 0.6))
      group.add(rm)
      rings.push(rm)
    }
    const duck = new THREE.Group()
    mesh(new THREE.SphereGeometry(0.26, 8, 6), 0xffd84a, 0, 0.2, 0, duck, { plain: true }).scale.set(1.2, 0.85, 1)
    mesh(new THREE.SphereGeometry(0.16, 8, 6), 0xffd84a, 0.2, 0.46, 0, duck, { plain: true })
    mesh(new THREE.ConeGeometry(0.07, 0.16, 4), 0xff8a2e, 0.38, 0.44, 0, duck, { plain: true }).rotation.z = -Math.PI / 2
    mesh(new THREE.SphereGeometry(0.03, 4, 4), 0x222222, 0.3, 0.52, 0.09, duck, { plain: true })
    mesh(new THREE.SphereGeometry(0.03, 4, 4), 0x222222, 0.3, 0.52, -0.09, duck, { plain: true })
    group.add(duck)
    updaters.push((t) => {
      const a = t * 0.35
      duck.position.set(px + Math.cos(a) * 1.3, Y + 0.08 + Math.sin(t * 2.2) * 0.02, pz + Math.sin(a) * 1.3)
      duck.rotation.y = -a - Math.PI / 2
      rings.forEach((m, i) => {
        const u = (t * 0.33 + i * 0.5) % 1
        m.scale.setScalar(0.4 + u * 1.3)
        ;(m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.55
      })
    })
  }

  // ---------------------------------------------------------------- светлячки
  {
    const N = 70
    const base = new Float32Array(N * 3)
    const ph = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      base[i * 3] = (rand() - 0.5) * 22
      base[i * 3 + 1] = Y + 0.8 + rand() * 3.2
      base[i * 3 + 2] = -(s0 + 6 + rand() * 76)
      ph[i] = rand() * 10
    }
    const pos = new Float32Array(N * 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const fm = new THREE.PointsMaterial({ size: 0.6, map: glowTexture(), color: 0xeaff8a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    const pts = new THREE.Points(geo, fm)
    pts.frustumCulled = false
    group.add(pts)
    updaters.push((t) => {
      for (let i = 0; i < N; i++) {
        const p = ph[i]
        pos[i * 3] = base[i * 3] + Math.sin(t * 0.5 + p) * 0.9
        pos[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * 0.8 + p * 2) * 0.5
        pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.4 + p) * 0.9
      }
      geo.attributes.position.needsUpdate = true
      fm.opacity = 0.65 + Math.sin(t * 3) * 0.25
    })
  }

  // ---------------------------------------------------------------- цветы: собираем все клумбы в один инстанс-меш
  {
    const n = FL.length
    const heads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ emissive: 0x222222 }), n)
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), mat(0x2e8a3a, { plain: true }), n)
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    FL.forEach((f, i) => {
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
      o.position.set(f.x, f.y + 0.2, f.z)
      o.updateMatrix()
      stems.setMatrixAt(i, o.matrix)
      o.position.set(f.x, f.y + 0.43, f.z)
      o.rotation.set(rand(), rand(), 0)
      o.scale.setScalar(f.sc)
      o.updateMatrix()
      heads.setMatrixAt(i, o.matrix)
      heads.setColorAt(i, tc.setHex(f.col))
    })
    group.add(stems, heads)
  }
}
