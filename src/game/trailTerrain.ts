import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { lerp, noiseTexture, smooth } from './materials'
import { CORR_END, GLADE_S0, GLADE_Y, PLATEAU_END, S_BEG, trailBounds, trailDistClamped, trailProject, type Proj } from './trailPath'

// =====================================================================
//  Рельеф «Тропы Филина».
//  Никаких плоских стен по бокам: у коридора — пологие лесные холмы (как на первом уровне),
//  у озера — пологие берега, на подъёме вокруг платформ — низина с лесом,
//  а дальше кольцо холмов и высокие горы на горизонте. Вершина с домиком — настоящая гора:
//  спереди скальный обрыв, по бокам лесистые склоны.
// =====================================================================

export const TRAIL_WATER_Y = -2.6
export const TRAIL_DEATH_Y = -3.6

// ---------------------------------------------------------------- шум
function h2(ix: number, iz: number) {
  let n = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263)) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
/** гладкий шум 0..1 */
export function vnoise(x: number, z: number) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const u = fx * fx * (3 - 2 * fx)
  const v = fz * fz * (3 - 2 * fz)
  const a = h2(ix, iz)
  const b = h2(ix + 1, iz)
  const c = h2(ix, iz + 1)
  const d = h2(ix + 1, iz + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export function fbm(x: number, z: number) {
  return vnoise(x, z) * 0.55 + vnoise(x * 2.1 + 7, z * 2.1 - 3) * 0.3 + vnoise(x * 4.3 - 5, z * 4.3 + 11) * 0.15
}

// ---------------------------------------------------------------- озеро
const LAKE_S0 = 78
const LAKE_S1 = 192
/**
 * Озеро шире тропы от самого входа (нельзя обойти платформы по берегу) и тянется под всем подъёмом до подножия горы:
 * упал с платформы — упал в воду и вернулся на чекпоинт, как на первом уровне.
 */
export const lakeR = (s: number) => (15 + 10 * smooth(80, 106, s)) * (1 - 0.4 * smooth(120, 184, s))
/** доля озера в последней посчитанной точке (для раскраски) */
let lastLake = 0

// ---------------------------------------------------------------- высота
export function terrainFrom(x: number, z: number, s: number, d: number): number {
  const wob = fbm(x * 0.05 + 2, z * 0.05 - 4)
  const near = smooth(2, 11, d)
  const g = (fbm(x * 0.08, z * 0.08) - 0.5) * 2.4 * (0.25 + 0.75 * near)

  // озеро
  const Rn = lakeR(s) + (wob - 0.5) * 4
  const dl = Math.hypot(d, Math.max(0, LAKE_S0 - s, s - LAKE_S1))
  const lk = 1 - smooth(Rn - 4.5, Rn + 1.5, dl)
  lastLake = lk

  // холмы: пологие лесные склоны → кольцо холмов → гребень, за которым горы
  const hn = fbm(x * 0.026 + 13, z * 0.026 - 7)
  let hill = smooth(9, 30, d) * (3.5 + hn * 4.5) + smooth(28, 72, d) * (7 + hn * 8) + smooth(68, 100, d) * (22 + hn * 10)
  hill += (fbm(x * 0.11 + 1, z * 0.11 + 9) - 0.5) * 3 * smooth(12, 40, d)
  hill *= lerp(0.18, 1, smooth(Rn, Rn + 24, dl))
  hill += smooth(-24, -46, s) * 18
  let h = g + hill

  // дно озера: мелко у берега, чуть глубже посередине
  const bed = -4.7 - 1.3 * (1 - smooth(0, Rn, dl)) + (fbm(x * 0.14, z * 0.14) - 0.5) * 0.7
  h = lerp(h, bed, lk)

  // гора с домиком: плато, спереди — скальный мыс-обрыв, по бокам от него отступают лесные склоны
  const gs = -z
  if (gs > 150) {
    const ax = Math.abs(x)
    // кромка плато: у оси тропы — ровно s = 190 (площадка с грибом рядом), дальше отступает волнами
    const edge = GLADE_S0 + 17 * smooth(10, 34, ax) + 5 * fbm(x * 0.09 + 9, 3) * smooth(10, 17, ax)
    const dxp = Math.max(ax - 30, 0)
    const dzp = Math.max(edge - gs, gs - PLATEAU_END, 0)
    const dist = Math.hypot(dxp, dzp)
    const front = gs < edge ? dzp / (dxp + dzp + 1e-4) : 0
    const lenF = lerp(4.4, 26, smooth(8, 17, ax))
    const len = lerp(50, lenF, front)
    if (dist < len) {
      const pm = 1 - smooth(0, len, dist)
      const pf = 1 - smooth(15, 22, ax)
      const top = GLADE_Y + (fbm(x * 0.09, z * 0.09) - 0.5) * 2.4 * (1 - pf)
      // скалы: крупные уступы и контрфорсы, а не гладкая стена
      const big = (fbm(x * 0.16 + 3, z * 0.16) - 0.5) * 12 + (fbm(x * 0.4 + 1, z * 0.4 + 8) - 0.5) * 5.5
      const crag = big * 4 * pm * (1 - pm) * (1 + 0.9 * (1 - smooth(9, 24, ax)))
      h = lerp(h, top, pm) + crag
      lastLake *= 1 - pm
    }
  }
  return h
}

const _p: Proj = { s: 0, lat: 0, d: 0 }
export function trailTerrain(x: number, z: number): number {
  const p = trailProject(x, z, _p)
  return terrainFrom(x, z, p.s, p.d)
}

// ---------------------------------------------------------------- материал рельефа
/** слоистость скал считается в шейдере по мировой высоте: чёткие горизонтальные пласты на любой сетке */
function terrainMaterial(far: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTexture(), flatShading: true, side: far ? THREE.DoubleSide : THREE.FrontSide })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 fnx = normalize(cross(dFdx(vWP), dFdy(vWP)));
      float steep = smoothstep(0.42, 0.78, 1.0 - abs(fnx.y));
      float bnd = sin(vWP.y * 2.3 + sin(vWP.x * 0.31 + vWP.z * 0.27) * 1.6) + 0.5 * sin(vWP.y * 5.1 + vWP.x * 0.2);
      diffuseColor.rgb *= 1.0 + steep * 0.24 * bnd;`,
    )
  }
  m.customProgramCacheKey = () => 'trail-terrain-v1'
  return m
}

// ---------------------------------------------------------------- меш рельефа
export function buildTerrainMesh(updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[]): THREE.Group {
  const CELL = 2.0
  const TS = 24
  const COVER = 100
  const b = trailBounds()
  const minX = Math.floor((b.x0 - COVER - 8) / CELL) * CELL
  const maxX = Math.ceil((b.x1 + COVER + 8) / CELL) * CELL
  const minZ = Math.floor((b.z0 - COVER - 8) / CELL) * CELL
  const maxZ = Math.ceil((b.z1 + COVER + 8) / CELL) * CELL
  const nx = Math.round((maxX - minX) / CELL)
  const nz = Math.round((maxZ - minZ) / CELL)
  const W = nx + 1
  const N = W * (nz + 1)
  const H = new Float32Array(N)
  const S = new Float32Array(N)
  const L = new Float32Array(N)
  const LK = new Float32Array(N)
  const IN = new Uint8Array(N)
  const pr: Proj = { s: 0, lat: 0, d: 0 }
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = minX + i * CELL
      const z = minZ + j * CELL
      const k = j * W + i
      trailProject(x, z, pr)
      const dd = pr.s > 352 ? Math.hypot(pr.d, pr.s - 352) : pr.s < S_BEG ? Math.hypot(pr.d, S_BEG - pr.s) : pr.d
      if (dd < COVER + CELL * 3) {
        H[k] = terrainFrom(x, z, pr.s, pr.d)
        LK[k] = lastLake
        S[k] = pr.s
        L[k] = pr.lat
        IN[k] = dd < COVER ? 1 : 0
      }
    }
  }

  const grassA = new THREE.Color(0x35a84d)
  const grassB = new THREE.Color(0x8ae65c)
  const forest = new THREE.Color(0x2a8a4a)
  const meadow = new THREE.Color(0x74e06a)
  const dirt = new THREE.Color(0xd8b06a)
  const rockDark = new THREE.Color(0x5a5478)
  const moss = new THREE.Color(0x4aa848)
  const sand = new THREE.Color(0xf2dfa0)
  const wet = new THREE.Color(0xc9b47a)
  const deep = new THREE.Color(0x2a3b84)
  const bedBlue = new THREE.Color(0x4a78c8)
  const alpine = new THREE.Color(0xa59bc2)
  const rockWarm = new THREE.Color(0xa8906e)
  const rockCool = new THREE.Color(0x8a80aa)
  const rockDeep = new THREE.Color(0x6d6590)
  const c = new THREE.Color()
  const g2 = new THREE.Color()

  /** на крутых склонах текстура идёт по стене (а не вытягивается в вертикальные полоски) */
  const uvOf = (k: number, x: number, z: number, out: number[]) => {
    const i = k % W
    const j = (k - i) / W
    const hx = H[j * W + Math.min(nx, i + 1)] - H[j * W + Math.max(0, i - 1)]
    const hz = H[Math.min(nz, j + 1) * W + i] - H[Math.max(0, j - 1) * W + i]
    const t = smooth(0.8, 1.4, Math.hypot(hx, hz) / (2 * CELL))
    const along = Math.abs(hx) > Math.abs(hz) ? z : x
    out[0] = (x + (along - x) * t) / 2.6
    out[1] = (z + (H[k] - z) * t) / 2.6
  }
  const _uv = [0, 0]
  const paint = (k: number, x: number, z: number) => {
    const h = H[k]
    const i = k % W
    const j = (k - i) / W
    const hx = H[j * W + Math.min(nx, i + 1)] - H[j * W + Math.max(0, i - 1)]
    const hz = H[Math.min(nz, j + 1) * W + i] - H[Math.max(0, j - 1) * W + i]
    const slope = Math.hypot(hx, hz) / (2 * CELL)
    const s = S[k]
    const lat = L[k]
    const d = Math.abs(lat)
    const n = vnoise(x * 0.7, z * 0.7)
    const m = fbm(x * 0.08 + 5, z * 0.08)
    // трава
    c.copy(grassA).lerp(grassB, 0.25 + n * 0.5)
    c.lerp(forest, smooth(0.5, 0.74, m) * 0.62 * smooth(6, 20, d))
    if (h > 18 && s > 150) c.lerp(meadow, 0.55)
    if (s < CORR_END && s > S_BEG && Math.abs(lat - 0.8 * Math.sin(s * 0.13)) < 1.7) c.lerp(dirt, 0.85)
    // скалы: слоистая порода и мох
    if (slope > 0.95) {
      const wv = fbm(x * 0.045 + 4, z * 0.045 + h * 0.02)
      g2.copy(rockWarm).lerp(rockCool, smooth(0.35, 0.65, wv)).lerp(rockDeep, smooth(0.55, 0.85, n) * 0.4)
      g2.lerp(rockDark, (Math.sin(h * 1.6 + n * 2.4) * 0.5 + 0.5) * 0.2)
      const mn = vnoise(x * 0.28, z * 0.28) * 0.6 + vnoise(x * 0.9 + 7, z * 0.9) * 0.4
      g2.lerp(moss, smooth(0.38, 0.66, mn) * 0.8 * (1 - smooth(2.6, 5.5, slope)))
      c.lerp(g2, smooth(0.95, 1.45, slope))
    }
    if (h > 34) c.lerp(alpine, smooth(34, 44, h) * 0.8)
    // берег и дно озера
    if (LK[k] > 0.01 && h < 0.3) {
      if (h < TRAIL_WATER_Y - 0.25) {
        g2.copy(deep).lerp(bedBlue, smooth(-6.4, -3.2, h))
        g2.lerp(sand, smooth(-3.5, -2.9, h) * 0.55)
        c.lerp(g2, smooth(0.01, 0.3, LK[k]) * 0.95 + 0.05)
      } else {
        g2.copy(wet).lerp(sand, smooth(-2.6, -0.4, h))
        c.lerp(g2, smooth(0.01, 0.25, LK[k]) * smooth(0.35, -0.6, h))
      }
    }
    c.multiplyScalar(0.95 + vnoise(x * 1.9 + 3, z * 1.9) * 0.1)
  }

  const group = new THREE.Group()
  const material = terrainMaterial(false)
  const materialFar = terrainMaterial(true)
  const tiles: { fine: THREE.Mesh; coarse: THREE.Mesh | null; cx: number; cz: number; far: boolean }[] = []
  // грубая версия тайла (каждая третья вершина) + «юбка» по краю, чтобы между тайлами разных LOD не было щелей
  const buildCoarse = (i0: number, j0: number): THREE.Mesh | null => {
    const CS = 3
    const cn = TS / CS
    const cw = cn + 1
    const pos: number[] = []
    const col: number[] = []
    const uvs: number[] = []
    const idx: number[] = []
    const addV = (k: number, dy = 0) => {
      const i = k % W
      const j = (k - i) / W
      const x = minX + i * CELL
      const z = minZ + j * CELL
      paint(k, x, z)
      uvOf(k, x, z, _uv)
      pos.push(x, H[k] + dy, z)
      col.push(c.r, c.g, c.b)
      uvs.push(_uv[0], _uv[1])
    }
    for (let b = 0; b <= cn; b++) for (let a = 0; a <= cn; a++) addV((j0 + b * CS) * W + i0 + a * CS)
    const inC = (a: number, b: number) => IN[(j0 + b * CS) * W + i0 + a * CS] === 1
    const used: boolean[][] = []
    for (let b = 0; b < cn; b++) {
      used.push([])
      for (let a = 0; a < cn; a++) {
        const u = inC(a, b) || inC(a + 1, b) || inC(a, b + 1) || inC(a + 1, b + 1)
        used[b].push(u)
        if (u) {
          const aa = b * cw + a
          const bb = aa + cw
          idx.push(aa, bb, aa + 1, bb, bb + 1, aa + 1)
        }
      }
    }
    if (!idx.length) return null
    // юбка: по каждому краю вниз на 3.5 м
    const skirt = (na: number, nb: number) => {
      const ka = (j0 + Math.floor(na / cw) * CS) * W + i0 + (na % cw) * CS
      const kb = (j0 + Math.floor(nb / cw) * CS) * W + i0 + (nb % cw) * CS
      const base = pos.length / 3
      addV(ka)
      addV(kb)
      addV(ka, -3.5)
      addV(kb, -3.5)
      idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
    }
    for (let a = 0; a < cn; a++) {
      if (used[0][a]) skirt(a, a + 1)
      if (used[cn - 1][a]) skirt(cn * cw + a, cn * cw + a + 1)
    }
    for (let b = 0; b < cn; b++) {
      if (used[b][0]) skirt(b * cw, (b + 1) * cw)
      if (used[b][cn - 1]) skirt(b * cw + cn, (b + 1) * cw + cn)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.setIndex(idx)
    geo.computeBoundingSphere()
    const m = new THREE.Mesh(geo, materialFar)
    m.receiveShadow = true
    m.userData.noMerge = true
    m.visible = false
    return m
  }
  const nti = Math.ceil(nx / TS)
  const ntj = Math.ceil(nz / TS)
  for (let tj = 0; tj < ntj; tj++) {
    for (let ti = 0; ti < nti; ti++) {
      const i0 = ti * TS
      const j0 = tj * TS
      const i1 = Math.min(nx, i0 + TS)
      const j1 = Math.min(nz, j0 + TS)
      const idx: number[] = []
      for (let j = j0; j < j1; j++) {
        for (let i = i0; i < i1; i++) {
          const a = j * W + i
          if (IN[a] || IN[a + 1] || IN[a + W] || IN[a + W + 1]) {
            const aa = (j - j0) * (i1 - i0 + 1) + (i - i0)
            const bb = aa + (i1 - i0 + 1)
            idx.push(aa, bb, aa + 1, bb, bb + 1, aa + 1)
          }
        }
      }
      if (!idx.length) continue
      const w = i1 - i0 + 1
      const cnt = w * (j1 - j0 + 1)
      const pos = new Float32Array(cnt * 3)
      const col = new Float32Array(cnt * 3)
      const nor = new Float32Array(cnt * 3)
      const uv = new Float32Array(cnt * 2)
      let o = 0
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * W + i
          const x = minX + i * CELL
          const z = minZ + j * CELL
          pos[o * 3] = x
          pos[o * 3 + 1] = H[k]
          pos[o * 3 + 2] = z
          nor[o * 3 + 1] = 1
          uvOf(k, x, z, _uv)
          uv[o * 2] = _uv[0]
          uv[o * 2 + 1] = _uv[1]
          paint(k, x, z)
          col[o * 3] = c.r
          col[o * 3 + 1] = c.g
          col[o * 3 + 2] = c.b
          o++
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeBoundingSphere()
      const mesh = new THREE.Mesh(geo, material)
      mesh.receiveShadow = true
      mesh.userData.noMerge = true
      group.add(mesh)
      const coarse = i1 - i0 === TS && j1 - j0 === TS ? buildCoarse(i0, j0) : null
      if (coarse) group.add(coarse)
      tiles.push({ fine: mesh, coarse, cx: minX + ((i0 + i1) / 2) * CELL, cz: minZ + ((j0 + j1) / 2) * CELL, far: false })
    }
  }
  // дальние тайлы рисуются грубо: в 10 раз меньше треугольников, на глаз в дымке разницы нет
  updaters.push((_t, _dt, f) => {
    for (const t of tiles) {
      if (!t.coarse) continue
      const far = Math.hypot(f.x - t.cx, f.z - t.cz) > 104
      if (far !== t.far) {
        t.far = far
        t.fine.visible = !far
        t.coarse.visible = far
      }
    }
  })
  group.userData.noMerge = true
  return group
}

// ---------------------------------------------------------------- горы на горизонте
/**
 * Несколько рядов гор: у подножия — тёмный лес, выше — сине-фиолетовая порода, на макушках — снег.
 * Все горы склеены в один меш (один draw call), плоское затенение, вершинные цвета.
 */
export function buildMountains(rand: () => number): THREE.Group {
  const b = trailBounds()
  const sectors: THREE.BufferGeometry[][] = Array.from({ length: 8 }, () => [])
  const mx0 = (b.x0 + b.x1) / 2
  const mz0 = (b.z0 + b.z1) / 2
  let geos: THREE.BufferGeometry[] = sectors[0]
  const cBase = new THREE.Color()
  const cMid = new THREE.Color()
  const cTop = new THREE.Color()
  const snow = new THREE.Color(0xf6f2ff)
  const tmp = new THREE.Color()

  const peak = (cx: number, cz: number, R: number, Ht: number, hue: number) => {
    geos = sectors[Math.min(7, Math.floor(((Math.atan2(cz - mz0, cx - mx0) + Math.PI) / (Math.PI * 2)) * 8))]
    const SEG = Math.max(11, Math.min(18, Math.round(R / 7)))
    const RINGS = Math.max(8, Math.min(11, Math.round(Ht / 22)))
    const y0 = -18
    const phase = rand() * 6.28
    const ridge = 0.16 + rand() * 0.2
    const phase2 = rand() * 6.28
    const rot = rand() * 6.28
    const verts: number[][][] = []
    for (let j = 0; j <= RINGS; j++) {
      const f = j / RINGS
      const ring: number[][] = []
      const cnt = j === RINGS ? 1 : SEG
      for (let k = 0; k < cnt; k++) {
        const a = rot + (k / SEG) * Math.PI * 2 + (rand() - 0.5) * 0.2
        const r = R * Math.pow(1 - f, 0.95) * (1 + ridge * Math.sin(a * 3 + phase) * (1 - f) + ridge * 0.6 * Math.sin(a * 5 + phase2) * (1 - f) + (rand() - 0.5) * 0.24)
        const y = y0 + (Ht - y0) * (1 - Math.pow(1 - f, 1.4)) * (1 + (rand() - 0.5) * 0.13) + (f > 0.2 && f < 0.95 ? (rand() - 0.5) * Ht * 0.05 : 0)
        ring.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, f])
      }
      verts.push(ring)
    }
    const pos: number[] = []
    const col: number[] = []
    const tri = (p0: number[], p1: number[], p2: number[]) => {
      pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2])
      const hy = (p0[1] + p1[1] + p2[1]) / 3
      const fh = (hy - y0) / (Ht - y0)
      const nz = rand() * 0.14
      const ang = Math.atan2((p0[2] + p1[2] + p2[2]) / 3 - cz, (p0[0] + p1[0] + p2[0]) / 3 - cx)
      cBase.setHex(0x2b7f74).offsetHSL(hue, 0, 0)
      cMid.setHex(0x7c76b8).offsetHSL(hue, 0, 0)
      cTop.setHex(0xa79fd0).offsetHSL(hue, 0, 0)
      if (fh < 0.3) tmp.copy(cBase).lerp(cMid, smooth(0.1, 0.3, fh))
      else tmp.copy(cMid).lerp(cTop, smooth(0.3, 0.66, fh))
      tmp.lerp(snow, smooth(0.6 + nz, 0.74 + nz, fh))
      tmp.multiplyScalar(0.84 + 0.14 * Math.sin(ang * 6 + phase) + rand() * 0.16)
      for (let q = 0; q < 3; q++) col.push(tmp.r, tmp.g, tmp.b)
    }
    for (let j = 0; j < RINGS; j++) {
      const A = verts[j]
      const B = verts[j + 1]
      for (let k = 0; k < SEG; k++) {
        const k1 = (k + 1) % SEG
        if (j === RINGS - 1) {
          tri(A[k], B[0], A[k1])
        } else {
          tri(A[k], B[k], A[k1])
          tri(A[k1], B[k], B[k1])
        }
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.computeVertexNormals()
    geos.push(g)
  }

  // решётка кандидатов: берём те, что стоят далеко от тропы
  const STEP = 58
  for (let x = b.x0 - 340; x <= b.x1 + 340; x += STEP) {
    for (let z = b.z0 - 340; z <= b.z1 + 340; z += STEP) {
      const px = x + (rand() - 0.5) * 40
      const pz = z + (rand() - 0.5) * 40
      const dd = trailDistClamped(px, pz, S_BEG, 420)
      if (dd < 175 || dd > 370) continue
      const far = (dd - 175) / 195
      const Ht = (50 + rand() * 80) * (0.8 + far * 0.8)
      peak(px, pz, Ht * 0.5 + 22 + rand() * 12, Ht, (rand() - 0.5) * 0.05)
    }
  }
  // главные вершины за домом Филина
  for (let i = 0; i < 7; i++) {
    const Ht = 250 + rand() * 90
    peak(-270 + i * 90 + (rand() - 0.5) * 30, -600 - rand() * 70, Ht * 0.5 + 60, Ht, 0.02)
  }
  // и пара гигантов за стартом, чтобы при повороте камеры горизонт не был пустым
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI
    peak(b.x0 - 120 - rand() * 120, b.z1 + 100 - Math.sin(a) * 260, 110 + rand() * 50, 140 + rand() * 60, -0.02)
  }

  // 8 секторов вокруг уровня: камера не рисует те, что за спиной
  const out = new THREE.Group()
  const mt = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x2a2f70, emissiveIntensity: 0.32 })
  for (const list of sectors) {
    if (!list.length) continue
    const merged = mergeGeometries(list, false)
    list.forEach((g) => g.dispose())
    merged.computeBoundingSphere()
    const m = new THREE.Mesh(merged, mt)
    m.castShadow = false
    m.receiveShadow = false
    m.userData.noMerge = true
    out.add(m)
  }
  out.userData.noMerge = true
  return out
}

// ---------------------------------------------------------------- облака
export function buildClouds(group: THREE.Group, updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[], rand: () => number) {
  const b = trailBounds()
  const cx0 = (b.x0 + b.x1) / 2
  const cz0 = (b.z0 + b.z1) / 2
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xaab6e8, emissiveIntensity: 0.55, flatShading: true })
  const clouds: THREE.Mesh[] = []
  for (let i = 0; i < 26; i++) {
    const parts: THREE.BufferGeometry[] = []
    const n = 4 + Math.floor(rand() * 3)
    for (let k = 0; k < n; k++) {
      const g = new THREE.IcosahedronGeometry(5 + rand() * 5, 0)
      g.scale(1, 0.6, 1)
      g.translate(k * 7 - n * 3.5, rand() * 3, rand() * 4)
      parts.push(g)
    }
    const geo = mergeGeometries(parts, false)
    parts.forEach((g) => g.dispose())
    const m = new THREE.Mesh(geo, cloudMat)
    const low = i % 3 !== 0
    const a = rand() * Math.PI * 2
    const r = 90 + rand() * 230
    m.position.set(cx0 + Math.cos(a) * r, low ? 52 + rand() * 46 : 125 + rand() * 30, cz0 + Math.sin(a) * r)
    m.scale.setScalar(1.3 + rand() * 1.1)
    m.castShadow = false
    m.userData.noMerge = true
    group.add(m)
    clouds.push(m)
  }
  updaters.push((_t, dt) => {
    for (const c of clouds) {
      c.position.x += dt * 1.3
      if (c.position.x > cx0 + 340) c.position.x = cx0 - 340
    }
  })
}
