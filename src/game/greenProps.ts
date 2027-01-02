import * as THREE from 'three'
import { box, mesh } from './materials'
import { glowTexture } from './packets'
import { buildComputer, woodSignTexture } from './level'
import {
  BEACONS, COMP, GROVE, HOUSES, INFECTED, KESH, PATHS, POND, POND_Y, START, VILLAGE, VIRUS_SPOTS, WELL,
  gnHeight, mesaAt, surfaceY, type BeaconDef, type HouseDef,
} from './greenLayout'
import type { Ctx } from './greenTerrain'

// =====================================================================================
//  Зелёная сеть: постройки, фонари, указатели, маяки и прочие «вещи» на карте.
// =====================================================================================

export interface CamBlock {
  x: number
  z: number
  r: number
  top: number
}

/** двускатная крыша: призма с вершиной вверх, ось вдоль z */
function gableGeo(w: number, h: number, len: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, len, 3, 1)
  g.rotateX(-Math.PI / 2)
  g.scale(w / 2 / 0.866, h / 1.5, 1)
  g.translate(0, (h / 1.5) * 0.5, 0)
  return g
}

// ---------------------------------------------------------------- дом
export function buildHouse(ctx: Ctx, h: HouseDef, cams: CamBlock[]): void {
  const { group, colliders } = ctx
  const y0 = h.y ?? gnHeight(h.x, h.z)
  const g = new THREE.Group()
  g.position.set(h.x, y0, h.z)
  g.rotation.y = h.rot
  const { w, d } = h
  const wallH = h.h
  const trim = h.trim ?? 0x7a4a2c
  box(w + 0.6, 1.0, d + 0.6, 0x9b95bd, 0, -0.15, 0, g)
  box(w, wallH, d, h.wall, 0, 0.35 + wallH / 2, 0, g)
  // каркас
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, wallH + 0.05, 0.3, trim, sx * (w / 2), 0.35 + wallH / 2, sz * (d / 2), g)
  for (const sz of [-1, 1]) box(w + 0.04, 0.2, 0.2, trim, 0, 0.35 + wallH * 0.62, sz * (d / 2 + 0.02), g)
  for (const sx of [-1, 1]) box(0.2, 0.2, d + 0.04, trim, sx * (w / 2 + 0.02), 0.35 + wallH * 0.62, 0, g)
  // дверь
  box(1.3, 2.3, 0.22, 0x6a4424, 0, 1.5, d / 2 + 0.05, g)
  box(1.5, 0.16, 0.3, trim, 0, 2.7, d / 2 + 0.06, g)
  box(0.14, 0.14, 0.1, 0xffd84a, 0.42, 1.5, d / 2 + 0.2, g, { plain: true, emissive: 0xffc400, ei: 0.5 })
  box(1.9, 0.22, 0.9, 0xb7b2c9, 0, 0.28, d / 2 + 0.55, g)
  // окна: тёплый свет, ставни, ящики с цветами
  const win = (x: number, z: number, ry: number) => {
    const wg = new THREE.Group()
    wg.position.set(x, 0.35 + wallH * 0.56, z)
    wg.rotation.y = ry
    box(1.15, 1.05, 0.12, 0xffe08a, 0, 0, 0, wg, { plain: true, emissive: 0xffc24a, ei: 0.9 })
    box(1.3, 0.12, 0.2, trim, 0, 0.58, 0.02, wg)
    box(1.3, 0.12, 0.2, trim, 0, -0.58, 0.02, wg)
    box(0.12, 1.2, 0.2, trim, 0, 0, 0.02, wg)
    box(0.42, 1.0, 0.1, h.roof, -0.82, 0, 0.02, wg)
    box(0.42, 1.0, 0.1, h.roof, 0.82, 0, 0.02, wg)
    box(1.3, 0.3, 0.32, 0x7a4a2c, 0, -0.78, 0.2, wg)
    for (let i = 0; i < 4; i++) mesh(new THREE.OctahedronGeometry(0.13, 0), [0xff7ac0, 0xffd84a, 0xffffff, 0xff8a3d][i], -0.44 + i * 0.3, -0.56, 0.22, wg, { flat: true, plain: true })
    g.add(wg)
  }
  win(-w * 0.3, d / 2 + 0.02, 0)
  win(w * 0.3, d / 2 + 0.02, 0)
  win(w / 2 + 0.02, 0, Math.PI / 2)
  win(-w / 2 - 0.02, 0, -Math.PI / 2)
  // крыша
  const rh = Math.max(2.2, w * 0.36)
  const roof = mesh(gableGeo(w + 1.5, rh, d + 1.4), h.roof, 0, 0.35 + wallH - 0.05, 0, g, { flat: true })
  roof.castShadow = true
  for (const sz of [-1, 1]) box(w + 1.6, 0.16, 0.16, trim, 0, 0.35 + wallH + 0.02, sz * (d / 2 + 0.7), g)
  // фронтон и труба
  const gab = mesh(gableGeo(w, rh * 0.82, 0.3), h.wall, 0, 0.35 + wallH - 0.05, d / 2 + 0.04, g, { flat: true })
  gab.castShadow = false
  box(0.9, rh * 0.7, 0.9, 0x9b7a66, w * 0.24, 0.35 + wallH + rh * 0.55, -d * 0.18, g)
  box(1.1, 0.2, 1.1, 0x6a5a56, w * 0.24, 0.35 + wallH + rh * 0.9 + 0.1, -d * 0.18, g)
  if (h.tall) {
    // мансарда с круглым окошком
    box(1.6, 1.4, 1.2, h.wall, 0, 0.35 + wallH + rh * 0.36, d * 0.2, g)
    box(0.7, 0.7, 0.1, 0xffe08a, 0, 0.35 + wallH + rh * 0.4, d * 0.2 + 0.62, g, { plain: true, emissive: 0xffc24a, ei: 0.9 })
    mesh(gableGeo(2.0, 1.0, 1.5), h.roof, 0, 0.35 + wallH + rh * 0.36 + 0.7, d * 0.2, g, { flat: true })
  }
  group.add(g)
  ctx.fader.add(g, { kind: 'box', x: h.x, z: h.z, hw: w / 2 + 0.7, hd: d / 2 + 0.7, rot: h.rot, bottom: y0 - 0.6, top: y0 + wallH + rh + 1.2 }, 0.16)
  colliders.push({ type: 'box', x: h.x, z: h.z, hw: w / 2 + 0.35, hd: d / 2 + 0.35, rot: h.rot, top: y0 + wallH + 1.2, solid: true })
  cams.push({ x: h.x, z: h.z, r: Math.hypot(w, d) / 2 + 0.6, top: y0 + wallH + rh })
}

// ---------------------------------------------------------------- мелочи
export function lamp(ctx: Ctx, x: number, z: number, y = gnHeight(x, z)): void {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  box(0.2, 3.4, 0.2, 0x2b2a4a, 0, 1.7, 0, g)
  box(0.45, 0.16, 0.45, 0x2b2a4a, 0, 3.45, 0, g)
  box(0.42, 0.55, 0.42, 0xfff0a0, 0, 3.8, 0, g, { plain: true, emissive: 0xffd84a, ei: 1 })
  mesh(new THREE.ConeGeometry(0.42, 0.34, 4), 0x2b2a4a, 0, 4.22, 0, g, { flat: true })
  ctx.group.add(g)
  ctx.colliders.push({ type: 'cyl', x, z, r: 0.3, top: 1000, solid: true })
}

export function bench(ctx: Ctx, x: number, z: number, rot: number, y = gnHeight(x, z)): void {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  g.rotation.y = rot
  box(1.9, 0.12, 0.6, 0x9a6a3e, 0, 0.55, 0, g)
  box(1.9, 0.5, 0.1, 0x8a5a32, 0, 0.95, -0.25, g)
  for (const sx of [-1, 1]) box(0.12, 0.55, 0.5, 0x4a3322, sx * 0.8, 0.27, 0, g)
  ctx.group.add(g)
  ctx.colliders.push({ type: 'box', x, z, hw: 1.0, hd: 0.35, rot, top: y + 0.62, solid: true })
}

export function sign(ctx: Ctx, x: number, z: number, rot: number, text: string, y = gnHeight(x, z), col = '#fff2c8', bg = '#7a4a2c'): void {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  g.rotation.y = rot
  for (const sx of [-1, 1]) box(0.16, 2.3, 0.16, 0x7a4a2c, sx * 1.3, 1.15, 0, g)
  box(3.0, 1.0, 0.14, 0x5a3a20, 0, 1.95, 0, g, { plain: true })
  const tx = new THREE.MeshBasicMaterial({ map: woodSignTexture(text, 640, 210, 86, col, bg), toneMapped: false })
  for (const s of [1, -1]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.86, 0.88), tx)
    pl.position.set(0, 1.95, 0.08 * s)
    pl.rotation.y = s > 0 ? 0 : Math.PI
    g.add(pl)
  }
  ctx.group.add(g)
  ctx.colliders.push({ type: 'cyl', x, z, r: 1.3, top: 1000, solid: true })
}

function crystalCluster(ctx: Ctx, x: number, z: number, y: number, n: number, col: number, em: number, big = 1) {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + ctx.rand()
    const r = 0.5 + ctx.rand() * 1.1
    const s = (0.6 + ctx.rand() * 0.9) * big
    const m = mesh(new THREE.OctahedronGeometry(0.7, 0), col, Math.cos(a) * r, s * 1.2, Math.sin(a) * r, g, { flat: true, plain: true, emissive: em, ei: 0.9 })
    m.scale.set(0.7, s * 2, 0.7)
    m.rotation.set((ctx.rand() - 0.5) * 0.5, ctx.rand() * 3, (ctx.rand() - 0.5) * 0.5)
  }
  ctx.group.add(g)
}

/** фиолетовые кристаллы заражения у каждого гнезда вирусов */
export function buildNestDecor(ctx: Ctx): void {
  for (const v of VIRUS_SPOTS) {
    const y = surfaceY(v.x, v.z)
    for (let k = 0; k < 2; k++) {
      const a = ctx.rand() * Math.PI * 2
      const r = 2.6 + ctx.rand() * 1.6
      crystalCluster(ctx, v.x + Math.cos(a) * r, v.z + Math.sin(a) * r, y, 3, 0xb14bff, 0x6a1fd0, 0.8)
    }
  }
  // сердце заражённой пущи: шпиль из кристаллов
  const y = gnHeight(INFECTED.x, INFECTED.z)
  crystalCluster(ctx, INFECTED.x, INFECTED.z + 0.1, y, 7, 0xa33bff, 0x7a1fe0, 3.6)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xb14bff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.set(34, 34, 1)
  halo.position.set(INFECTED.x, y + 6, INFECTED.z)
  ctx.group.add(halo)
  ctx.colliders.push({ type: 'cyl', x: INFECTED.x, z: INFECTED.z, r: 2.4, top: 1000, solid: true })
}

// ---------------------------------------------------------------- древнее дерево
export function giantTree(ctx: Ctx, x: number, z: number, y: number, s: number, leaf: number, leafEm: number, fruit = 0xffe14a): void {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  mesh(new THREE.CylinderGeometry(1.7 * s, 2.7 * s, 14 * s, 9), 0x7a4a2c, 0, 7 * s, 0, g, { flat: true })
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const r = mesh(new THREE.ConeGeometry(0.9 * s, 5 * s, 5), 0x6a3f24, Math.cos(a) * 2.6 * s, 0.6 * s, Math.sin(a) * 2.6 * s, g, { flat: true })
    r.rotation.z = Math.cos(a) * 1.25
    r.rotation.x = -Math.sin(a) * 1.25
  }
  const blobs: [number, number, number, number][] = [
    [0, 17, 0, 8.5], [6.5, 14.5, 1.5, 6], [-6, 15, -2, 6.4], [2, 14, -6.5, 5.8], [-1.5, 22.5, 1, 5.6], [5, 20, -4.5, 4.6], [-5.5, 20.5, 4, 4.8], [1.5, 13.6, 7, 5.4],
  ]
  blobs.forEach(([bx, by, bz, br], i) => {
    const b = mesh(new THREE.IcosahedronGeometry(br * s, 0), i % 3 === 0 ? leaf + 0x0a1408 : leaf, bx * s, by * s, bz * s, g, { flat: true, emissive: leafEm, ei: 0.4 })
    b.rotation.y = i
  })
  for (let i = 0; i < 16; i++) {
    const a = ctx.rand() * Math.PI * 2
    const r = (4 + ctx.rand() * 6) * s
    mesh(new THREE.OctahedronGeometry(0.34 * s, 0), i % 2 ? fruit : 0xffffff, Math.cos(a) * r, (12 + ctx.rand() * 8) * s, Math.sin(a) * r, g, { flat: true, plain: true, emissive: fruit, ei: 1 })
  }
  ctx.group.add(g)
  ctx.fader.add(g, { kind: 'cyl', x, z, r: 3.2 * s, bottom: y - 1, top: y + 32 * s }, 0.2)
  ctx.colliders.push({ type: 'cyl', x, z, r: 2.6 * s, top: 1000, solid: true })
}

// ---------------------------------------------------------------- стоячие камни
export function standingStones(ctx: Ctx, cx: number, cz: number, y: number, r: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const x = cx + Math.cos(a) * r
    const z = cz + Math.sin(a) * r
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = -a + Math.PI / 2
    const hh = 3.8 + (i % 3) * 0.9
    const st = box(1.7, hh, 0.9, i % 2 ? 0x9b95bd : 0x8a84ac, 0, hh / 2, 0, g)
    st.rotation.z = ((i % 3) - 1) * 0.05
    box(0.9, hh * 0.55, 0.06, 0x7dffe0, 0, hh * 0.52, -0.47, g, { plain: true, emissive: 0x2fffc0, ei: 1 })
    box(2.0, 0.25, 1.2, 0x6f6a8c, 0, 0.12, 0, g)
    ctx.group.add(g)
    ctx.colliders.push({ type: 'cyl', x, z, r: 1.0, top: 1000, solid: true })
  }
}

// ---------------------------------------------------------------- колодец, ворота, пирс, лагерь
export function buildVillageCentre(ctx: Ctx): void {
  const { x, z } = WELL
  const y = gnHeight(x, z)
  const g = new THREE.Group()
  g.position.set(x, y, z)
  mesh(new THREE.CylinderGeometry(1.5, 1.7, 1.1, 10), 0xb7b2c9, 0, 0.55, 0, g, { flat: true })
  mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.2, 10), 0x2a5a90, 0, 1.0, 0, g, { plain: true, emissive: 0x2a7ac0, ei: 0.8 })
  for (const sx of [-1, 1]) box(0.22, 2.6, 0.22, 0x7a4a2c, sx * 1.4, 2.0, 0, g)
  box(0.18, 0.18, 3.0, 0x6a4424, 0, 2.95, 0, g).rotation.y = Math.PI / 2
  mesh(gableGeo(3.6, 1.5, 3.0), 0xc8553d, 0, 3.0, 0, g, { flat: true })
  box(0.4, 0.4, 0.4, 0x9a6a3e, 0, 2.3, 0, g)
  ctx.group.add(g)
  ctx.colliders.push({ type: 'cyl', x, z, r: 1.8, top: 1000, solid: true })
  // скамейки и фонари вокруг площади
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.78
    bench(ctx, x + Math.cos(a) * 7.5, z + Math.sin(a) * 7.5, -a + Math.PI / 2)
    lamp(ctx, x + Math.cos(a + 0.78) * 11, z + Math.sin(a + 0.78) * 11)
  }
}

export function buildGateArch(ctx: Ctx, x: number, z: number, ry: number, y = gnHeight(x, z), col = 0x9b95bd): void {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  g.rotation.y = ry
  for (const sx of [-1, 1]) {
    box(1.8, 8.4, 1.8, col, sx * 6.2, 4.2, 0, g)
    box(2.3, 0.7, 2.3, 0x6f6a8c, sx * 6.2, 0.35, 0, g)
    box(0.34, 6, 0.1, 0x7dffe0, sx * 6.2, 4.2, 0.95, g, { plain: true, emissive: 0x2fffc0, ei: 1 })
    mesh(new THREE.OctahedronGeometry(0.8, 0), 0xa6ffce, sx * 6.2, 9.2, 0, g, { flat: true, plain: true, emissive: 0x2fff90, ei: 0.9 })
    ctx.colliders.push({ type: 'cyl', x: x + Math.cos(ry) * sx * 6.2, z: z - Math.sin(ry) * sx * 6.2, r: 1.2, top: 1000, solid: true })
  }
  box(15, 1.4, 1.8, col, 0, 8.7, 0, g)
  box(15.2, 0.22, 2.0, 0x7dffe0, 0, 7.9, 0, g, { plain: true, emissive: 0x2fffc0, ei: 1 })
  ctx.group.add(g)
  ctx.fader.add(g, { kind: 'box', x, z, hw: 7.6, hd: 1.2, rot: ry, bottom: y, top: y + 10 }, 0.3)
}

export function buildPier(ctx: Ctx): void {
  const z = POND.z
  const x0 = POND.x - POND.r - 2.5
  const x1 = POND.x - 4
  const y = 0.34
  const g = new THREE.Group()
  const L = x1 - x0
  for (let i = 0; i < Math.floor(L / 0.7); i++) box(0.66, 0.16, 2.8, i % 2 ? 0x9a6a3e : 0x8a5a32, x0 + 0.35 + i * 0.7, y - 0.08, z, g)
  for (let i = 0; i <= 6; i++) for (const sz of [-1, 1]) box(0.24, 2.6, 0.24, 0x5a3a20, x0 + (i / 6) * L, y - 0.9, z + sz * 1.3, g)
  for (const sz of [-1, 1]) box(L, 0.12, 0.12, 0xd9b06a, (x0 + x1) / 2, y + 0.9, z + sz * 1.35, g)
  box(5.6, 0.16, 5.6, 0x8a5a32, x1 + 2.4, y - 0.08, z, g)
  ctx.group.add(g)
  ctx.colliders.push({ type: 'box', x: (x0 + x1) / 2, z, hw: L / 2, hd: 1.4, top: y, solid: true })
  ctx.colliders.push({ type: 'box', x: x1 + 2.4, z, hw: 2.8, hd: 2.8, top: y, solid: true })
  lamp(ctx, x1 + 4.2, z + 2.0, y)
  bench(ctx, x1 + 3.0, z - 2.0, Math.PI, y)
  // лодочка у пирса
  const b = new THREE.Group()
  b.position.set(x1 + 1, POND_Y + 0.05, z + 5.6)
  b.rotation.y = 0.5
  box(4.2, 0.5, 1.6, 0xb0653a, 0, 0.1, 0, b)
  box(1.1, 0.5, 1.2, 0xb0653a, 2.5, 0.3, 0, b)
  box(3.4, 0.08, 1.2, 0xd9b06a, 0, 0.36, 0, b)
  box(0.08, 2.6, 0.08, 0x6a4424, 0.2, 1.5, 0, b)
  box(1.3, 1.6, 0.05, 0xfff2d0, 0.9, 1.7, 0, b)
  ctx.group.add(b)
}

export function buildCamp(ctx: Ctx): void {
  // лагерь Ёжа Кеша: палатка, костёр, брёвна
  const x = KESH.x + 4.6
  const z = KESH.z - 2
  const y = gnHeight(x, z)
  const g = new THREE.Group()
  g.position.set(x, y, z)
  mesh(gableGeo(4.2, 3.0, 4.2), 0x2fa890, 5.4, 0, -1.2, g, { flat: true }).rotation.y = 0.5
  mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.2, 8), 0x6f6a8c, 0, 0.1, 0, g, { flat: true })
  for (let i = 0; i < 3; i++) {
    const l = box(1.3, 0.22, 0.22, 0x6a4424, 0, 0.32, 0, g)
    l.rotation.y = (i / 3) * Math.PI
    l.rotation.z = 0.2
  }
  const flame = mesh(new THREE.ConeGeometry(0.42, 1.2, 5), 0xffa62a, 0, 0.95, 0, g, { flat: true, plain: true, emissive: 0xff7a00, ei: 1.2 })
  flame.userData.noMerge = true
  const flame2 = mesh(new THREE.ConeGeometry(0.22, 0.8, 5), 0xfff07a, 0, 0.85, 0, g, { flat: true, plain: true, emissive: 0xffd84a, ei: 1.4 })
  flame2.userData.noMerge = true
  ctx.updaters.push((t) => {
    flame.scale.set(1 + Math.sin(t * 9) * 0.08, 1 + Math.sin(t * 12) * 0.15, 1)
    flame2.scale.y = 1 + Math.sin(t * 15 + 1) * 0.2
  })
  for (const a of [0.8, 2.6, 4.6]) {
    const sx = Math.cos(a) * 2.2
    const sz = Math.sin(a) * 2.2
    const log = mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.6, 7), 0x8a5a32, sx, 0.34, sz, g, { flat: true })
    log.rotation.z = Math.PI / 2
    log.rotation.y = -a
  }
  ctx.group.add(g)
  ctx.colliders.push({ type: 'cyl', x, z, r: 1.0, top: 1000, solid: true })
  ctx.colliders.push({ type: 'cyl', x: x + 5.4, z: z - 1.2, r: 2.2, top: 1000, solid: true })
}

// ---------------------------------------------------------------- стартовая площадка: компьютер и вывеска
export function buildEntrance(ctx: Ctx): { comp: ReturnType<typeof buildComputer>; cams: CamBlock[] } {
  const { group, colliders } = ctx
  const comp = buildComputer({ title: 'ЗЕЛЁНАЯ СЕТЬ', sign: null, sub: '▶ НА ЯРМАРКУ', beam: 0.7 })
  const y = gnHeight(COMP.x, COMP.z)
  comp.g.position.set(COMP.x, y, COMP.z)
  comp.g.rotation.y = COMP.rot
  group.add(comp.g)
  colliders.push({ type: 'box', x: COMP.x, z: COMP.z, hw: 1.7, hd: 0.85, rot: COMP.rot, top: 1000, solid: true })
  colliders.push({ type: 'box', x: COMP.x, z: COMP.z + 2.2, hw: 0.45, hd: 0.6, rot: COMP.rot, top: 1000, solid: true })
  // круглая площадка перед компьютером
  const pad = mesh(new THREE.CylinderGeometry(5.4, 5.6, 0.16, 24), 0xcfd3e6, START.x, y + 0.02, START.z, group, { flat: true })
  pad.receiveShadow = true
  const ring = mesh(new THREE.TorusGeometry(4.6, 0.09, 4, 40), 0x59ffc8, START.x, y + 0.14, START.z, group, { plain: true, emissive: 0x2fffc0, ei: 1 })
  ring.rotation.x = Math.PI / 2
  // вход на опушку — арка
  buildGateArch(ctx, 0, 134, 0)
  return { comp, cams: [] }
}

/** Указатели на развилках */
export function buildSigns(ctx: Ctx): void {
  sign(ctx, -9, 160, 0.3, 'ЗЕЛЁНАЯ СЕТЬ', undefined, '#a6ffce', '#0a4a34')
  sign(ctx, 6, 99, -0.2, '← ДЕРЕВНЯ   ОЗЕРО →')
  sign(ctx, -5, 72, 0.15, '↑ БОЛЬШАЯ ПОЛЯНА')
  sign(ctx, -84, 100, 0.3, 'ЛЕСНАЯ ДЕРЕВНЯ')
  sign(ctx, 72, 104, -0.3, 'ОЗЕРО ПИКСЕЛЕЙ')
  sign(ctx, -112, 30, 0.2, 'ПЛАТО ДРЕВНИХ ↑')
  sign(ctx, 116, 36, -0.2, 'ТЕРРАСА ГРИБОВ ↑')
  sign(ctx, 134, -66, 0.1, 'ВИСЯЧИЙ САД ↑')
  sign(ctx, -74, -84, 0.4, '⚠ ЗАРАЖЁННАЯ ПУЩА', undefined, '#ffe0ff', '#4a1a6a')
  sign(ctx, 62, -104, -0.3, 'СВЕТЛЯЧКОВАЯ РОЩА', undefined, '#d6ffe8', '#0f5a55')
  sign(ctx, 0, -93, Math.PI, 'КОРОНА ЛЕСА ↑', undefined, '#d6ffe8', '#0f5a55')
}

// ---------------------------------------------------------------- маяки
export interface Beacons {
  positions: THREE.Vector3[]
  names: string[]
  setActive: (i: number) => void
  reset: () => void
}

export function buildBeacons(ctx: Ctx): Beacons {
  const { group, updaters } = ctx
  const items: { crystal: THREE.Mesh; ring: THREE.Mesh; beam: THREE.Mesh; halo: THREE.Sprite; on: boolean; def: BeaconDef; y: number }[] = []
  const positions: THREE.Vector3[] = []
  const OFF = new THREE.Color(0x59ffc8)
  const ON = new THREE.Color(0xffd84a)
  BEACONS.forEach((def, i) => {
    const y = def.y ?? gnHeight(def.x, def.z)
    positions.push(new THREE.Vector3(def.x, y, def.z))
    const g = new THREE.Group()
    g.position.set(def.x, y, def.z)
    g.userData.noMerge = true
    mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.4, 8), 0xcfd3e6, 0, 0.2, 0, g, { flat: true })
    mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.1, 6), 0x8f89ab, 0, 0.9, 0, g, { flat: true })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.07, 4, 32), new THREE.MeshBasicMaterial({ color: OFF.clone(), toneMapped: false }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.44
    g.add(ring)
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), new THREE.MeshBasicMaterial({ color: OFF.clone(), toneMapped: false }))
    crystal.scale.y = 1.5
    crystal.position.y = 2.4
    g.add(crystal)
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 16, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: OFF.clone(), transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    )
    beam.position.y = 9
    g.add(beam)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: OFF.clone(), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }))
    halo.scale.set(5, 5, 1)
    halo.position.y = 2.4
    g.add(halo)
    group.add(g)
    items.push({ crystal, ring, beam, halo, on: i === 0, def, y })
  })
  const paint = (it: (typeof items)[number]) => {
    const c = it.on ? ON : OFF
    ;(it.crystal.material as THREE.MeshBasicMaterial).color.copy(c)
    ;(it.ring.material as THREE.MeshBasicMaterial).color.copy(c)
    ;(it.beam.material as THREE.MeshBasicMaterial).color.copy(c)
    it.halo.material.color.copy(c)
  }
  items.forEach(paint)
  updaters.push((t) => {
    items.forEach((it, i) => {
      it.crystal.rotation.y = t * 1.4 + i
      it.crystal.position.y = 2.4 + Math.sin(t * 2 + i) * 0.18
      ;(it.beam.material as THREE.MeshBasicMaterial).opacity = (it.on ? 0.2 : 0.11) + 0.04 * Math.sin(t * 2.4 + i)
    })
  })
  return {
    positions,
    names: BEACONS.map((b) => b.name),
    setActive: (i) => {
      const it = items[i]
      if (!it) return
      it.on = true
      paint(it)
    },
    reset: () => {
      items.forEach((it, i) => {
        it.on = i === 0
        paint(it)
      })
    },
  }
}

// ---------------------------------------------------------------- достопримечательности платформ
export function buildLandmarks(ctx: Ctx): void {
  const { group, updaters, colliders } = ctx
  // --- Корона Леса: постамент с парящим кристаллом и четыре обелиска (здесь позже появятся ключи и активности)
  const cx = 0
  const cz = -140
  const cy = 15
  const g = new THREE.Group()
  g.position.set(cx, cy, cz)
  mesh(new THREE.CylinderGeometry(4.6, 5.2, 0.7, 8), 0x8f89ab, 0, 0.35, 0, g, { flat: true })
  mesh(new THREE.CylinderGeometry(3.3, 3.8, 0.9, 8), 0xb7b2c9, 0, 1.15, 0, g, { flat: true })
  const rg = mesh(new THREE.TorusGeometry(3.45, 0.1, 4, 40), 0x7dffe0, 0, 1.62, 0, g, { plain: true, emissive: 0x2fffc0, ei: 1 })
  rg.rotation.x = Math.PI / 2
  mesh(new THREE.CylinderGeometry(0.9, 1.3, 1.7, 6), 0x9b95bd, 0, 2.35, 0, g, { flat: true })
  const crystal = mesh(new THREE.OctahedronGeometry(1.3, 0), 0xa6ffe6, 0, 5.2, 0, g, { flat: true, plain: true, emissive: 0x2fffc0, ei: 1.1 })
  crystal.scale.y = 1.6
  crystal.userData.noMerge = true
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x7dffe0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.set(9, 9, 1)
  halo.position.y = 5.2
  g.add(halo)
  updaters.push((t) => {
    crystal.rotation.y = t * 0.9
    crystal.position.y = 5.2 + Math.sin(t * 1.6) * 0.35
    halo.material.opacity = 0.45 + 0.12 * Math.sin(t * 2)
  })
  colliders.push({ type: 'cyl', x: cx, z: cz, r: 4.7, top: 1000, bottom: cy - 0.5, solid: true })
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const ox = Math.cos(a) * 11
    const oz = Math.sin(a) * 11
    const o = new THREE.Group()
    o.position.set(ox, 0, oz)
    o.rotation.y = -a
    box(1.6, 7.6, 1.6, 0x8a84ac, 0, 3.8, 0, o)
    box(0.5, 5.2, 0.08, 0x7dffe0, 0, 3.9, 0.82, o, { plain: true, emissive: 0x2fffc0, ei: 1 })
    mesh(new THREE.OctahedronGeometry(0.8, 0), 0xa6ffe6, 0, 8.4, 0, o, { flat: true, plain: true, emissive: 0x2fffc0, ei: 0.9 })
    g.add(o)
    colliders.push({ type: 'cyl', x: cx + ox, z: cz + oz, r: 1.3, top: 1000, bottom: cy - 0.5, solid: true })
  }
  group.add(g)
  ctx.fader.add(g, { kind: 'cyl', x: cx, z: cz, r: 5.4, bottom: cy - 1, top: cy + 9 }, 0.3)

  // --- Висячий Сад: стеклянная оранжерея
  const hx = 108
  const hz = -134
  const hy = 11
  const gh = new THREE.Group()
  gh.position.set(hx, hy, hz)
  box(10.6, 0.5, 7.6, 0x9b95bd, 0, 0.1, 0, gh)
  const glass = new THREE.MeshLambertMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.3, emissive: 0x4aa8c8, emissiveIntensity: 0.35, depthWrite: false, side: THREE.DoubleSide })
  const walls = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 7), glass)
  walls.position.y = 2.35
  gh.add(walls)
  const roof = new THREE.Mesh(gableGeo(10.4, 2.6, 7.2), glass)
  roof.position.y = 4.35
  gh.add(roof)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, 4.2, 0.3, 0xe8f2f8, sx * 5, 2.3, sz * 3.5, gh)
  for (const sx of [-1, 0, 1]) box(0.16, 0.16, 7.2, 0xe8f2f8, sx * 5, 4.4, 0, gh)
  for (let i = 0; i < 3; i++) {
    box(7.6, 0.5, 1.0, 0x6b4a2e, 0, 0.55, -2 + i * 2, gh)
    for (let k = 0; k < 6; k++) {
      box(0.5, 0.6, 0.5, 0x3fb552, -3.3 + k * 1.32, 1.1, -2 + i * 2, gh)
      mesh(new THREE.OctahedronGeometry(0.28, 0), [0xff7ac0, 0xffd84a, 0xffffff, 0x9f7bff, 0xff8a3d, 0x59e0ff][(i + k) % 6], -3.3 + k * 1.32, 1.65, -2 + i * 2, gh, { flat: true, plain: true })
    }
  }
  group.add(gh)
  colliders.push({ type: 'box', x: hx, z: hz, hw: 5.3, hd: 3.8, top: hy + 4.6, bottom: hy - 0.5, solid: true })
}

// ---------------------------------------------------------------- всё вместе: дома, деревня, фонари вдоль троп
export function buildSettlements(ctx: Ctx, cams: CamBlock[]): void {
  for (const h of HOUSES) buildHouse(ctx, h, cams)
  buildVillageCentre(ctx)
  buildPier(ctx)
  buildCamp(ctx)
  buildLandmarks(ctx)
  buildSigns(ctx)
  // фонари вдоль главных троп
  const main = [PATHS[0], PATHS[1], PATHS[4], PATHS[3], PATHS[5], PATHS[2], PATHS[6]]
  let k = 0
  for (const p of main) {
    for (let i = 0; i + 1 < p.pts.length; i++) {
      const [ax, az] = p.pts[i]
      const [bx, bz] = p.pts[i + 1]
      const len = Math.hypot(bx - ax, bz - az)
      const n = Math.max(1, Math.floor(len / 17))
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n
        const nx = -(bz - az) / len
        const nz = (bx - ax) / len
        const side = k++ % 2 ? 1 : -1
        const x = ax + (bx - ax) * t + nx * side * (p.w / 2 + 1.5)
        const z = az + (bz - az) * t + nz * side * (p.w / 2 + 1.5)
        if (mesaAt(x, z, -2)) continue
        if (HOUSES.some((h) => !h.y && Math.hypot(h.x - x, h.z - z) < 7)) continue
        if (Math.hypot(x - WELL.x, z - WELL.z) < 14 && Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 15) continue
        if (Math.hypot(x - GROVE.x, z - GROVE.z) < 6) continue
        lamp(ctx, x, z)
      }
    }
  }
}
