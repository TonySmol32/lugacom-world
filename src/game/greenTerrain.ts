import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { box, mesh, noiseTexture, smooth } from './materials'
import { glowTexture } from './packets'
import { canvasTexture, type Collider } from './level'
import type { OccluderFader } from './camFade'
import { terrainTiles } from './tiles'
import { vnoise, fbm } from './trailTerrain'
import {
  BRIDGES, GROVE, INFECTED, ISLANDS, MESAS, POND, POND_Y, START, STAIRS, STEP_RUN, VILLAGE, VIRUS_SPOTS, WORLD_R,
  gnHeight, mesaAt, mesaEdgeDist, pathGap, stairSteps, type IslandDef, type Mesa, type StairDef,
} from './greenLayout'

// =====================================================================================
//  Зелёная сеть: рельеф, платформы второго яруса, лестницы, мосты, парящие острова,
//  озеро, небо, горы и облака.
// =====================================================================================

export type Upd = (t: number, dt: number, focus: THREE.Vector3) => void
export interface Ctx {
  group: THREE.Group
  colliders: Collider[]
  updaters: Upd[]
  rand: () => number
  /** прозрачные преграды для камеры (скалы, дома, древние деревья) */
  fader: OccluderFader
}

const c3 = (hex: number) => new THREE.Color(hex)
const mix = (out: THREE.Color, b: THREE.Color, k: number) => out.lerp(b, Math.max(0, Math.min(1, k)))
const hash2 = (x: number, z: number) => {
  let n = Math.imul(Math.floor(x) * 374761393 + Math.floor(z) * 668265263, 1274126177)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// ---------------------------------------------------------------- рельеф
const GRASS_A = c3(0x3fb552)
const GRASS_B = c3(0x8ae65c)
const FOREST = c3(0x2a8a4a)
const MEADOW = c3(0x7fe86a)
const DIRT = c3(0xdcb46e)
const DIRT2 = c3(0xc9a25c)
const ROCKC = c3(0x8f89ab)
const SAND = c3(0xf2dfa0)
const MUD = c3(0xb39a64)
const BAD_A = c3(0x5b3a8a)
const BAD_B = c3(0x7a3fb8)
const GLOW_A = c3(0x3fd9b0)
const GLOW_B = c3(0xa0f58a)
const COBBLE = c3(0xcfc3a8)
const COBBLE2 = c3(0xb4a78c)

function terrainMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTexture() })
}

export function buildTerrain(ctx: Ctx): void {
  const CELL = 2.5
  const n = Math.round((WORLD_R * 2) / CELL)
  const W = n + 1
  const geo = new THREE.PlaneGeometry(WORLD_R * 2, WORLD_R * 2, n, n)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  const H = new Float32Array(W * W)
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * W + i
      const x = -WORLD_R + i * CELL
      const z = -WORLD_R + j * CELL
      H[k] = gnHeight(x, z)
      pos.setXYZ(k, x, H[k], z)
      uv.setXY(k, x / 9, z / 9)
    }
  }
  const col = new Float32Array(W * W * 3)
  const c = new THREE.Color()
  const spots = VIRUS_SPOTS.filter((v) => !mesaAt(v.x, v.z))
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * W + i
      const x = -WORLD_R + i * CELL
      const z = -WORLD_R + j * CELL
      const h = H[k]
      const n1 = fbm(x * 0.045 + 5, z * 0.045)
      const n2 = fbm(x * 0.13, z * 0.13 + 4)
      c.copy(GRASS_A).lerp(GRASS_B, smooth(0.34, 0.66, n1))
      c.multiplyScalar(0.9 + n2 * 0.22)
      // лесная подстилка потемнее, луга светлее
      const f = fbm(x * 0.02 + 50, z * 0.02)
      mix(c, FOREST, (1 - smooth(0.3, 0.55, f)) * 0.5)
      mix(c, MEADOW, smooth(0.6, 0.78, f) * 0.5)
      // вход: светлая лужайка
      mix(c, MEADOW, (1 - smooth(8, 38, Math.hypot(x - START.x, z - START.z))) * 0.55)
      // склоны — камень
      const e = CELL
      const sx = Math.abs(H[Math.min(n, i + 1) + j * W] - H[Math.max(0, i - 1) + j * W]) / (2 * e)
      const sz = Math.abs(H[i + Math.min(n, j + 1) * W] - H[i + Math.max(0, j - 1) * W]) / (2 * e)
      mix(c, ROCKC, smooth(0.32, 0.6, Math.max(sx, sz)) * 0.8)
      // светлячковая роща
      const dg = Math.hypot(x - GROVE.x, z - GROVE.z)
      mix(c, GLOW_A.clone().lerp(GLOW_B, n2), (1 - smooth(6, GROVE.r + 4, dg)) * 0.85)
      // заражённая пуща
      const di = Math.hypot(x - INFECTED.x, z - INFECTED.z)
      mix(c, BAD_A.clone().lerp(BAD_B, smooth(0.35, 0.7, n2)), (1 - smooth(12, INFECTED.r + 10, di)) * 0.92)
      // пятна заражения вокруг гнёзд
      let bad = 0
      for (const s of spots) {
        const d = Math.hypot(x - s.x, z - s.z)
        if (d < 6.5) bad = Math.max(bad, 1 - smooth(2.2, 6.5, d))
      }
      if (bad > 0) mix(c, BAD_A.clone().lerp(BAD_B, n2), bad * 0.85)
      // деревенская площадь
      const dv = Math.hypot(x - VILLAGE.x, z - VILLAGE.z)
      if (dv < 15) mix(c, hash2(x / 2.5, z / 2.5) > 0.5 ? COBBLE : COBBLE2, 1 - smooth(11, 15, dv))
      // озеро: берег — песок, дно — ил
      const dp = Math.hypot(x - POND.x, z - POND.z)
      if (dp < POND.r + 6) {
        mix(c, SAND, smooth(POND_Y + 1.0, POND_Y, h) * 0.95)
        mix(c, MUD, smooth(POND_Y - 0.5, POND_Y - 1.4, h) * 0.9)
      }
      // тропы
      if (!mesaAt(x, z, -3)) {
        const g = pathGap(x, z)
        if (g < 1.6) mix(c, hash2(x * 2, z * 2) > 0.8 ? DIRT2 : DIRT, 1 - smooth(-0.2, 1.6, g))
      }
      col[k * 3] = c.r
      col[k * 3 + 1] = c.g
      col[k * 3 + 2] = c.b
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeVertexNormals()
  const tiles = terrainTiles(geo, n, n, 8, 8, terrainMaterial())
  ctx.group.add(tiles)
}

// ---------------------------------------------------------------- поверхность платформ (рисуем в текстуру)
type RGB = [number, number, number]
const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]
const lerpRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const FLOWER_COLS = [rgb(0xffd84a), rgb(0xffffff), rgb(0xff7ac0), rgb(0x9f7bff), rgb(0xff8a3d), rgb(0x59e0ff)]

function topColor(m: Mesa, x: number, z: number): RGB {
  const dx = x - m.x
  const dz = z - m.z
  const r = Math.hypot(dx, dz)
  const n1 = fbm(x * 0.07 + 5, z * 0.07)
  const n2 = hash2(x * 2.2, z * 2.2)
  let a = rgb(0x3fb552)
  let b = rgb(0x86e05a)
  if (m.id === 'west') {
    a = rgb(0x2f9a55)
    b = rgb(0x62bf66)
  } else if (m.id === 'crown') {
    a = rgb(0x2bbf98)
    b = rgb(0x86f5c8)
  } else if (m.id === 'garden') {
    a = rgb(0x4fc85a)
    b = rgb(0xa6f06a)
  }
  let c = lerpRGB(a, b, smooth(0.3, 0.7, n1))
  const sh = 0.92 + n2 * 0.14
  c = [c[0] * sh, c[1] * sh, c[2] * sh]
  // цветочные пятна
  const fl = fbm(x * 0.05 - 9, z * 0.05 + 3)
  if (fl > 0.64 && n2 > 0.88) c = FLOWER_COLS[Math.floor(hash2(x * 0.5, z * 0.5) * FLOWER_COLS.length)]
  // кромка: светлая
  const ed = -mesaEdgeDist(m, x, z)
  if (ed < 2.4) c = lerpRGB(c, rgb(0xd6f07a), (1 - ed / 2.4) * 0.55)

  // оформление площадок по платформам
  if (m.id === 'center') {
    if (r < 9.4) {
      const chk = (Math.floor(dx / 1.6) + Math.floor(dz / 1.6)) & 1
      c = chk ? rgb(0xcfd3e6) : rgb(0xb9bed8)
      if (Math.abs(r - 8.6) < 0.35) c = rgb(0x59ffc8)
      if (r < 3.2) c = rgb(0xa8b0d6)
    }
    if (Math.abs(r - 24) < 0.5 || Math.abs(r - 36.5) < 0.3) c = lerpRGB(c, rgb(0x8ff5c8), 0.55)
  } else if (m.id === 'west') {
    if (r > 13.5 && r < 17) c = (Math.floor(Math.atan2(dz, dx) * 6) + Math.floor(r)) & 1 ? rgb(0x9b95bd) : rgb(0x8a84ac)
    if (r < 13 && n2 > 0.6) c = lerpRGB(c, rgb(0x2a8a4a), 0.5)
  } else if (m.id === 'crown') {
    if (r < 10) {
      c = (Math.floor(dx / 1.4) + Math.floor(dz / 1.4)) & 1 ? rgb(0x1d6a66) : rgb(0x23807a)
      if (Math.abs(r - 9.3) < 0.3 || Math.abs(r - 5.4) < 0.25) c = rgb(0x8fffe0)
      const a8 = Math.atan2(dz, dx)
      if (r < 9.3 && Math.abs(Math.sin(a8 * 4)) < 0.05) c = rgb(0x8fffe0)
    } else if (Math.abs(r - 12.4) < 0.35 || Math.abs(r - 26) < 0.3) c = lerpRGB(c, rgb(0x8fffe0), 0.8)
  } else if (m.id === 'garden') {
    const row = Math.floor((z - m.z) / 4.2)
    const inBed = Math.abs(x - m.x) < 24 && Math.abs(z - m.z) < 20 && ((z - m.z) / 4.2 - row) > 0.28
    if (inBed) {
      const pal = [rgb(0xff7ac0), rgb(0xffd84a), rgb(0x9f7bff), rgb(0xff8a3d), rgb(0xffffff)]
      c = hash2(x * 1.4, row * 7) > 0.35 ? pal[((row % pal.length) + pal.length) % pal.length] : rgb(0x3a9a44)
    }
  } else if (m.id === 'east') {
    // под грибами — клумбы из земли
    if (Math.abs(x - m.x) < 24 && Math.abs(z - m.z) < 19) {
      const gx = ((x - m.x + 100) % 15) - 7.5
      const gz = ((z - m.z + 100) % 12) - 6
      if (Math.hypot(gx, gz) < 4.4) c = lerpRGB(c, rgb(0x8a6a44), 0.55 + n2 * 0.3)
    }
  }
  // тропы (кроме площадок)
  const g = pathGap(x, z)
  if (g < 0.2 && ed > 0.4) {
    c = n2 > 0.82 ? rgb(0xb8965a) : rgb(0xe0c484)
    if (g < -0.95) c = lerpRGB(c, rgb(0xeed79a), 0.5)
  }
  return c
}

function topTexture(m: Mesa): THREE.CanvasTexture {
  const S = m.r > 40 ? 1024 : 768
  const half = Math.max(m.hw, m.hd) + 1
  const B = m.r > 40 ? 6 : 5
  return canvasTexture(S, S, (g) => {
    const img = g.createImageData(S, S)
    const d = img.data
    for (let by = 0; by < S; by += B) {
      for (let bx = 0; bx < S; bx += B) {
        const x = m.x + ((bx + B / 2) / S - 0.5) * 2 * half
        const z = m.z + ((by + B / 2) / S - 0.5) * 2 * half
        const c = topColor(m, x, z)
        for (let yy = 0; yy < B; yy++) {
          for (let xx = 0; xx < B; xx++) {
            const o = ((by + yy) * S + bx + xx) * 4
            d[o] = c[0]
            d[o + 1] = c[1]
            d[o + 2] = c[2]
            d[o + 3] = 255
          }
        }
      }
    }
    g.putImageData(img, 0, 0)
  })
}

// ---------------------------------------------------------------- платформы
const STRATA = [0xa8977f, 0x8f89ab, 0x9a8a72, 0x7e7899, 0xb0a088, 0x8a7d6e]

interface LoopPt {
  x: number
  z: number
  nx: number
  nz: number
}
function mesaLoop(m: Mesa): LoopPt[] {
  const pts: LoopPt[] = []
  if (m.kind === 'cyl') {
    const N = Math.max(56, Math.round(m.r * 1.7))
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2
      pts.push({ x: m.x + Math.cos(a) * m.r, z: m.z + Math.sin(a) * m.r, nx: Math.cos(a), nz: Math.sin(a) })
    }
    return pts
  }
  const { hw, hd } = m
  const sides: [number, number, number, number, number, number][] = [
    [-hw, -hd, hw, -hd, 0, -1],
    [hw, -hd, hw, hd, 1, 0],
    [hw, hd, -hw, hd, 0, 1],
    [-hw, hd, -hw, -hd, -1, 0],
  ]
  sides.forEach(([x0, z0, x1, z1, nx, nz], si) => {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const cnt = Math.ceil(len / 2.6)
    const prev = sides[(si + 3) % 4]
    for (let i = 0; i < cnt; i++) {
      const t = i / cnt
      let ax = nx
      let az = nz
      if (i === 0) {
        ax = nx + prev[4]
        az = nz + prev[5]
        const l = Math.hypot(ax, az)
        ax /= l
        az /= l
      }
      pts.push({ x: m.x + x0 + (x1 - x0) * t, z: m.z + z0 + (z1 - z0) * t, nx: ax, nz: az })
    }
  })
  return pts
}

function buildMesa(ctx: Ctx, m: Mesa): void {
  const { group, colliders, rand } = ctx
  // --- верхняя площадка с нарисованной текстурой
  const tex = topTexture(m)
  tex.magFilter = THREE.NearestFilter
  tex.anisotropy = 4
  const topMat = new THREE.MeshLambertMaterial({ map: tex })
  let topGeo: THREE.BufferGeometry
  if (m.kind === 'cyl') topGeo = new THREE.CircleGeometry(m.r + 0.25, 96)
  else topGeo = new THREE.PlaneGeometry(m.hw * 2 + 0.5, m.hd * 2 + 0.5)
  topGeo.rotateX(-Math.PI / 2)
  const half = Math.max(m.hw, m.hd) + 1
  const tp = topGeo.getAttribute('position')
  const tu = topGeo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i) + m.x
    const z = tp.getZ(i) + m.z
    tu.setXY(i, 0.5 + (x - m.x) / (2 * half), 1 - (0.5 + (z - m.z) / (2 * half)))
  }
  const top = new THREE.Mesh(topGeo, topMat)
  top.position.set(m.x, m.top, m.z)
  top.receiveShadow = true
  top.userData.noMerge = true
  group.add(top)

  // --- слоистый склон
  const loopPts = mesaLoop(m)
  const N = loopPts.length
  const J = 8
  const positions: number[] = []
  const colors: number[] = []
  const tmp = new THREE.Color()
  for (let j = 0; j <= J; j++) {
    const u = j / J
    const y = j === 0 ? m.top : m.top - 0.7 - (m.top + 5.5) * Math.pow((j - 1) / (J - 1), 0.95)
    for (let k = 0; k < N; k++) {
      const p = loopPts[k]
      let off = 0.25 + Math.pow(u, 1.6) * 4.2
      if (j > 0) off += vnoise(k * 0.31 + m.x * 0.13, j * 0.85 + m.z * 0.11) * (0.5 + u * 2.4) - (j % 2 ? 0.55 : 0) * Math.min(1, u * 2)
      off = Math.max(0.3, off)
      positions.push(p.x + p.nx * off, y, p.z + p.nz * off)
      if (j === 0) tmp.setHex(0x9be05a)
      else if (j === 1) tmp.setHex(0x7a5a3a)
      else tmp.setHex(STRATA[(j + Math.floor(k / 9)) % STRATA.length])
      const jit = 0.88 + hash2(k, j) * 0.2
      colors.push(tmp.r * jit, tmp.g * jit, tmp.b * jit)
    }
  }
  const idx: number[] = []
  for (let j = 0; j < J; j++) {
    for (let k = 0; k < N; k++) {
      const a = j * N + k
      const b = j * N + ((k + 1) % N)
      const c2 = (j + 1) * N + k
      const d = (j + 1) * N + ((k + 1) % N)
      idx.push(a, c2, b, b, c2, d)
    }
  }
  let sk = new THREE.BufferGeometry()
  sk.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  sk.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  sk.setIndex(idx)
  sk = sk.toNonIndexed()
  sk.computeVertexNormals()
  const skMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  const skirt = new THREE.Mesh(sk, skMat)
  skirt.castShadow = true
  skirt.receiveShadow = true
  skirt.userData.noMerge = true
  group.add(skirt)

  // --- валуны у подножия и лианы на стенах
  const rocks: THREE.BufferGeometry[] = []
  const vines: THREE.BufferGeometry[] = []
  const rc = new THREE.Color()
  const paint = (g: THREE.BufferGeometry, hex: number, br = 1) => {
    const ng = g.index ? g.toNonIndexed() : g
    const cnt = ng.getAttribute('position').count
    const arr = new Float32Array(cnt * 3)
    rc.setHex(hex)
    for (let i = 0; i < cnt; i++) {
      arr[i * 3] = rc.r * br
      arr[i * 3 + 1] = rc.g * br
      arr[i * 3 + 2] = rc.b * br
    }
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3))
    return ng
  }
  for (let k = 0; k < N; k += 2) {
    const p = loopPts[k]
    if (rand() < 0.55) {
      const s = 1.1 + rand() * 2.3
      const g = new THREE.DodecahedronGeometry(s, 0)
      g.scale(1, 0.7, 0.9)
      g.rotateY(rand() * 6)
      const off = 3.5 + rand() * 3.5
      g.translate(p.x + p.nx * off, gnHeight(p.x + p.nx * off, p.z + p.nz * off) + s * 0.3, p.z + p.nz * off)
      rocks.push(paint(g, STRATA[Math.floor(rand() * STRATA.length)], 0.9 + rand() * 0.2))
    }
    if (rand() < 0.5) {
      const len = 2 + rand() * 5
      const g = new THREE.BoxGeometry(0.22, len, 0.22)
      const off = 0.9 + rand() * 1.2
      g.translate(p.x + p.nx * off, m.top - len / 2 - 0.4, p.z + p.nz * off)
      vines.push(paint(g, rand() < 0.7 ? 0x3f9a47 : 0x57b84a))
      if (rand() < 0.5) {
        const lf = new THREE.BoxGeometry(0.7, 0.14, 0.7)
        lf.translate(p.x + p.nx * (off + 0.25), m.top - len - 0.2, p.z + p.nz * (off + 0.25))
        vines.push(paint(lf, 0x6ad04a))
      }
    }
  }
  const decoMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  if (rocks.length) {
    const rm = new THREE.Mesh(mergeGeometries(rocks, false)!, decoMat)
    rm.castShadow = true
    rm.receiveShadow = true
    rm.userData.noMerge = true
    group.add(rm)
  }
  if (vines.length) {
    const vm = new THREE.Mesh(mergeGeometries(vines, false)!, decoMat)
    vm.userData.noMerge = true
    group.add(vm)
  }

  // --- камера: скала становится прозрачной, если закрывает героя
  const shape = m.kind === 'cyl'
    ? ({ kind: 'cyl', x: m.x, z: m.z, r: m.r + 0.6, bottom: -6, top: m.top } as const)
    : ({ kind: 'box', x: m.x, z: m.z, hw: m.hw + 0.6, hd: m.hd + 0.6, bottom: -6, top: m.top } as const)
  ctx.fader.add(skirt, shape, 0.12)
  ctx.fader.add(top, shape, 0.12)

  // --- коллайдер
  if (m.kind === 'cyl') colliders.push({ type: 'cyl', x: m.x, z: m.z, r: m.r, top: m.top, solid: true })
  else colliders.push({ type: 'box', x: m.x, z: m.z, hw: m.hw, hd: m.hd, top: m.top, solid: true })
}

export function buildMesas(ctx: Ctx): void {
  for (const m of MESAS) buildMesa(ctx, m)
}

// ---------------------------------------------------------------- лестницы
export function buildStairs(ctx: Ctx): void {
  for (const s of STAIRS) buildStair(ctx, s)
}

function buildStair(ctx: Ctx, s: StairDef) {
  const { group, colliders } = ctx
  const n = stairSteps(s)
  const rise = s.top / n
  const g = new THREE.Group()
  g.position.set(s.x, 0, s.z)
  g.rotation.y = s.yaw
  const sn = Math.sin(s.yaw)
  const cs = Math.cos(s.yaw)
  for (let i = 0; i < n; i++) {
    const topY = (i + 1) * rise
    const zc = (i + 0.5) * STEP_RUN
    box(s.hw * 2, topY + 0.8, STEP_RUN, i % 2 ? 0xb9b4cf : 0xaaa5c2, 0, (topY - 0.8) / 2, zc, g)
    box(s.hw * 2 + 0.05, 0.1, STEP_RUN + 0.02, 0xe3dff3, 0, topY - 0.02, zc, g, { plain: true })
    for (const sx of [-1, 1]) box(0.7, topY + 1.5, STEP_RUN, 0x8f89ab, sx * (s.hw + 0.35), (topY - 0.8) / 2 + 0.35, zc, g)
    colliders.push({ type: 'box', x: s.x + sn * zc, z: s.z + cs * zc, hw: s.hw, hd: STEP_RUN / 2, rot: s.yaw, top: topY, solid: true })
  }
  // перила и фонарики
  const L = Math.hypot(n * STEP_RUN, s.top)
  const tilt = -Math.atan2(s.top, n * STEP_RUN)
  for (const sx of [-1, 1]) {
    const rail = box(0.16, 0.16, L, 0xc48a4a, sx * (s.hw + 0.45), s.top / 2 + 1.55, (n * STEP_RUN) / 2, g)
    rail.rotation.x = tilt
    for (let i = 1; i < n; i += 5) {
      const zc = (i + 0.5) * STEP_RUN
      const ty = (i + 1) * rise
      box(0.2, 1.5, 0.2, 0x7a4a2c, sx * (s.hw + 0.45), ty + 1.3, zc, g)
      mesh(new THREE.OctahedronGeometry(0.22, 0), 0xfff0a0, sx * (s.hw + 0.45), ty + 2.2, zc, g, { emissive: 0xffd84a, ei: 1, flat: true, plain: true })
    }
  }
  group.add(g)
}

// ---------------------------------------------------------------- мосты
export function buildBridges(ctx: Ctx): void {
  const { group, colliders } = ctx
  for (const b of BRIDGES) {
    const L = Math.abs(b.x1 - b.x0)
    const cx = (b.x0 + b.x1) / 2
    const g = new THREE.Group()
    g.position.set(cx, b.y, b.z)
    const np = Math.floor(L / 0.62)
    for (let i = 0; i < np; i++) {
      const x = -L / 2 + (i + 0.5) * (L / np)
      box(L / np - 0.05, 0.22, b.w, i % 2 ? 0x9a6a3e : 0x8a5a32, x, -0.12, 0, g)
    }
    for (const sz of [-1, 1]) {
      box(L, 0.14, 0.14, 0xd9b06a, 0, 1.05, sz * (b.w / 2 + 0.05), g)
      box(L, 0.1, 0.1, 0xd9b06a, 0, 0.55, sz * (b.w / 2 + 0.05), g)
      box(L, 0.2, 0.2, 0x6a4424, 0, -0.35, sz * (b.w / 2 - 0.2), g)
      const posts = Math.floor(L / 5)
      for (let i = 0; i <= posts; i++) {
        const x = -L / 2 + (i / posts) * L
        box(0.22, 1.5, 0.22, 0x7a4a2c, x, 0.55, sz * (b.w / 2 + 0.05), g)
        if (i % 2 === 0) mesh(new THREE.OctahedronGeometry(0.2, 0), 0xfff0a0, x, 1.45, sz * (b.w / 2 + 0.05), g, { emissive: 0xffd84a, ei: 1, flat: true, plain: true })
      }
    }
    // подвесные тросы вниз (декор)
    for (const sx of [-0.25, 0.25]) box(0.12, 6, 0.12, 0x6a4424, L * sx, -3.2, 0, g)
    group.add(g)
    colliders.push({ type: 'box', x: cx, z: b.z, hw: L / 2, hd: b.w / 2, top: b.y, bottom: b.y - 0.6, solid: true })
    for (const sz of [-1, 1]) colliders.push({ type: 'box', x: cx, z: b.z + sz * (b.w / 2 + 0.05), hw: L / 2, hd: 0.14, top: b.y + 1.1, bottom: b.y - 0.3, solid: true })
  }
}

// ---------------------------------------------------------------- парящие острова
export function buildIslands(ctx: Ctx): void {
  const { group, colliders, rand } = ctx
  const mk = (isl: IslandDef, deco: boolean) => {
    const g = new THREE.Group()
    g.position.set(isl.x, isl.y, isl.z)
    const depth = 3 + isl.r * 0.9
    const cone = new THREE.Mesh(new THREE.ConeGeometry(isl.r * 1.02, depth, 9, 2, true), new THREE.MeshLambertMaterial({ color: 0x9a8a72, flatShading: true, map: noiseTexture() }))
    cone.rotation.x = Math.PI
    cone.position.y = -depth / 2 - 0.2
    cone.rotation.y = rand() * 3
    cone.castShadow = true
    g.add(cone)
    mesh(new THREE.CylinderGeometry(isl.r + 0.08, isl.r * 0.96, 0.7, 9), 0x6b4a2e, 0, -0.38, 0, g, { flat: true })
    mesh(new THREE.CylinderGeometry(isl.r + 0.1, isl.r + 0.1, 0.14, 9), 0x6ad05a, 0, -0.05, 0, g, { flat: true })
    // кристалл-светильник под островом
    mesh(new THREE.OctahedronGeometry(0.6, 0), 0x7dffb8, 0, -depth - 0.4, 0, g, { flat: true, plain: true, emissive: 0x2fff90, ei: 1 })
    if (!deco) {
      // цветы и камешки на острове
      for (let i = 0; i < 4; i++) {
        const a = rand() * 6.28
        const rr = rand() * (isl.r - 0.8)
        mesh(new THREE.OctahedronGeometry(0.16, 0), [0xff7ac0, 0xffd84a, 0xffffff, 0x9f7bff][i], Math.cos(a) * rr, 0.3, Math.sin(a) * rr, g, { flat: true, plain: true })
      }
    }
    group.add(g)
  }
  for (const isl of ISLANDS) {
    mk(isl, false)
    colliders.push({ type: 'cyl', x: isl.x, z: isl.z, r: isl.r, top: isl.y, bottom: isl.y - 3.2, solid: true })
  }
  // декоративные острова в небе (недоступны)
  const sky: IslandDef[] = [
    { x: -90, z: -170, y: 34, r: 7 }, { x: 160, z: -60, y: 42, r: 9 }, { x: -170, z: 40, y: 38, r: 8 }, { x: 40, z: -210, y: 48, r: 10 },
    { x: 190, z: 60, y: 30, r: 6 }, { x: -40, z: 210, y: 36, r: 7 }, { x: 110, z: -190, y: 40, r: 6 },
  ]
  for (const s of sky) {
    mk(s, true)
    // маленькое дерево-ромб
    const t = new THREE.Group()
    t.position.set(s.x, s.y, s.z)
    box(0.5, 2.6, 0.5, 0x7a4a2c, 0, 1.3, 0, t)
    mesh(new THREE.IcosahedronGeometry(1.9, 0), 0x39d27d, 0, 3.6, 0, t, { flat: true, emissive: 0x139a4c, ei: 0.35 })
    group.add(t)
  }
}

// ---------------------------------------------------------------- озеро
export function buildPond(ctx: Ctx): void {
  const { group, updaters } = ctx
  const tex = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = 'rgba(120,190,255,0.5)'
    g.lineWidth = 3
    for (let i = 0; i < 22; i++) {
      const x = (i * 97) % 256
      const y = (i * 53) % 256
      g.beginPath()
      g.arc(x, y, 10 + (i % 5) * 5, 0.2, Math.PI * 0.9)
      g.stroke()
    }
    g.fillStyle = 'rgba(255,255,255,0.9)'
    for (let i = 0; i < 26; i++) g.fillRect((i * 61) % 256, (i * 37) % 256, 4, 4)
  })
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(7, 7)
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(POND.r * 1.3, 56).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x44d4ea, map: tex, emissive: 0x1a7aa8, emissiveIntensity: 0.7, transparent: true, opacity: 0.8 }),
  )
  water.position.set(POND.x, POND_Y, POND.z)
  water.userData.noMerge = true
  group.add(water)
  updaters.push((t) => tex.offset.set(t * 0.012, t * 0.02))
  // кувшинки и камыши — instanced (см. greenFlora), здесь только блики
  const glints = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }))
  glints.scale.set(26, 26, 1)
  glints.position.set(POND.x + 6, POND_Y + 1.4, POND.z - 4)
  group.add(glints)
}

// ---------------------------------------------------------------- небо, горы, облака, дымка
export function buildSky(ctx: Ctx): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(640, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x2f9be0) },
        mid: { value: new THREE.Color(0x7fe0d0) },
        bot: { value: new THREE.Color(0xdcfbe6) },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
        void main(){ float h = clamp(vP.y,-0.3,1.0);
          vec3 c = mix(bot, mid, smoothstep(0.0,0.28,h));
          c = mix(c, top, smoothstep(0.22,0.9,h));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -10
  sky.userData.noMerge = true
  ctx.group.add(sky)
  ctx.updaters.push((_t, _dt, f) => sky.position.set(f.x, 0, f.z))
  return sky
}

export function buildFarLands(ctx: Ctx): void {
  const { group, updaters, rand } = ctx
  // туманная «вода» под краем карты
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xa9f0cc }))
  haze.position.y = -9
  haze.userData.noMerge = true
  group.add(haze)
  updaters.push((_t, _dt, f) => haze.position.set(f.x, -9, f.z))
  // горы по кругу
  const geos: THREE.BufferGeometry[] = []
  const cols = [0x5fae9a, 0x6c9fc4, 0x7b8fd0, 0x54a8a0]
  const tc = new THREE.Color()
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.2
    const R = 330 + rand() * 60
    const h = 70 + rand() * 90
    const w = 60 + rand() * 50
    const g = new THREE.ConeGeometry(w, h, 6 + Math.floor(rand() * 3), 1)
    g.translate(0, h / 2 - 12, 0)
    g.rotateY(rand() * 3)
    g.translate(Math.cos(a) * R, 0, Math.sin(a) * R)
    const ng = g.toNonIndexed()
    const n = ng.getAttribute('position').count
    const arr = new Float32Array(n * 3)
    tc.setHex(cols[i % cols.length])
    for (let k = 0; k < n; k++) {
      const yy = ng.getAttribute('position').getY(k)
      const sn = smooth(h * 0.72 - 12, h - 12, yy)
      arr[k * 3] = tc.r + (0.95 - tc.r) * sn
      arr[k * 3 + 1] = tc.g + (0.97 - tc.g) * sn
      arr[k * 3 + 2] = tc.b + (1 - tc.b) * sn
    }
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3))
    geos.push(ng)
  }
  const mt = new THREE.Mesh(mergeGeometries(geos, false)!, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x335a55, emissiveIntensity: 0.5 }))
  mt.userData.noMerge = true
  group.add(mt)
}

export function buildClouds(ctx: Ctx): void {
  const { group, updaters, rand } = ctx
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xaad8e8, emissiveIntensity: 0.6, flatShading: true })
  const list: THREE.Mesh[] = []
  for (let i = 0; i < 22; i++) {
    const parts: THREE.BufferGeometry[] = []
    const n = 4 + Math.floor(rand() * 3)
    for (let k = 0; k < n; k++) {
      const g = new THREE.IcosahedronGeometry(5 + rand() * 5, 0)
      g.scale(1, 0.6, 1)
      g.translate(k * 7 - n * 3.5, rand() * 3, rand() * 4)
      parts.push(g)
    }
    const geo = mergeGeometries(parts, false)!
    parts.forEach((g) => g.dispose())
    const m = new THREE.Mesh(geo, mat)
    const a = rand() * Math.PI * 2
    const r = 60 + rand() * 260
    m.position.set(Math.cos(a) * r, 70 + rand() * 70, Math.sin(a) * r)
    m.scale.setScalar(1.3 + rand() * 1.1)
    m.userData.noMerge = true
    group.add(m)
    list.push(m)
  }
  updaters.push((_t, dt) => {
    for (const c of list) {
      c.position.x += dt * 1.4
      if (c.position.x > 340) c.position.x = -340
    }
  })
}
