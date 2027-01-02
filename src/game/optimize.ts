import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { noiseTexture } from './materials'
import type { World } from './level'

// =====================================================================
//  Оптимизатор мира (запускается один раз после сборки уровня).
//
//  Уровень собирается из тысяч мелких мешей (3000+ на ярмарке) — это тысячи
//  draw call'ов за кадр, и на телефоне это главный тормоз. Здесь мы:
//   1. «пробой» выясняем, какие объекты двигаются / скрываются / перекрашиваются;
//   2. всю остальную статику склеиваем в крупные меши по чанкам 16×16 м
//      (цвет материала запекается в vertex colors → материалов почти не остаётся);
//   3. внутри «прозрачных преград» (деревья, киоски) склеиваем меши по корню;
//   4. решаем мелкие проблемы артефактов: плоские «наклейки» (таблички) получают
//      polygonOffset, а мельчайшие предметы перестают отбрасывать тень.
// =====================================================================

const CHUNK = 16
const BIG_R = 26 // крупные меши (далёкие холмы) склеиваем редкой сеткой
const HUGE_R = 90 // рельеф, вода, небо не склеиваем совсем
const TINY_SHADOW_R = 0.32 // такие предметы не отбрасывают тень — её всё равно не видно

type Snap = Map<THREE.Object3D, number[]>

function snapObjects(root: THREE.Object3D): Snap {
  const m: Snap = new Map()
  root.traverse((o) => {
    m.set(o, [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale.x, o.scale.y, o.scale.z, o.visible ? 1 : 0])
  })
  return m
}

function matSig(m: THREE.Material): string {
  const a = m as THREE.MeshLambertMaterial
  return [a.color?.getHex(), a.emissive?.getHex(), a.emissiveIntensity, m.opacity, a.map?.uuid, m.visible, m.transparent, m.side].join('|')
}

function snapMaterials(root: THREE.Object3D): Map<THREE.Material, string> {
  const out = new Map<THREE.Material, string>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) out.set(m, matSig(m))
  })
  return out
}

/** Прогоняем апдейтеры и события мира, чтобы понять, что в нём «живое» */
function probe(world: World): { dyn: Set<THREE.Object3D>; dynMat: Set<THREE.Material> } {
  const dyn = new Set<THREE.Object3D>()
  const dynMat = new Set<THREE.Material>()
  const g = world.group
  const base = snapObjects(g)
  const baseM = snapMaterials(g)
  const check = () => {
    const s = snapObjects(g)
    const sm = snapMaterials(g)
    for (const [o, va] of base) {
      const vb = s.get(o)
      if (!vb) continue
      for (let i = 0; i < va.length; i++) {
        if (Math.abs(va[i] - vb[i]) > 1e-6) {
          dyn.add(o)
          break
        }
      }
    }
    for (const [m, sa] of baseM) {
      const sb = sm.get(m)
      if (sb !== undefined && sb !== sa) dynMat.add(m)
    }
    for (const [o, v] of s) if (!base.has(o)) base.set(o, v)
    for (const [m, v] of sm) if (!baseM.has(m)) baseM.set(m, v)
  }
  const run = (fn: () => void) => {
    try {
      fn()
    } catch {
      /* событие недоступно — не страшно */
    }
    check()
  }
  const f0 = new THREE.Vector3(0, 0, 0)
  const cp = world.computerPos.clone()
  for (const t of [0.7, 1.9, 3.1, 4.3, 5.9]) run(() => world.update(t, 0.4, f0))
  run(() => world.update(6.3, 0.4, cp))
  run(() => {
    world.setComputerOn(true)
    world.update(6.7, 0.4, cp)
    world.update(7.1, 0.4, cp)
  })
  run(() => {
    world.setComputerOn(false)
    world.update(7.5, 0.4, cp)
    world.update(7.9, 0.4, cp)
  })
  run(() => world.setDoorOpen?.(1))
  run(() => world.setDoorOpen?.(0))
  run(() => {
    world.activateCheckpoint(1)
    world.update(8.3, 0.4, f0)
    world.update(8.5, 0.4, f0)
  })
  run(() => {
    world.resetCheckpoints()
    world.update(9.0, 0.4, f0)
  })
  run(() => {
    world.quest?.sync(1, 3)
    world.update(9.4, 0.4, f0)
  })
  run(() => {
    world.quest?.sync(2, 7)
    world.update(9.8, 0.4, f0)
  })
  run(() => {
    world.quest?.sync(0, 0)
    world.quest?.reset()
    world.onEnter()
    world.update(10.2, 0.4, f0)
  })
  return { dyn, dynMat }
}

// ---------------------------------------------------------------- склейка
export interface Uber {
  /** без шумовой текстуры (чистый цвет) */
  plain: boolean
  /** плоское затенение: нормали «запекаются» по граням */
  flat: boolean
  side: number
}
const uberCache = new Map<string, THREE.MeshLambertMaterial>()

/**
 * Общий материал для всей статики: цвет, свечение и «чистота» (без шума) берутся из атрибутов вершин.
 * Поэтому дерево, киоск или часть тела персонажа — это один draw call, а не десяток.
 */
export function makeUber(side: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTexture(), side: side as THREE.Side })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aEmis;\nattribute float aPlain;\nvarying vec3 vEmis;\nvarying float vPlain;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmis = aEmis;\nvPlain = aPlain;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEmis;\nvarying float vPlain;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vEmis;')
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n\tvec4 sampledDiffuseColor = texture2D( map, vMapUv );\n\tdiffuseColor *= mix( sampledDiffuseColor, vec4( 1.0 ), vPlain );\n#endif')
  }
  m.customProgramCacheKey = () => 'uber-v2'
  return m
}
function uberMaterial(u: Uber): THREE.MeshLambertMaterial {
  const key = String(u.side)
  let m = uberCache.get(key)
  if (!m) {
    m = makeUber(u.side)
    uberCache.set(key, m)
  }
  return m
}
const uberKey = (u: Uber) => `u${u.side}`

/** Можно ли «запечь» цвет материала в вершины и рисовать общим материалом */
function bakeKind(m: THREE.Material, ignoreTransparent: boolean, dynMat: Set<THREE.Material>): Uber | null {
  const a = m as THREE.MeshLambertMaterial
  if (!a.isMeshLambertMaterial || dynMat.has(m)) return null
  if (!ignoreTransparent && (a.transparent || a.opacity !== 1)) return null
  if (a.alphaTest !== 0 || a.alphaMap || a.lightMap || a.aoMap || a.envMap || a.bumpMap || a.normalMap || a.emissiveMap) return null
  if (a.map && a.map !== noiseTexture()) return null
  if (!a.depthTest || !a.fog || a.wireframe || a.blending !== THREE.NormalBlending || a.polygonOffset) return null
  if (!ignoreTransparent && !a.depthWrite) return null
  if (a.side === THREE.BackSide) return null
  return { plain: !a.map, flat: a.flatShading, side: a.side }
}

interface Item {
  mesh: THREE.Mesh
  kindKey: string
  material: THREE.Material
  bake: Uber | null
  cast: boolean
  recv: boolean
  cell: string
}

function prepGeometry(mesh: THREE.Mesh, rel: THREE.Matrix4, mat: THREE.Material, bake: Uber | null): THREE.BufferGeometry | null {
  const src = mesh.geometry
  const pa = src.getAttribute('position')
  if (!pa || (pa as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return null
  if (src.morphAttributes && Object.keys(src.morphAttributes).length) return null
  const lm = mat as THREE.MeshLambertMaterial
  const n0 = pa.count
  let g = new THREE.BufferGeometry()
  const parr = new Float32Array(n0 * 3)
  for (let i = 0; i < n0; i++) {
    parr[i * 3] = pa.getX(i)
    parr[i * 3 + 1] = pa.getY(i)
    parr[i * 3 + 2] = pa.getZ(i)
  }
  g.setAttribute('position', new THREE.BufferAttribute(parr, 3))
  const na = src.getAttribute('normal')
  if (na && !(na as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
    const narr = new Float32Array(n0 * 3)
    for (let i = 0; i < n0; i++) {
      narr[i * 3] = na.getX(i)
      narr[i * 3 + 1] = na.getY(i)
      narr[i * 3 + 2] = na.getZ(i)
    }
    g.setAttribute('normal', new THREE.BufferAttribute(narr, 3))
  }
  const ua = src.getAttribute('uv')
  const uarr = new Float32Array(n0 * 2)
  if (ua && !(ua as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
    for (let i = 0; i < n0; i++) {
      uarr[i * 2] = ua.getX(i)
      uarr[i * 2 + 1] = ua.getY(i)
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uarr, 2))
  // собственные цвета вершин (рельеф, кроны) — множим на цвет материала
  const ca = src.getAttribute('color')
  const useOwn = !!ca && lm.vertexColors
  if (bake || useOwn) {
    const carr = new Float32Array(n0 * 3).fill(1)
    if (useOwn && ca) {
      for (let i = 0; i < n0; i++) {
        carr[i * 3] = ca.getX(i)
        carr[i * 3 + 1] = ca.getY(i)
        carr[i * 3 + 2] = ca.getZ(i)
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(carr, 3))
  }
  const idx = new Uint32Array(src.index ? src.index.count : n0)
  if (src.index) for (let i = 0; i < idx.length; i++) idx[i] = src.index.getX(i)
  else for (let i = 0; i < n0; i++) idx[i] = i
  g.setIndex(new THREE.BufferAttribute(idx, 1))

  if (bake && bake.flat) {
    // плоское затенение: у каждой грани своя нормаль (как делал flatShading в шейдере)
    g = g.toNonIndexed()
    g.computeVertexNormals()
    const n1 = g.getAttribute('position').count
    const seq = new Uint32Array(n1)
    for (let i = 0; i < n1; i++) seq[i] = i
    g.setIndex(new THREE.BufferAttribute(seq, 1))
  } else if (!g.getAttribute('normal')) g.computeVertexNormals()

  const n = g.getAttribute('position').count
  if (bake) {
    const col = g.getAttribute('color') as THREE.BufferAttribute
    const mc = lm.color
    for (let i = 0; i < n; i++) col.setXYZ(i, col.getX(i) * mc.r, col.getY(i) * mc.g, col.getZ(i) * mc.b)
    const em = new Float32Array(n * 3)
    const e = lm.emissive
    const k = lm.emissiveIntensity
    for (let i = 0; i < n; i++) {
      em[i * 3] = e.r * k
      em[i * 3 + 1] = e.g * k
      em[i * 3 + 2] = e.b * k
    }
    g.setAttribute('aEmis', new THREE.BufferAttribute(em, 3))
    g.setAttribute('aPlain', new THREE.BufferAttribute(new Float32Array(n).fill(bake.plain ? 1 : 0), 1))
  }

  g.applyMatrix4(rel)
  if (rel.determinant() < 0) {
    const ix = g.index!
    for (let i = 0; i < ix.count; i += 3) {
      const b = ix.getX(i + 1)
      ix.setX(i + 1, ix.getX(i + 2))
      ix.setX(i + 2, b)
    }
  }
  return g
}

const _sph = new THREE.Sphere()
const _tmp = new THREE.Matrix4()
const _inv = new THREE.Matrix4()

/** Свернуть набор мешей в крупные меши внутри parent */
function mergeItems(items: Item[], parent: THREE.Object3D, matFor: (it: Item) => THREE.Material) {
  const groups = new Map<string, Item[]>()
  for (const it of items) {
    const k = `${it.kindKey}|${it.cast ? 1 : 0}${it.recv ? 1 : 0}|${it.cell}`
    let a = groups.get(k)
    if (!a) groups.set(k, (a = []))
    a.push(it)
  }
  parent.updateWorldMatrix(true, false)
  _inv.copy(parent.matrixWorld).invert()
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const geos: THREE.BufferGeometry[] = []
    const used: Item[] = []
    for (const it of list) {
      _tmp.multiplyMatrices(_inv, it.mesh.matrixWorld)
      const g = prepGeometry(it.mesh, _tmp, it.material, it.bake)
      if (g) {
        geos.push(g)
        used.push(it)
      }
    }
    if (geos.length < 2) {
      geos.forEach((g) => g.dispose())
      continue
    }
    let merged: THREE.BufferGeometry | null = null
    try {
      merged = mergeGeometries(geos, false)
    } catch {
      merged = null
    }
    geos.forEach((g) => g.dispose())
    if (!merged) continue
    merged.computeBoundingSphere()
    merged.computeBoundingBox()
    const mesh = new THREE.Mesh(merged, matFor(list[0]))
    mesh.castShadow = list[0].cast
    mesh.receiveShadow = list[0].recv
    mesh.matrixAutoUpdate = false
    mesh.userData.noMerge = true
    mesh.name = 'merged'
    parent.add(mesh)
    for (const it of used) it.mesh.removeFromParent()
  }
}

function describe(mesh: THREE.Mesh, dynMat: Set<THREE.Material>, ignoreTransparent: boolean, dynamic: Set<THREE.Object3D>): Item | null {
  if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return null
  if (Array.isArray(mesh.material)) return null
  if (!mesh.frustumCulled || mesh.renderOrder !== 0 || mesh.customDepthMaterial || mesh.customDistanceMaterial) return null
  if (mesh.layers.mask !== 1) return null
  const geo = mesh.geometry
  if (!geo || !geo.getAttribute('position')) return null
  // скрытые (сейчас) объекты и всё «живое» оставляем как есть
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent) {
    if (!o.visible || dynamic.has(o) || o.userData.noMerge) return null
  }
  const m = mesh.material
  if (!m.visible) return null
  if (!ignoreTransparent && (m.transparent || m.opacity !== 1)) return null
  const bake = bakeKind(m, ignoreTransparent, dynMat)
  if (!bake && (m.blending !== THREE.NormalBlending || (!m.depthWrite && !ignoreTransparent))) return null
  const kindKey = bake ? uberKey(bake) : `m${m.id}`
  return { mesh, kindKey, material: m, bake, cast: mesh.castShadow, recv: mesh.receiveShadow, cell: '' }
}

// ---------------------------------------------------------------- z-fighting у персонажей
interface CoFace {
  /** ось (0 — x, 1 — y, 2 — z) и знак внешней нормали в пространстве корня */
  a: number
  s: number
  /** координата плоскости грани */
  plane: number
  /** границы грани по двум другим осям */
  lo: [number, number]
  hi: [number, number]
  /** s * plane: «высота» грани вдоль наружной нормали */
  u: number
  /** на сколько грань выдвинута наружу */
  off: number
}
interface CoBox {
  mesh: THREE.Mesh
  rel: THREE.Matrix4
  faces: (CoFace | null)[]
}

const _cv = new THREE.Vector3()

/**
 * Персонажи собраны из десятков кубиков: «живот» лежит в одной плоскости с футболкой, фартук — с животом,
 * глаз — с белком и т. д. Две совпадающие грани одного цвета не видны, а разных — «мерцают» (z-fighting).
 * Здесь, в позе покоя, находим такие пары граней и выдвигаем грань более позднего кубика (он «надет» сверху)
 * на 4 мм наружу. Глазом незаметно, зато порядок слоёв становится однозначным на любом расстоянии.
 */
export function separateCoplanar(root: THREE.Object3D, eps = 0.004, tol = 0.012): number {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const boxes: CoBox[] = []
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || m.geometry.type !== 'BoxGeometry' || m.userData.noSeparate) return
    for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) return
    const pos = m.geometry.getAttribute('position')
    const nor = m.geometry.getAttribute('normal')
    if (!pos || !nor || pos.count !== 24) return
    const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)
    const nm = new THREE.Matrix3().getNormalMatrix(rel)
    const faces: (CoFace | null)[] = []
    for (let f = 0; f < 6; f++) {
      const n = _cv.set(nor.getX(f * 4), nor.getY(f * 4), nor.getZ(f * 4)).applyMatrix3(nm).normalize()
      const ax = Math.abs(n.x) > 0.999 ? 0 : Math.abs(n.y) > 0.999 ? 1 : Math.abs(n.z) > 0.999 ? 2 : -1
      if (ax < 0) {
        faces.push(null)
        continue
      }
      const s = n.getComponent(ax) > 0 ? 1 : -1
      const o1 = (ax + 1) % 3
      const o2 = (ax + 2) % 3
      const lo: [number, number] = [Infinity, Infinity]
      const hi: [number, number] = [-Infinity, -Infinity]
      let pmin = Infinity
      let pmax = -Infinity
      for (let k = 0; k < 4; k++) {
        _cv.set(pos.getX(f * 4 + k), pos.getY(f * 4 + k), pos.getZ(f * 4 + k)).applyMatrix4(rel)
        const pc = _cv.getComponent(ax)
        pmin = Math.min(pmin, pc)
        pmax = Math.max(pmax, pc)
        const c1 = _cv.getComponent(o1)
        const c2 = _cv.getComponent(o2)
        lo[0] = Math.min(lo[0], c1)
        hi[0] = Math.max(hi[0], c1)
        lo[1] = Math.min(lo[1], c2)
        hi[1] = Math.max(hi[1], c2)
      }
      if (pmax - pmin > 1e-5) {
        faces.push(null)
        continue
      }
      faces.push({ a: ax, s, plane: pmin, lo, hi, u: s * pmin, off: 0 })
    }
    boxes.push({ mesh: m, rel, faces })
  })

  // кто лежит в одной плоскости с более ранним кубиком — выдвигается наружу
  for (let j = 1; j < boxes.length; j++) {
    for (const fj of boxes[j].faces) {
      if (!fj) continue
      for (let i = 0; i < j; i++) {
        for (const fi of boxes[i].faces) {
          if (!fi || fi.a !== fj.a || fi.s !== fj.s) continue
          if (Math.min(fj.hi[0], fi.hi[0]) - Math.max(fj.lo[0], fi.lo[0]) < 1e-4) continue
          if (Math.min(fj.hi[1], fi.hi[1]) - Math.max(fj.lo[1], fi.lo[1]) < 1e-4) continue
          const ui = fi.u + fi.off
          const d = fj.u + fj.off - ui
          if (d > -tol && d < eps - 1e-6) fj.off = Math.max(fj.off, ui + eps - fj.u)
        }
      }
    }
  }

  // применяем: двигаем все вершины, лежащие в плоскости выдвинутой грани (соседние грани «тянутся» за ней — щелей нет)
  let moved = 0
  for (const b of boxes) {
    if (!b.faces.some((f) => f && f.off > 1e-6)) continue
    const g = b.mesh.geometry.clone()
    const pos = g.getAttribute('position') as THREE.BufferAttribute
    const relInv = new THREE.Matrix4().copy(b.rel).invert()
    for (let v = 0; v < pos.count; v++) {
      _cv.set(pos.getX(v), pos.getY(v), pos.getZ(v)).applyMatrix4(b.rel)
      let changed = false
      for (const f of b.faces) {
        if (!f || f.off <= 1e-6) continue
        if (Math.abs(_cv.getComponent(f.a) - f.plane) < 1e-5) {
          _cv.setComponent(f.a, _cv.getComponent(f.a) + f.s * f.off)
          changed = true
        }
      }
      if (changed) {
        _cv.applyMatrix4(relInv)
        pos.setXYZ(v, _cv.x, _cv.y, _cv.z)
      }
    }
    pos.needsUpdate = true
    g.computeBoundingBox()
    g.computeBoundingSphere()
    b.mesh.geometry.dispose()
    b.mesh.geometry = g
    moved++
  }
  return moved
}

/**
 * Склейка персонажа (енот, зверюшки). Движущиеся части (body, head, arms…) остаются отдельными
 * узлами, а все «неподвижные относительно своей части» меши внутри каждой части сливаются в 1–3 меша.
 */
export function optimizeRig(root: THREE.Object3D, parts: (THREE.Object3D | null | undefined)[]) {
  separateCoplanar(root)
  const dynamic = new Set<THREE.Object3D>([root])
  for (const p of parts) if (p) dynamic.add(p)
  root.updateMatrixWorld(true)
  const byOwner = new Map<THREE.Object3D, Item[]>()
  const none = new Set<THREE.Material>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material)) return
    if ((mesh as THREE.InstancedMesh).isInstancedMesh || mesh.userData.noMerge || !mesh.visible) return
    let owner: THREE.Object3D | null = mesh.parent
    for (; owner && !dynamic.has(owner); owner = owner.parent) if (!owner.visible) return
    if (!owner) return
    const m = mesh.material
    if (m.transparent || m.opacity !== 1 || !m.visible) return
    const bake = bakeKind(m, false, none)
    const kindKey = bake ? uberKey(bake) : `m${m.id}`
    if (!bake && (m.blending !== THREE.NormalBlending || !m.depthWrite)) return
    let a = byOwner.get(owner)
    if (!a) byOwner.set(owner, (a = []))
    a.push({ mesh, kindKey, material: m, bake, cast: mesh.castShadow, recv: mesh.receiveShadow, cell: '' })
  })
  for (const [owner, items] of byOwner) mergeItems(items, owner, (it) => (it.bake ? uberMaterial(it.bake) : it.material))
}

export interface OptimizeStats {
  meshesBefore: number
  meshesAfter: number
  ms: number
}

/** Главная точка входа */
export function optimizeWorld(world: World): OptimizeStats {
  const t0 = performance.now()
  const group = world.group
  const chunk = world.mergeChunk ?? CHUNK
  group.updateMatrixWorld(true)
  let total = 0
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) total++
  })

  // ---- 1. «живые» объекты
  const { dyn, dynMat } = probe(world)
  group.updateMatrixWorld(true)

  // материалы преград OccluderFader (у каждой преграды — свои копии)
  const fader = world.fader
  const entries = fader ? fader.getEntries() : []
  const owners = new Map<THREE.Material, (typeof entries)[number]>()
  for (const e of entries) for (const m of e.mats) owners.set(m, e)

  // ---- 2. мелочи против артефактов
  const bigMeshes = new Set<THREE.Mesh>()
  const offsetClones = new Map<THREE.Material, THREE.Material>()
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material)) return
    const geo = mesh.geometry
    if (!geo.boundingSphere) geo.computeBoundingSphere()
    _sph.copy(geo.boundingSphere!).applyMatrix4(mesh.matrixWorld)
    const r = _sph.radius
    if (r > HUGE_R) bigMeshes.add(mesh)
    // плоские «наклейки» (таблички, надписи, пятна): сдвигаем к камере в буфере глубины,
    // чтобы они не «сыпались» (z-fighting) на поверхности, к которой приклеены
    if (r <= BIG_R && (geo.type === 'PlaneGeometry' || geo.type === 'CircleGeometry' || geo.type === 'RingGeometry') && !mesh.userData.noOffset) {
      const mt = mesh.material as THREE.Material
      if (!mt.polygonOffset && !mt.transparent) {
        if (owners.has(mt) || dynMat.has(mt)) {
          mt.polygonOffset = true
          mt.polygonOffsetFactor = -2
          mt.polygonOffsetUnits = -4
        } else {
          let c = offsetClones.get(mt)
          if (!c) {
            c = mt.clone()
            c.polygonOffset = true
            c.polygonOffsetFactor = -2
            c.polygonOffsetUnits = -4
            offsetClones.set(mt, c)
          }
          mesh.material = c
        }
      }
    }
    if (mesh.castShadow && r <= BIG_R && r < TINY_SHADOW_R) mesh.castShadow = false
  })

  // ---- 3. преграды OccluderFader: склеиваем внутри каждой
  for (const e of entries) {
    const items: Item[] = []
    e.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      if (owners.get(mesh.material) !== e) return
      const it = describe(mesh, dynMat, true, dyn)
      if (!it) return
      it.cell = 'r'
      items.push(it)
    })
    const newMats: THREE.Material[] = []
    const made = new Map<string, THREE.Material>()
    mergeItems(items, e.root, (it) => {
      if (!it.bake) return it.material
      let m = made.get(it.kindKey)
      if (!m) {
        m = makeUber(it.bake.side)
        m.transparent = true
        m.opacity = e.alpha
        m.depthWrite = e.alpha > 0.995
        made.set(it.kindKey, m)
        newMats.push(m)
      }
      return m
    })
    for (const m of newMats) e.mats.push(m)
  }

  // ---- 4. остальная статика: чанки по материалам
  const items: Item[] = []
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || bigMeshes.has(mesh) || Array.isArray(mesh.material)) return
    if (owners.has(mesh.material)) return
    const it = describe(mesh, dynMat, false, dyn)
    if (!it) return
    const geo = mesh.geometry
    if (!geo.boundingSphere) geo.computeBoundingSphere()
    _sph.copy(geo.boundingSphere!).applyMatrix4(mesh.matrixWorld)
    it.cell = _sph.radius > BIG_R ? `B${Math.floor(_sph.center.x / 128)},${Math.floor(_sph.center.z / 128)}` : `${Math.floor(_sph.center.x / chunk)},${Math.floor(_sph.center.z / chunk)}`
    items.push(it)
  })
  mergeItems(items, group, (it) => (it.bake ? uberMaterial(it.bake) : it.material))

  let after = 0
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) after++
  })
  return { meshesBefore: total, meshesAfter: after, ms: performance.now() - t0 }
}
