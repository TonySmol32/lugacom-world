import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { noiseTexture, smooth } from './materials'
import { CORR_END, GLADE_S0, PLATEAU_END, riverW, riverX, trailProject, type Proj } from './trailPath'
import { TRAIL_WATER_Y, fbm, terrainFrom, vnoise } from './trailTerrain'

// =====================================================================
//  Лес и мелкая растительность «Тропы Филина» без потери FPS.
//
//  Всё рисуется InstancedMesh'ами, разбитыми на чанки ~36 м:
//   • камера не рисует чанки вне кадра (frustum culling у каждого свой);
//   • у каждого вида — несколько уровней детализации (LOD): ближние деревья — ствол и 4 кроны,
//     средние — ствол и 2 кроны, дальние — один «леденец», совсем далёкие не рисуются;
//   • LOD-меши одного чанка делят общие буферы матриц и цветов (память не растёт);
//   • тени отбрасывает только самый ближний LOD (остальные всё равно вне карты теней);
//   • ствол и крона — один меш: цвет инстанса красит только крону (атрибут aTint).
//  Переключение LOD — десяток сравнений чисел на чанк за кадр.
// =====================================================================

type Upd = (t: number, dt: number, focus: THREE.Vector3) => void

export function scatterMat(emissive: number, ei: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTexture(), flatShading: true, emissive, emissiveIntensity: ei })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTint;').replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
        vColor = vec4( 1.0 );
      #endif
      #ifdef USE_COLOR
        vColor.rgb *= color;
      #endif
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, aTint );
      #endif`,
    )
  }
  m.customProgramCacheKey = () => 'scatter-tint-v1'
  return m
}

const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
function M(x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
  _q.setFromEuler(_e.set(rx, ry, rz))
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz))
}

/** часть модели: цвет запекается в вершины, tint=1 — красится цветом инстанса */
function part(geo: THREE.BufferGeometry, rgb: number, tint: 0 | 1, m: THREE.Matrix4, bright = 1): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone()
  g.applyMatrix4(m)
  const n = g.getAttribute('position').count
  const c = new THREE.Color(rgb)
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    col[i * 3] = Math.min(1, c.r * bright)
    col[i * 3 + 1] = Math.min(1, c.g * bright)
    col[i * 3 + 2] = Math.min(1, c.b * bright)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(n).fill(tint), 1))
  return g
}
const join = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts, false)!
  parts.forEach((p) => p.dispose())
  g.computeBoundingSphere()
  return g
}

// ---------------------------------------------------------------- модели (единичный масштаб)
const ico = new THREE.IcosahedronGeometry(1, 0)
const TRUNK = 0x7a4a2c

export function broadLods(): THREE.BufferGeometry[] {
  const b = 3.4
  const trunk = (seg: number, _open: boolean) => part(new THREE.CylinderGeometry(0.3, 0.55, 3.6, seg, 1, true), TRUNK, 0, M(0, 1.7, 0))
  const blob = (x: number, y: number, z: number, r: number, h: number, br: number, ry: number) => part(ico, 0xffffff, 1, M(x, y, z, r, h, r, 0.2, ry, 0), br)
  const l0 = join([
    trunk(6, false),
    blob(0, b + 0.9, 0, 2.3, 1.9, 1, 0.3),
    blob(0.5, b + 2.5, -0.2, 1.5, 1.25, 1.1, 1.7),
    blob(-1.35, b + 0.6, 0.5, 1.35, 1.05, 0.92, 2.6),
    blob(1.2, b + 0.5, -0.9, 1.2, 1.0, 0.97, 4.1),
  ])
  const l1 = join([trunk(5, true), blob(0, b + 1.1, 0, 2.7, 2.5, 1, 0.5)])
  const l2 = join([part(ico, 0xffffff, 1, M(0, 3.7, 0, 2.5, 3.6, 2.5, 0, 0.5, 0))])
  return [l0, l1, l2]
}

export function pineLods(): THREE.BufferGeometry[] {
  // конусы без днищ: снизу на них никто не смотрит, а треугольников втрое меньше
  const coneOpen = new THREE.ConeGeometry(1, 1, 7, 1, true)
  const tier = (r: number, h: number, y: number, br: number, ry: number, _open = true) => part(coneOpen, 0xffffff, 1, M(0, y, 0, r, h, r, 0, ry, 0), br)
  const trunk = (_open: boolean) => part(new THREE.CylinderGeometry(0.22, 0.4, 1.9, 5, 1, true), TRUNK, 0, M(0, 0.85, 0))
  const l0 = join([trunk(false), tier(2.1, 2.7, 2.0, 0.84, 0.2), tier(1.7, 2.5, 3.3, 0.94, 1.1), tier(1.3, 2.3, 4.5, 1.04, 2.2), tier(0.9, 2.1, 5.6, 1.14, 3.1)])
  const l1 = join([trunk(true), tier(2.0, 3.8, 2.1, 0.9, 0.3, true), tier(1.2, 3.4, 4.8, 1.08, 1.3, true)])
  const l2 = join([part(new THREE.ConeGeometry(1.7, 7.4, 5, 1, true), 0xffffff, 1, M(0, 3.7, 0), 1)])
  return [l0, l1, l2]
}

export function bushLods(): THREE.BufferGeometry[] {
  const l0 = join([part(ico, 0xffffff, 1, M(-0.5, 0.42, 0.1, 0.75, 0.6, 0.7, 0, 0.4, 0), 0.95), part(ico, 0xffffff, 1, M(0.4, 0.58, -0.1, 0.9, 0.78, 0.85, 0, 1.4, 0), 1.1)])
  const l1 = join([part(ico, 0xffffff, 1, M(0, 0.6, 0, 1.3, 0.9, 1.2, 0, 0.4, 0), 1)])
  return [l0, l1]
}

export function rockLods(): THREE.BufferGeometry[] {
  return [join([part(new THREE.DodecahedronGeometry(1, 0), 0xffffff, 1, M(0, 0.45, 0, 1, 0.66, 0.9, 0.2, 0.5, 0.1))])]
}

export function flowerLods(): THREE.BufferGeometry[] {
  return [
    join([
      part(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 3, 1, true), 0x2e8a3a, 0, M(0, 0.2, 0)),
      part(new THREE.OctahedronGeometry(0.17, 0), 0xffffff, 1, M(0, 0.43, 0, 1, 1, 1, 0.6, 0.4, 0)),
    ]),
  ]
}

export function tuftLods(): THREE.BufferGeometry[] {
  const blade = new THREE.ConeGeometry(0.085, 0.62, 3, 1, true)
  const bl = (x: number, z: number, h: number, lx: number, lz: number, br: number) => part(blade, 0xffffff, 1, M(x, 0.3 * h, z, 1, h, 1, lz, 0, -lx), br)
  return [join([bl(0, 0, 1, 0, 0, 1), bl(0.09, 0.03, 0.8, 0.35, 0.1, 0.88), bl(-0.08, -0.04, 0.9, -0.3, -0.2, 1.08)])]
}

export function reedLods(): THREE.BufferGeometry[] {
  const blade = new THREE.ConeGeometry(0.05, 1.5, 3, 1, true)
  const parts: THREE.BufferGeometry[] = []
  const offs: [number, number, number, number][] = [[0, 0, 1.0, 0], [0.2, 0.1, 0.8, 0.22], [-0.18, 0.05, 0.9, -0.2], [0.05, -0.2, 0.7, 0.1]]
  for (const [x, z, h, lean] of offs) {
    parts.push(part(blade, 0x4a9a3a, 0, M(x, 0.75 * h, z, 1, h, 1, lean, 0, -lean * 0.6)))
    parts.push(part(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 5), 0x6b3f22, 0, M(x + lean * 0.5, 1.5 * h, z, 1, 1, 1, lean * 0.3, 0, -lean * 0.6)))
  }
  return [join(parts)]
}

export function lilyLods(): THREE.BufferGeometry[] {
  const pad = new THREE.CircleGeometry(0.62, 9)
  pad.rotateX(-Math.PI / 2)
  const flower = new THREE.ConeGeometry(0.16, 0.3, 6)
  return [join([part(pad, 0x3fbf5a, 0, M(0, 0, 0)), part(pad, 0x3fbf5a, 0, M(0.85, 0, 0.5, 0.6, 1, 0.6)), part(flower, 0xffffff, 1, M(0.05, 0.16, 0.0))])]
}

// ---------------------------------------------------------------- система чанков
interface LodDef {
  geo: THREE.BufferGeometry
  /** дальше этого расстояния (до ближнего края чанка) этот LOD сменяется следующим */
  maxDist: number
  cast?: boolean
}
interface Inst {
  x: number
  y: number
  z: number
  sx: number
  sy: number
  ry: number
  col: number
}
interface Entry {
  meshes: THREE.InstancedMesh[]
  cx: number
  cz: number
  rad: number
  maxD: number[]
  cur: number
  /** первый LOD отбрасывает тени — но только когда чанк вообще попадает в карту теней вокруг героя */
  castable: boolean
}

export class Scatter {
  private kinds = new Map<string, { lods: LodDef[]; material: THREE.Material; ch: number }>()
  private data = new Map<string, Map<string, Inst[]>>()
  private entries: Entry[] = []
  count = 0
  constructor(
    private group: THREE.Group,
    private updaters: Upd[],
  ) {}

  /** ch — размер чанка: мелочь с малой дальностью прорисовки режем крупнее (меньше draw call'ов) */
  kind(id: string, lods: LodDef[], material: THREE.Material, ch = 40) {
    this.kinds.set(id, { lods, material, ch })
    this.data.set(id, new Map())
  }

  add(id: string, x: number, y: number, z: number, sx: number, ry: number, col: number, sy = sx) {
    const m = this.data.get(id)!
    const CH = this.kinds.get(id)!.ch
    const key = `${Math.floor(x / CH)},${Math.floor(z / CH)}`
    let a = m.get(key)
    if (!a) m.set(key, (a = []))
    a.push({ x, y, z, sx, sy, ry, col })
    this.count++
  }

  build(start: THREE.Vector3) {
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    for (const [id, chunks] of this.data) {
      const k = this.kinds.get(id)!
      for (const [key, list] of chunks) {
        const [ci, cj] = key.split(',').map(Number)
        const n = list.length
        const meshes: THREE.InstancedMesh[] = []
        k.lods.forEach((lod, li) => {
          const im = new THREE.InstancedMesh(lod.geo, k.material, n)
          if (li === 0) {
            list.forEach((it, i) => {
              o.position.set(it.x, it.y, it.z)
              o.rotation.set(0, it.ry, 0)
              o.scale.set(it.sx, it.sy, it.sx)
              o.updateMatrix()
              im.setMatrixAt(i, o.matrix)
              im.setColorAt(i, tc.setHex(it.col))
            })
          } else {
            im.instanceMatrix = meshes[0].instanceMatrix
            im.instanceColor = meshes[0].instanceColor
          }
          im.castShadow = !!lod.cast
          im.userData.kind = `${id}${li}`
          im.computeBoundingSphere()
          im.visible = false
          this.group.add(im)
          meshes.push(im)
        })
        this.entries.push({ meshes, cx: (ci + 0.5) * k.ch, cz: (cj + 0.5) * k.ch, rad: k.ch * 0.62, maxD: k.lods.map((l) => l.maxDist), cur: -2, castable: !!k.lods[0].cast })
      }
    }
    const apply = (f: THREE.Vector3) => {
      for (const e of this.entries) {
        const d = Math.max(0, Math.hypot(f.x - e.cx, f.z - e.cz) - e.rad)
        let lod = -1
        for (let i = 0; i < e.maxD.length; i++) {
          if (d < e.maxD[i]) {
            lod = i
            break
          }
        }
        if (lod !== e.cur) {
          e.cur = lod
          for (let i = 0; i < e.meshes.length; i++) e.meshes[i].visible = i === lod
        }
        if (e.castable) {
          const want = lod === 0 && d < 22
          if (e.meshes[0].castShadow !== want) e.meshes[0].castShadow = want
        }
      }
    }
    apply(start)
    this.updaters.push((_t, _dt, f) => apply(f))
  }
}

// ---------------------------------------------------------------- расстановка
export interface Blocker {
  x: number
  z: number
  r: number
}

const BROAD = [0x2fb36b, 0x39d27d, 0x1f9e8a, 0x3dbf5a]
const ACCENT = [0x7a52d6, 0xe05ab0, 0x28b8c8, 0xffb347, 0xd9c94a]
const PINES = [0x1f8a5a, 0x2aa86a, 0x35c27a]
const BUSH = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a, 0x8d93b8]
const ROCKC = [0x9b95bd, 0x8d8aa8, 0xa39cbb, 0x8a7d6e]
const PETAL = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
const GRASS = [0x3fbf58, 0x57cf5a, 0x7ad86a, 0x2fa84a]

export function plantTrail(
  group: THREE.Group,
  updaters: Upd[],
  rand: () => number,
  box: { x0: number; x1: number; z0: number; z1: number },
  blockers: Blocker[],
  startFocus: THREE.Vector3,
) {
  const sc = new Scatter(group, updaters)
  const emis = scatterMat(0x335544, 0.33)
  const pineMat = scatterMat(0x114433, 0.3)
  const plain = scatterMat(0x000000, 0)
  const flowerMat = scatterMat(0x222222, 1)
  const B = broadLods()
  const P = pineLods()
  const U = bushLods()
  sc.kind('broad', [{ geo: B[0], maxDist: 32, cast: true }, { geo: B[1], maxDist: 100 }, { geo: B[2], maxDist: 320 }], emis, 44)
  sc.kind('pine', [{ geo: P[0], maxDist: 32, cast: true }, { geo: P[1], maxDist: 100 }, { geo: P[2], maxDist: 320 }], pineMat, 44)
  sc.kind('bush', [{ geo: U[0], maxDist: 32 }, { geo: U[1], maxDist: 80 }], emis, 52)
  sc.kind('rock', [{ geo: rockLods()[0], maxDist: 90 }], plain, 72)
  sc.kind('flower', [{ geo: flowerLods()[0], maxDist: 48 }], flowerMat, 56)
  sc.kind('tuft', [{ geo: tuftLods()[0], maxDist: 34 }], emis, 56)
  sc.kind('reed', [{ geo: reedLods()[0], maxDist: 80 }], plain, 72)
  sc.kind('lily', [{ geo: lilyLods()[0], maxDist: 80 }], plain, 72)

  const pr: Proj = { s: 0, lat: 0, d: 0 }
  const COVER = 97
  const STEP = 4.3
  const blocked = (x: number, z: number, pad: number) => {
    for (const b of blockers) {
      const dx = x - b.x
      const dz = z - b.z
      const rr = b.r + pad
      if (dx * dx + dz * dz < rr * rr) return true
    }
    return false
  }
  const hAt = (x: number, z: number) => {
    const p = trailProject(x, z, pr)
    return terrainFrom(x, z, p.s, p.d)
  }

  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)]

  // ---------------- деревья
  for (let x = box.x0 - COVER; x <= box.x1 + COVER; x += STEP) {
    for (let z = box.z0 - COVER; z <= box.z1 + COVER; z += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.95
      const pz = z + (rand() - 0.5) * STEP * 0.95
      trailProject(px, pz, pr)
      const s = pr.s
      const d = pr.d
      const dd = s > 352 ? Math.hypot(d, s - 352) : s < -40 ? Math.hypot(d, -40 - s) : d
      if (dd > COVER) continue
      const h = terrainFrom(px, pz, s, d)
      const gs = -pz
      // у самой воды и на воде леса нет
      if (h < -0.9) continue
      // коридор: тропа и её обочины свободны
      if (s < CORR_END + 1 && d < 7.6 + fbm(px * 0.2, pz * 0.2) * 2.2) continue
      // опушка и подъём к ней: поляна остаётся чистой
      if (gs > GLADE_S0 - 6 && gs < PLATEAU_END + 6 && Math.abs(px) < 13.8) continue
      // под платформами подъёма — низкорослый лес, чтобы подниматься над кронами
      if (blocked(px, pz, 3.4)) continue
      // склоны не круче 1.15 (обрывы голые)
      const e = 1.6
      const hx = Math.abs(hAt(px + e, pz) - hAt(px - e, pz))
      const hz = Math.abs(hAt(px, pz + e) - hAt(px, pz - e))
      if (Math.max(hx, hz) / (2 * e) > 1.15) continue
      // поляны-лужайки и неравномерная плотность
      const cl = fbm(px * 0.035 + 50, pz * 0.035)
      if (cl < 0.34 && rand() < 0.78) continue
      if (cl < 0.42 && rand() < 0.3) continue
      const lowClimb = s > 128 && s < 188 && d < 18
      let k = 0.95 + rand() * 0.85
      k *= 1 + 0.55 * smooth(18, 80, d)
      if (s < CORR_END && d < 16) k += 0.5 * (1 - smooth(8, 16, d))
      if (lowClimb) k = Math.min(k, 1.25)
      const pine = rand() < 0.2 + 0.5 * smooth(3, 40, h) + (gs > 185 ? 0.12 : 0)
      const y = h - 0.25 * k
      if (pine) sc.add('pine', px, y, pz, k * 1.05, rand() * 6.28, pick(PINES))
      else sc.add('broad', px, y, pz, k, rand() * 6.28, rand() < 0.88 ? pick(BROAD) : pick(ACCENT))
    }
  }

  // ---------------- кусты, камни, цветы, трава, камыши, кувшинки
  const G2 = 2.6
  for (let x = box.x0 - 60; x <= box.x1 + 60; x += G2) {
    for (let z = box.z0 - 60; z <= box.z1 + 60; z += G2) {
      const px = x + (rand() - 0.5) * G2
      const pz = z + (rand() - 0.5) * G2
      trailProject(px, pz, pr)
      const s = pr.s
      const d = pr.d
      if (d > 46 || s > 352 || s < -38) continue
      const h = terrainFrom(px, pz, s, d)
      const gs = -pz
      // дальняя часть плато — открытый луг с рекой: цветы и трава растут, но не в воде
      const inGlade = gs > GLADE_S0 - 6 && Math.abs(px) < 13.8 && (gs < 300 || Math.abs(px - riverX(gs)) < riverW(gs) / 2 + 1.2)
      const onDirt = s < CORR_END && s > -40 && Math.abs(pr.lat - 0.8 * Math.sin(s * 0.13)) < 1.9
      const blk = blocked(px, pz, 0.6)
      // берег и вода
      if (h < -1.0) {
        if (h > TRAIL_WATER_Y - 0.15 && h < TRAIL_WATER_Y + 0.9 && rand() < 0.16 && !blk) {
          sc.add('reed', px, Math.max(h, TRAIL_WATER_Y - 0.25), pz, 0.9 + rand() * 0.6, rand() * 6.28, 0xffffff)
        } else if (h < TRAIL_WATER_Y - 0.15 && h > TRAIL_WATER_Y - 1.9 && !blk && vnoise(px * 0.11, pz * 0.11) > 0.52 && rand() < 0.5) {
          sc.add('lily', px, TRAIL_WATER_Y + 0.03, pz, 0.8 + rand() * 0.5, rand() * 6.28, pick([0xff8fc8, 0xffffff, 0xffd84a, 0xff9ad0]))
        }
        continue
      }
      if (inGlade || blk) continue
      // в коридоре обочина свободна для цветов, сама тропа — нет
      if (onDirt) continue
      const dense = fbm(px * 0.05 + 9, pz * 0.05 - 2)
      const nearForest = smooth(6, 14, d)
      // кусты
      if (rand() < 0.15 + 0.12 * nearForest && (d > 6.5 || s > CORR_END)) {
        sc.add('bush', px, h - 0.05, pz, 0.7 + rand() * 0.7, rand() * 6.28, pick(BUSH), 0.7 + rand() * 0.5)
      } else if (rand() < 0.05) {
        sc.add('rock', px, h - 0.15, pz, 0.35 + rand() * 0.8, rand() * 6.28, pick(ROCKC), 0.35 + rand() * 0.8)
      }
      // цветы и трава (у самой тропы — гуще)
      if (d < 40 && h > -0.4) {
        const fd = 0.55 * (1 - smooth(10, 40, d)) + 0.25
        if (dense > 0.38 && rand() < fd * 0.7) {
          const n = 1 + Math.floor(rand() * 2)
          for (let i = 0; i < n; i++) sc.add('flower', px + (rand() - 0.5) * 2, h, pz + (rand() - 0.5) * 2, 0.8 + rand() * 0.6, rand() * 6.28, pick(PETAL))
        }
      }
      if (d < 34 && h > -0.4 && h < 20 && rand() < 0.85) {
        for (let i = 0; i < 2; i++) sc.add('tuft', px + (rand() - 0.5) * 2.4, h - 0.02, pz + (rand() - 0.5) * 2.4, 0.8 + rand() * 0.8, rand() * 6.28, pick(GRASS))
      }
    }
  }
  // опушка с боков: цветы и трава на плато за палисадником
  for (let gs = GLADE_S0 - 2; gs < 420; gs += 2.4) {
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const px = sd * (13.2 + rand() * 13)
        const pz = -(gs + (rand() - 0.5) * 2.4)
        trailProject(px, pz, pr)
        const h = terrainFrom(px, pz, pr.s, pr.d)
        if (blocked(px, pz, 0.4)) continue
        if (rand() < 0.5) sc.add('flower', px, h, pz, 0.8 + rand() * 0.6, rand() * 6.28, pick(PETAL))
        else sc.add('tuft', px, h - 0.02, pz, 0.9 + rand() * 0.8, rand() * 6.28, pick(GRASS))
      }
    }
  }
  sc.build(startFocus)
  return sc.count
}
