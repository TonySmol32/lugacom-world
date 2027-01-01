import * as THREE from 'three'
import { box, clamp, lerp, mat, mesh, rng, smooth } from './materials'
import { taperGeo } from './pixel'
import { terrainTiles } from './tiles'
import { PacketField, glowTexture, thinPackets } from './packets'
import { buildComputer, buildRouter, dataTexture, hash, MushroomSprings, spawnMushroom, woodSignTexture, canvasTexture, type Collider, type World } from './level'
import { buildGiantVirus, type ArenaBounds } from './virus'
import { OccluderFader } from './camFade'
import { buildGladeDecor } from './trailDecor'
import { buildButterflies, buildPollen, buildRockBody, buildWallForest, type ScenCtx } from './trailScenery'

// =====================================================================
//  Сюжетный уровень «Тропа Филина»
//  s — расстояние вперёд (= -z), lat — смещение вбок (= x)
//  Лес-коридор → обрыв с платформами → гриб → уступ с чекпоинтом (землетрясение)
//  → подъём по платформам → гриб → вершина-опушка → двухэтажный дом Филина
// =====================================================================

export const TRAIL_WATER_Y = -5.5
export const TRAIL_DEATH_Y = -7.5
/** где кончается коридор с землёй и начинается пропасть */
const CORR_END = 60.4
/** высота опушки на вершине */
export const GLADE_Y = 25.5
export const GLADE_S0 = 190
export const GLADE_S1 = 274
export const TRAIL_END = 272

const HOUSE_X = -4.6
const HOUSE_S = 262.5
const COMP_X = 3.2
/** компьютер появляется на дальнем краю опушки: после боя — длинный забег к нему */
const COMP_S = 203
/** интерьер дома спрятан далеко от уровня */
const IC = new THREE.Vector3(0, 90, -760)

type Keys = [number, number][]
function keyed(keys: Keys, s: number): number {
  if (s <= keys[0][0]) return keys[0][1]
  for (let i = 0; i < keys.length - 1; i++) {
    const [a, va] = keys[i]
    const [b, vb] = keys[i + 1]
    if (s <= b) return lerp(va, vb, smooth(a, b, s))
  }
  return keys[keys.length - 1][1]
}
/** плавная кривая (Catmull-Rom) по ключевым точкам */
function spline(keys: Keys, s: number): number {
  const last = keys.length - 1
  if (s <= keys[0][0]) return keys[0][1]
  if (s >= keys[last][0]) return keys[last][1]
  let i = 0
  while (s > keys[i + 1][0]) i++
  const [a, va] = keys[i]
  const [b, vb] = keys[i + 1]
  const t = (s - a) / (b - a)
  const p0 = keys[Math.max(0, i - 1)][1]
  const p3 = keys[Math.min(last, i + 2)][1]
  return 0.5 * (2 * va + (-p0 + vb) * t + (2 * p0 - 5 * va + 4 * vb - p3) * t * t + (-p0 + 3 * va - 3 * vb + p3) * t * t * t)
}
/** ось тропы: сначала плавно уходит влево, потом возвращается; на подъёме — дуга вправо; на вершине — прямая к дому */
const CX: Keys = [[-8, 0], [14, 0], [28, -2.4], [42, -5.0], [54, -4.2], [64, -0.8], [72, 0], [100, 0], [114, 0], [123.5, -0.2], [130, 0.8], [136.5, 2.4], [143, 3.2], [149.5, 3.6], [156, 3.4], [162.5, 2.0], [169, 1.2], [175.5, 0.0], [186, 0], [400, 0]]
export const trailCx = (s: number) => spline(CX, s)
/** на сколько градусов тропа «смотрит» в сторону: камера поворачивается вслед */
const trailHeading = (s: number) => -Math.atan((trailCx(s + 2) - trailCx(s - 2)) / 4)
/** высота скал по сторонам */
const WT: Keys = [[-14, 20], [-2, 8], [58, 9], [66, 22], [110, 25], [150, 28], [186, 31], [196, 27], [280, 27.5], [300, 50]]

export function trailTerrain(x: number, z: number): number {
  const s = -z
  const al = Math.abs(x - trailCx(s))
  const corr = 1 - smooth(CORR_END - 0.4, CORR_END + 0.4, s)
  const gentle = (Math.sin(s * 0.11 + x * 0.2) * 0.2 + Math.sin(x * 0.45 - s * 0.07) * 0.12) * smooth(-3, 8, s)
  const floor = lerp(-11, gentle, corr)
  const tw = lerp(14, 8.5, corr)
  const wall = smooth(tw - 1, tw + 8, al)
  let h = floor + wall * (keyed(WT, s) - floor)
  h += smooth(tw + 8, tw + 30, al) * 22
  h += smooth(278, 300, s) * 40
  return h
}

export interface TrailApi {
  /** точки появления: 0 старт, 1 край обрыва, 2 уступ, 3 верх подъёма, 4 выход из дома */
  spawns: { x: number; y: number; z: number; facing: number }[]
  /** индекс чекпоинта, которого герой достиг */
  cpCheck: (p: THREE.Vector3) => number
  /** пора запускать сцену землетрясения */
  quakeAt: (p: THREE.Vector3) => boolean
  house: {
    x: number
    z: number
    y: number
    /** герой дошёл до двери */
    near: (p: THREE.Vector3) => boolean
    /** куда он сам подходит */
    doorStand: { x: number; z: number }
    exit: { x: number; z: number }
    /** где герой оказывается, когда начинается бой (и где собирается после смерти) */
    start: { x: number; z: number }
    setDoor: (v: number) => void
    box: { x: number; z: number; hw: number; hd: number }
  }
  interior: {
    show: (on: boolean) => void
    enter: THREE.Vector3
    stand: THREE.Vector3
    cake: THREE.Vector3
    setCake: (visible: boolean) => void
    cakeGroup: THREE.Group
    at: (x: number, y: number, z: number) => THREE.Vector3
  }
  giant: { show: (on: boolean) => void; base: THREE.Vector3; group: THREE.Group }
  endComputer: { show: (on: boolean, t: number) => void; pad: THREE.Vector3 }
  arena: ArenaBounds
  virusHomes: THREE.Vector3[]
  setThreat: (k: number) => void
  /** после дома камера разворачивается: герой бежит обратно по опушке */
  setCamFlip: (on: boolean) => void
}

// ---------------------------------------------------------------- рельеф
function buildTerrainMesh(): THREE.Object3D {
  const SX = 130
  const SZ = 380
  const NX = 104
  const NZ = 304
  const geo = new THREE.PlaneGeometry(SX, SZ, NX, NZ)
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, 0, -160)
  const pos = geo.attributes.position
  const uv = geo.attributes.uv
  const colors = new Float32Array(pos.count * 3)
  const grassA = new THREE.Color(0x35a84d)
  const grassB = new THREE.Color(0x8ae65c)
  const dirt = new THREE.Color(0xd8b06a)
  const rockA = new THREE.Color(0x8d7a66)
  const rockB = new THREE.Color(0x7a6a9a)
  const deep = new THREE.Color(0x24306e)
  const meadow = new THREE.Color(0x6fdc62)
  const rockDark = new THREE.Color(0x5a5478)
  const mossC = new THREE.Color(0x4aa848)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = trailTerrain(x, z)
    pos.setY(i, h)
    uv.setXY(i, uv.getX(i) * NX * 0.5, uv.getY(i) * NZ * 0.5)
    const s = -z
    const n = hash(Math.round(x * 0.8), Math.round(z * 0.8))
    const slope = Math.abs(trailTerrain(x + 1.2, z) - h) + Math.abs(trailTerrain(x, z + 1.2) - h)
    if (h < -6) c.copy(deep).lerp(rockB, smooth(-11, -6, h) * 0.6)
    else if (slope > 3.6 || h < -0.5) {
      c.copy(rockA).lerp(rockB, n * 0.6 + smooth(0, 25, h) * 0.3)
      // слои породы и мох: стены ущелья больше не голые серые полосы
      c.lerp(rockDark, (Math.sin(h * 1.6 + n * 2.4) * 0.5 + 0.5) * 0.28)
      const mn = hash(Math.round(x * 0.28), Math.round(z * 0.28)) * 0.6 + hash(Math.round(x * 0.9 + 7), Math.round(z * 0.9)) * 0.4
      c.lerp(mossC, smooth(0.32, 0.62, mn) * 0.82 * smooth(0.5, 5, h))
    } else {
      c.copy(grassA).lerp(grassB, 0.25 + n * 0.5)
      if (h > 18) c.lerp(meadow, 0.5)
      if (s > -6 && s < CORR_END && Math.abs(x - trailCx(s) - 0.8 * Math.sin(s * 0.13)) < 1.7) c.lerp(dirt, 0.85)
    }
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return terrainTiles(geo, NX, NZ, 2, 8, mat(0xffffff, { vertexColors: true, flat: true }))
}

// ---------------------------------------------------------------- дом Филина (два этажа)
function buildOwlHouse(): THREE.Group {
  const g = new THREE.Group()
  const WALL = 0xf3dcae
  const WALL2 = 0xe8c98a
  const WOOD = 0x7a4a2c
  const ROOF = 0x5b3f9a
  box(8.8, 0.5, 7.8, 0x9a9fb8, 0, 0.25, 0, g)
  // первый этаж
  box(8.0, 3.4, 7.0, WALL, 0, 2.2, 0, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.36, 3.5, 0.36, WOOD, sx * 4.0, 2.2, sz * 3.5, g)
  box(8.3, 0.3, 0.3, WOOD, 0, 3.95, 3.5, g)
  box(8.3, 0.3, 0.3, WOOD, 0, 3.95, -3.5, g)
  // второй этаж
  box(6.8, 3.0, 5.8, WALL2, 0, 5.4, -0.2, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, 3.1, 0.3, WOOD, sx * 3.4, 5.4, -0.2 + sz * 2.9, g)
  box(7.1, 0.28, 0.3, WOOD, 0, 6.95, 2.7, g)
  // балкон над входом
  box(5.2, 0.2, 1.3, WOOD, 0, 4.05, 4.2, g)
  for (const sx of [-1, 1]) box(0.16, 1.9, 0.16, WOOD, sx * 2.5, 3.0, 4.7, g)
  for (let i = -2; i <= 2; i++) box(0.08, 0.5, 0.08, WOOD, i * 1.0, 4.4, 4.78, g)
  box(5.2, 0.1, 0.1, WOOD, 0, 4.68, 4.78, g)
  // крыша
  const tri = new THREE.Shape()
  tri.moveTo(-3.6, 0)
  tri.lineTo(3.6, 0)
  tri.lineTo(0, 2.5)
  tri.closePath()
  for (const z of [2.55, -3.05]) {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }), mat(WALL2, { flat: true }))
    m.position.set(0, 6.9, z)
    m.castShadow = true
    g.add(m)
  }
  const ang = Math.atan2(2.5, 3.6)
  for (const sx of [-1, 1]) {
    const slope = box(4.5, 0.3, 6.9, ROOF, sx * 1.85, 8.2, -0.25, g)
    slope.rotation.z = -sx * ang
  }
  box(0.5, 0.28, 7.0, 0x3f2a72, 0, 9.42, -0.25, g)
  // «ушки» совы на крыше
  for (const sx of [-1, 1]) {
    const tuft = box(0.5, 1.2, 0.5, ROOF, sx * 3.5, 7.6, 2.6, g)
    tuft.rotation.z = -sx * 0.32
  }
  // лицо совы на втором этаже
  for (const sx of [-1, 1]) {
    const ring = mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.16, 20), 0xf7efe0, sx * 1.55, 5.55, 2.8, g, { flat: true })
    ring.rotation.x = Math.PI / 2
    const eye = mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.16, 20), 0xffd84a, sx * 1.55, 5.55, 2.9, g, { emissive: 0xffc400, ei: 0.7, plain: true })
    eye.rotation.x = Math.PI / 2
    const pup = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.14, 14), 0x2a1608, sx * 1.55 + sx * -0.1, 5.5, 3.0, g, { plain: true })
    pup.rotation.x = Math.PI / 2
    const sh = mesh(new THREE.SphereGeometry(0.12, 6, 4), 0xffffff, sx * 1.55 + 0.18, 5.75, 3.1, g, { plain: true })
    sh.scale.z = 0.4
    const brow = box(1.5, 0.22, 0.2, 0x5b3f9a, sx * 1.55, 6.6, 2.85, g)
    brow.rotation.z = sx * 0.3
  }
  const beak = mesh(new THREE.ConeGeometry(0.42, 0.95, 4), 0xff9a2e, 0, 5.05, 3.05, g, { flat: true })
  beak.rotation.x = Math.PI / 2 + 0.35
  beak.rotation.z = Math.PI / 4
  // дверь
  box(1.9, 2.8, 0.22, 0x5b3520, 0, 1.9, 3.55, g)
  const hall = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 2.5),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(64, 128, (c) => {
        const gr = c.createLinearGradient(0, 0, 0, 128)
        gr.addColorStop(0, '#1d0f08')
        gr.addColorStop(0.6, '#4a2a18')
        gr.addColorStop(1, '#ffc56a')
        c.fillStyle = gr
        c.fillRect(0, 0, 64, 128)
      }),
    }),
  )
  hall.position.set(0, 1.85, 3.67)
  g.add(hall)
  const door = new THREE.Group()
  door.position.set(-0.7, 0, 3.62)
  door.userData.noMerge = true
  g.add(door)
  box(1.4, 2.5, 0.2, 0x9a5c32, 0.7, 1.85, 0, door)
  box(1.4, 0.12, 0.22, WOOD, 0.7, 2.1, 0.02, door)
  box(0.14, 0.14, 0.14, 0xffd84a, 1.2, 1.8, 0.15, door, { emissive: 0xffc400, ei: 0.4 })
  g.userData.door = door
  // ступени и коврик
  box(2.6, 0.2, 1.0, 0xb8bdd6, 0, 0.6, 4.2, g)
  box(1.5, 0.04, 0.8, 0xe05a8a, 0, 0.72, 4.3, g)
  // окна первого этажа
  for (const sx of [-1, 1]) {
    box(1.5, 1.4, 0.18, WOOD, sx * 2.7, 2.6, 3.55, g)
    box(1.2, 1.1, 0.2, 0xffe08a, sx * 2.7, 2.6, 3.62, g, { emissive: 0xffc54a, ei: 0.9, plain: true })
    box(1.24, 0.08, 0.22, WOOD, sx * 2.7, 2.6, 3.64, g)
    box(0.08, 1.14, 0.22, WOOD, sx * 2.7, 2.6, 3.64, g)
    box(1.7, 0.26, 0.5, WOOD, sx * 2.7, 1.85, 3.8, g)
  }
  // вывеска
  box(3.2, 0.8, 0.2, 0x4a2a14, 0, 4.4, 3.6, g)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.7), new THREE.MeshBasicMaterial({ map: woodSignTexture('ДОМ ФИЛИНА', 768, 180, 120, '#ffe9a8') }))
  sign.position.set(0, 4.4, 3.71)
  g.add(sign)
  // дымоход и фонарь
  box(0.9, 2.4, 0.9, 0x8d8aa8, -2.4, 9.0, -1.8, g)
  box(0.14, 2.2, 0.14, 0x3a2a60, 3.2, 1.6, 5.0, g)
  box(0.42, 0.42, 0.42, 0xfff0a0, 3.2, 2.9, 5.0, g, { emissive: 0xffe070, ei: 1.2, plain: true })
  return g
}

// ---------------------------------------------------------------- интерьер (отдельная комнатка вдали от уровня)
function buildInterior() {
  const g = new THREE.Group()
  g.position.copy(IC)
  g.visible = false
  const WOODF = 0xb07a4a
  // пол в досках
  box(13, 0.4, 10, WOODF, 0, -0.2, 0, g)
  for (let i = -5; i <= 5; i++) box(0.05, 0.02, 10, 0x8a5a36, i * 1.1, 0.01, 0, g, { plain: true })
  // стены: задняя, левая (с дверью), правая (с совиным окном)
  box(13, 5.4, 0.3, 0xf3dcae, 0, 2.7, -5.1, g)
  box(13.2, 0.3, 0.45, 0x7a4a2c, 0, 5.5, -5.1, g)
  box(0.3, 5.4, 4.2, 0xf3dcae, -6.5, 2.7, -3.0, g)
  box(0.3, 5.4, 3.2, 0xf3dcae, -6.5, 2.7, 3.4, g)
  box(0.3, 2.3, 2.0, 0xf3dcae, -6.5, 4.25, 0.4, g)
  box(0.34, 3.1, 0.22, 0x7a4a2c, -6.5, 1.55, -0.62, g)
  box(0.34, 3.1, 0.22, 0x7a4a2c, -6.5, 1.55, 1.42, g)
  box(0.3, 5.4, 10, 0xf3dcae, 6.5, 2.7, 0, g)
  // свет за дверью
  const out = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 3.1), new THREE.MeshBasicMaterial({ color: 0xcdeeff }))
  out.position.set(-6.85, 1.55, 0.4)
  out.rotation.y = Math.PI / 2
  g.add(out)
  // круглое «совиное» окно на правой стене
  const win = mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 20), 0xffe08a, 6.3, 3.6, -0.5, g, { emissive: 0xffc54a, ei: 1, plain: true })
  win.rotation.z = Math.PI / 2
  const wring = mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.16, 20), 0x7a4a2c, 6.34, 3.6, -0.5, g)
  wring.rotation.z = Math.PI / 2
  // ковёр
  mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.06, 28), 0xe05a8a, 0, 0.03, 0.2, g, { flat: true })
  mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.07, 28), 0xffe9c4, 0, 0.035, 0.2, g, { flat: true })
  mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.08, 28), 0xe05a8a, 0, 0.04, 0.2, g, { flat: true })
  // книжные полки
  const bookCols = [0xe0453a, 0x3a86ff, 0xffd84a, 0x4ad36a, 0xb48cff, 0xff8a3d]
  const r = rng(9)
  for (const [sx, sy] of [[-3.8, 1.6], [-3.8, 3.3], [3.6, 1.6], [3.6, 3.3]] as const) {
    box(3.0, 0.12, 0.8, 0x7a4a2c, sx, sy, -4.55, g)
    let bx = sx - 1.3
    while (bx < sx + 1.3) {
      const w = 0.14 + r() * 0.12
      const h = 0.5 + r() * 0.35
      box(w, h, 0.5, bookCols[Math.floor(r() * bookCols.length)], bx + w / 2, sy + 0.06 + h / 2, -4.55, g, { plain: true })
      bx += w + 0.02
    }
  }
  box(0.12, 3.4, 0.8, 0x7a4a2c, -5.4, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, -2.2, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, 2.0, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, 5.2, 2.4, -4.55, g)
  // лестница на второй этаж и антресоль
  for (let i = 0; i < 7; i++) box(1.5, 0.22, 0.7, 0x9a6a44, 4.7, 0.45 + i * 0.45, 3.6 - i * 0.7, g)
  box(3.0, 0.24, 3.2, 0x9a6a44, 5.0, 3.6, -2.7, g)
  box(0.1, 0.9, 3.2, 0x7a4a2c, 3.5, 4.1, -2.7, g)
  // стол и подвесные лампы
  box(2.0, 0.14, 1.1, 0x7a4a2c, -3.8, 1.0, 2.6, g)
  for (const sx of [-1, 1]) box(0.14, 1.0, 0.14, 0x5b3520, -3.8 + sx * 0.85, 0.5, 2.6, g)
  box(0.3, 0.3, 0.3, 0xff5fa8, -3.6, 1.24, 2.6, g)
  for (const lx of [-3.6, 3.4]) {
    box(0.05, 1.3, 0.05, 0x3a2a60, lx, 4.7, 0.2, g)
    box(0.46, 0.46, 0.46, 0xfff0a0, lx, 3.9, 0.2, g, { emissive: 0xffe070, ei: 1.3, plain: true })
  }
  // сова-часы
  const clock = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 18), 0xfff6e0, 0, 4.2, -4.9, g, { plain: true })
  clock.rotation.x = Math.PI / 2
  box(0.06, 0.4, 0.04, 0x2a1608, 0, 4.3, -4.8, g, { plain: true })
  box(0.3, 0.06, 0.04, 0x2a1608, 0.12, 4.2, -4.8, g, { plain: true })

  // ---------- торт: висит в воздухе и вращается ----------
  const cake = new THREE.Group()
  cake.userData.noMerge = true
  const tier = (rad: number, h: number, y: number, col: number, drip = 0x6b3a26) => {
    mesh(new THREE.CylinderGeometry(rad, rad, h, 24), col, 0, y, 0, cake, { flat: true, emissive: col, ei: 0.12 })
    mesh(new THREE.CylinderGeometry(rad + 0.03, rad + 0.03, h * 0.28, 24), drip, 0, y + h * 0.36, 0, cake, { flat: true })
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2
      mesh(new THREE.SphereGeometry(0.11, 6, 4), 0xffffff, Math.cos(a) * rad, y + h / 2, Math.sin(a) * rad, cake, { plain: true })
    }
  }
  tier(1.15, 0.6, 0, 0xffc2dc)
  tier(0.82, 0.55, 0.58, 0xfff2c4, 0xff8fc0)
  tier(0.5, 0.5, 1.1, 0xff8fc0, 0xffffff)
  mesh(new THREE.SphereGeometry(0.16, 8, 6), 0xe0212e, 0, 1.5, 0, cake, { emissive: 0xff2030, ei: 0.3 })
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2
    box(0.07, 0.34, 0.07, 0xffffff, Math.cos(a) * 0.3, 1.5, Math.sin(a) * 0.3, cake)
    mesh(new THREE.ConeGeometry(0.06, 0.16, 5), 0xffc400, Math.cos(a) * 0.3, 1.76, Math.sin(a) * 0.3, cake, { emissive: 0xffa000, ei: 1.5, plain: true })
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd6ee, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.set(5.2, 5.2, 1)
  halo.position.y = 0.6
  cake.add(halo)
  // торт живёт в мировых координатах (рядом с комнатой), поэтому не вложен в группу интерьера
  cake.position.copy(IC).add(new THREE.Vector3(0, 2.5, 0))
  cake.visible = false
  return { group: g, cake }
}

// ---------------------------------------------------------------- мир
export function buildTrail(): World {
  const group = new THREE.Group()
  const colliders: Collider[] = []
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = []
  const rand = rng(4242)
  const W = (s: number, lat: number) => ({ x: trailCx(s) + lat, z: -s })
  let camFlip = false
  // дом и деревья на опушке становятся прозрачными, когда оказываются между камерой и героем
  const fader = new OccluderFader()

  group.add(buildTerrainMesh())

  // ---------------- вода на дне ущелья ----------------
  const seaTex = dataTexture(70)
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x38d0ff, map: seaTex, emissive: 0x0a6fa8, emissiveIntensity: 0.8, transparent: true, opacity: 0.92 }),
  )
  sea.position.y = TRAIL_WATER_Y
  sea.receiveShadow = true
  group.add(sea)
  updaters.push((t, _dt, f) => {
    seaTex.offset.set(t * 0.004, t * 0.02)
    sea.position.x = f.x
    sea.position.z = f.z
    seaTex.offset.x += f.x / (1400 / 70)
    seaTex.offset.y -= f.z / (1400 / 70)
  })

  // ---------------- небо ----------------
  const topCol = new THREE.Color(0x4f86ff)
  const threatCol = new THREE.Color(0x5a2a9a)
  const skyUniforms = {
    top: { value: new THREE.Color(0x4f86ff) },
    mid: { value: new THREE.Color(0x9fdcff) },
    bot: { value: new THREE.Color(0xe3d6ff) },
  }
  const midCol = new THREE.Color(0x9fdcff)
  const midThreat = new THREE.Color(0xc79aff)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
        void main(){ float h = clamp(vP.y,-0.3,1.0);
          vec3 c = mix(bot, mid, smoothstep(0.0,0.3,h));
          c = mix(c, top, smoothstep(0.25,0.95,h));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -10
  group.add(sky)
  const sun = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshBasicMaterial({ color: 0xfff6c2, fog: false, depthWrite: false }))
  sun.position.set(-150, 200, -520)
  sun.lookAt(0, 0, 0)
  group.add(sun)

  // облака: над пропастью и внизу, «выше облаков»
  const clouds: THREE.Group[] = []
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xaab6e8, emissiveIntensity: 0.55, flatShading: true })
  for (let i = 0; i < 40; i++) {
    const cg = new THREE.Group()
    const n = 4 + Math.floor(rand() * 3)
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(5 + rand() * 5, 0), cloudMat)
      m.position.set(k * 7 - n * 3.5, rand() * 3, rand() * 4)
      m.scale.y = 0.6
      cg.add(m)
    }
    const low = i % 3 !== 0
    // нижние облака — по бокам ущелья (не на пути камеры), верхние плывут над головой
    const side = rand() < 0.5 ? -1 : 1
    cg.position.set(low ? side * (42 + rand() * 110) : (rand() - 0.5) * 300, low ? -3 + rand() * 24 : 120 + rand() * 30, 60 - rand() * 400)
    cg.scale.setScalar(1.2 + rand())
    cg.userData.low = low
    group.add(cg)
    clouds.push(cg)
  }
  updaters.push((_t, dt) => {
    for (const c of clouds) {
      if (c.userData.low) {
        c.position.z -= dt * 0.9
        if (c.position.z < -350) c.position.z = 70
      } else {
        c.position.x += dt * 1.1
        if (c.position.x > 190) c.position.x = -190
      }
    }
  })
  // далёкие горы и главная вершина за домом
  for (let i = 0; i < 24; i++) {
    const side = i % 2 ? 1 : -1
    const h = 40 + rand() * 50
    const m = mesh(new THREE.ConeGeometry(28 + rand() * 20, h, 5), i % 3 === 0 ? 0xa88cf0 : 0x7fb4f0, side * (110 + rand() * 60), h / 2 - 12, 40 - (i / 24) * 420, group, { flat: true, plain: true })
    m.castShadow = false
    m.receiveShadow = false
  }
  for (let i = 0; i < 5; i++) {
    const h = 110 + rand() * 60
    const m = mesh(new THREE.ConeGeometry(48 + rand() * 20, h, 6), i % 2 ? 0xa88cf0 : 0x8fb0f8, -110 + i * 55, h / 2 - 10, -360 - rand() * 40, group, { flat: true, plain: true })
    m.castShadow = false
    m.receiveShadow = false
  }

  // ---------------- деревья ----------------
  {
    const spots: { x: number; y: number; z: number; sc: number; col: number }[] = []
    const cols = [0x2fb36b, 0x39d27d, 0x1f9e8a, 0x3dbf5a, 0x7a52d6, 0xe05ab0, 0x28b8c8]
    // лес-коридор
    for (let s = -16; s < 60; s += 2.2 + rand() * 1.4) {
      for (const side of [-1, 1]) {
        for (let row = 0; row < 4; row++) {
          const lat = side * (7.4 + row * 2.9 + rand() * 1.6)
          const { x, z } = W(s + rand() * 2, lat)
          const y = trailTerrain(x, z)
          if (y < -0.5) continue
          spots.push({ x, y, z, sc: 1 + rand() * 1.1, col: cols[rand() < 0.62 ? Math.floor(rand() * 4) : 4 + Math.floor(rand() * 3)] })
        }
      }
    }
    // вершина: деревья по краям опушки
    for (let s = GLADE_S0 + 6; s < GLADE_S1 + 6; s += 4 + rand() * 3) {
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const lat = side * (12 + row * 4 + rand() * 2)
          const { x, z } = W(s + rand() * 2, lat)
          const y = trailTerrain(x, z)
          if (y < 12) continue
          spots.push({ x, y, z, sc: 1.2 + rand() * 1.0, col: cols[Math.floor(rand() * 4)] })
        }
      }
    }
    const n = spots.length
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.7, 1, 7), mat(0x7a4a2c), n)
    const blobs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(0xffffff, { flat: true, emissive: 0x335544, ei: 0.35 }), n * 3)
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    spots.forEach((t, i) => {
      const th = 3.2 * t.sc
      o.rotation.set(0, 0, 0)
      o.position.set(t.x, t.y + th / 2 - 0.3, t.z)
      o.scale.set(t.sc, th, t.sc)
      o.updateMatrix()
      trunks.setMatrixAt(i, o.matrix)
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
    trunks.castShadow = blobs.castShadow = true
    group.add(trunks, blobs)

    // цветы
    const FN = 420
    const heads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ emissive: 0x222222 }), FN)
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), mat(0x2e8a3a, { plain: true }), FN)
    const petals = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
    let nf = 0
    let nGlade = 0
    let nWood = 0
    for (let i = 0; i < 2600 && nf < FN; i++) {
      const onGlade = i % 2 === 0
      // на полянке перед домом цветов мало: лужайка должна оставаться просторной и чистой
      if (onGlade ? nGlade >= 46 : nWood >= 300) continue
      const s = onGlade ? GLADE_S0 + 2 + rand() * (GLADE_S1 - GLADE_S0 - 6) : -8 + rand() * 66
      const lat = (rand() - 0.5) * (onGlade ? 17 : 13)
      if (!onGlade && Math.abs(lat) < 1.8) continue
      if (onGlade && Math.abs(lat - HOUSE_X) < 5.2 && s > HOUSE_S - 6) continue
      if (onGlade) nGlade++
      else nWood++
      const { x, z } = W(s, lat)
      const y = onGlade ? GLADE_Y : trailTerrain(x, z)
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
      o.position.set(x, y + 0.2, z)
      o.updateMatrix()
      stems.setMatrixAt(nf, o.matrix)
      o.position.set(x, y + 0.43, z)
      o.rotation.set(rand(), rand(), 0)
      o.scale.setScalar(0.8 + rand() * 0.6)
      o.updateMatrix()
      heads.setMatrixAt(nf, o.matrix)
      heads.setColorAt(nf, tc.setHex(petals[Math.floor(rand() * petals.length)]))
      nf++
    }
    heads.count = nf
    stems.count = nf
    group.add(stems, heads)
  }

  // ---------------- указатели ----------------
  const makeSign = (text: string, s: number, lat: number, rotY: number, tint = '#7dffd6') => {
    const g = new THREE.Group()
    const p = W(s, lat)
    g.position.set(p.x, trailTerrain(p.x, p.z), p.z)
    g.rotation.y = rotY
    for (const sx of [-1, 1]) box(0.2, 2.35, 0.2, 0x7a4a2c, sx * 1.2, 1.17, -0.2, g)
    box(3.2, 1.12, 0.14, 0x4a2a14, 0, 2.1, 0, g)
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.96, 0.983), new THREE.MeshBasicMaterial({ map: woodSignTexture(text, 512, 170, 66, tint) }))
    pl.position.set(0, 2.1, 0.085)
    g.add(pl)
    group.add(g)
    for (const sx of [-1, 1]) {
      const lx = sx * 1.2
      const lz = -0.2
      colliders.push({ type: 'cyl', x: p.x + lx * Math.cos(rotY) + lz * Math.sin(rotY), z: p.z - lx * Math.sin(rotY) + lz * Math.cos(rotY), r: 0.22, top: 1000, solid: true })
    }
  }
  makeSign('К ДОМУ ФИЛИНА ➜', 14, 4.0, -0.15, '#ffe9a8')
  makeSign('ОСТОРОЖНО: ОБРЫВ!', 53, -4.3, 0.15, '#ffb0a0')

  // бревна на тропе
  for (const s of [26, 40]) {
    const p = W(s, 0)
    const gy = trailTerrain(p.x, p.z)
    const log = mesh(new THREE.CylinderGeometry(0.5, 0.5, 6.6, 9), 0x8a5a36, p.x, gy + 0.4, p.z, group, { flat: true })
    log.rotation.z = Math.PI / 2
    for (const sx of [-1, 1]) {
      const cap = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 9), 0xe8c88a, p.x + sx * 3.3, gy + 0.4, p.z, group, { flat: true })
      cap.rotation.z = Math.PI / 2
    }
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 3.3, hd: 0.5, top: gy + 0.9, solid: true })
  }

  // ---------------- скальные платформы ----------------
  // вид — кусок горы (мшистая шапка + слоистая порода, столб уходит в туман), а хождение — по плоской верхушке
  const platSpots: { x: number; y: number; z: number }[] = []
  const block = (o: { s: number; lat: number; w: number; d?: number; top: number; down?: number; thin?: boolean }) => {
    const d = o.d ?? o.w
    const down = o.down ?? 1.6
    const p = W(o.s, o.lat)
    const g = buildRockBody(rand, { w: o.w, d, down })
    g.position.set(p.x, o.top, p.z)
    group.add(g)
    if (down > 4 && o.thin !== false) platSpots.push({ x: p.x, y: o.top + 1.9, z: p.z })
    const c: Collider = { type: 'box', x: p.x, z: p.z, hw: o.w / 2 + 0.05, hd: d / 2 + 0.05, top: o.top, solid: true }
    if (o.thin !== false && down < 4) c.bottom = o.top - 1.4
    colliders.push(c)
    return { g, c }
  }

  // --- часть 1: платформы через обрыв
  block({ s: 65, lat: 0, w: 4.4, top: 0, down: 9 })
  block({ s: 72.5, lat: -1.6, w: 3.8, top: 0, down: 9 })
  // единственная движущаяся платформа
  const MV = { s: 80.5, amp: 3.3, w: 3.8 }
  const mv = block({ s: MV.s, lat: 0, w: MV.w, top: 0 })
  mv.g.userData.noMerge = true
  mv.c.carry = { dx: 0, dz: 0 }
  // направляющие «рельсы» поперёк пропасти
  {
    const p = W(MV.s, 0)
    box(MV.amp * 2 + MV.w + 1.4, 0.16, 0.3, 0x3a4a8a, p.x, -1.2, p.z, group, { emissive: 0x59e0ff, ei: 0.3 })
    for (const sx of [-1, 1]) box(0.5, 1.4, 0.5, 0x3a4a8a, p.x + sx * (MV.amp + MV.w / 2 + 0.7), -0.6, p.z, group)
  }
  block({ s: 89, lat: 1.6, w: 3.8, top: 0, down: 9 })
  // остров с грибом
  const sprs = new MushroomSprings()
  {
    const p = W(97.5, 0)
    const g = new THREE.Group()
    g.position.set(p.x, 0, p.z)
    g.add(buildRockBody(rand, { w: 7.2, down: 14, round: true, end: 0.4 }))
    group.add(g)
    colliders.push({ type: 'cyl', x: p.x, z: p.z, r: 3.6, top: 0, solid: true })
    const m = spawnMushroom(group, colliders, p.x, 0, p.z)
    sprs.add(m.c, m.g)
  }
  // --- уступ с чекпоинтом
  const LEDGE = { s0: 103.5, s1: 118 }
  block({ s: (LEDGE.s0 + LEDGE.s1) / 2, lat: 0, w: 13, d: LEDGE.s1 - LEDGE.s0, top: 5, down: 16, thin: false })
  // --- подъём по платформам
  // x мировые: подъём идёт дугой вправо и обратно (ось тропы trailCx следует за ними)
  const CLIMB_RAW: { s: number; x: number; w: number; top: number }[] = [
    { s: 123.5, x: -1.2, w: 4.0, top: 6.5 },
    { s: 130, x: 1.8, w: 4.0, top: 8.0 },
    { s: 136.5, x: 4.2, w: 3.8, top: 9.5 },
    { s: 143, x: 2.4, w: 3.8, top: 11.0 },
    { s: 149.5, x: 4.8, w: 3.6, top: 12.5 },
    { s: 156, x: 2.6, w: 3.6, top: 14.0 },
    { s: 162.5, x: 0.4, w: 3.6, top: 15.5 },
    { s: 169, x: 1.8, w: 3.8, top: 17.0 },
    { s: 175.5, x: -0.8, w: 3.8, top: 18.5 },
  ]
  const CLIMB = CLIMB_RAW.map((c) => ({ s: c.s, lat: c.x - trailCx(c.s), w: c.w, top: c.top }))
  for (const c of CLIMB) block({ ...c, down: c.top + 9 })
  // площадка с грибом
  const MP = { s: 184, top: 20, w: 7 }
  block({ s: MP.s, lat: 0, w: MP.w, top: MP.top, down: 31, thin: false })
  {
    const p = W(MP.s, 0)
    const m = spawnMushroom(group, colliders, p.x, MP.top, p.z)
    sprs.add(m.c, m.g)
  }
  // --- опушка на вершине
  {
    const len = GLADE_S1 - GLADE_S0
    const sc = (GLADE_S0 + GLADE_S1) / 2
    const p = W(sc, 0)
    const g = new THREE.Group()
    g.position.set(p.x, GLADE_Y, p.z)
    mesh(new THREE.BoxGeometry(24, 0.5, len + 0.6), 0x59d36a, 0, -0.25, 0, g, { flat: true })
    mesh(taperGeo(24, 36.5, len + 0.6, { bottom: 0.6, bottomZ: 0.7 }), 0x8a84a6, 0, -0.5 - 18.25, 0, g, { flat: true })
    mesh(new THREE.BoxGeometry(23.4, 0.05, len), 0x86f08a, 0, 0.01, 0, g, { flat: true })
    group.add(g)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 9.5, hd: len / 2, top: GLADE_Y, solid: true })
    // тропинка из плиток, палисадник, деревья и прочие украшения — в trailDecor.ts
  }

  // ---------------- чекпоинты-роутеры ----------------
  const routers = new Map<number, ReturnType<typeof buildRouter>>()
  const addRouter = (i: number, s: number, lat: number, y: number) => {
    const r = buildRouter()
    const p = W(s, lat)
    r.g.position.set(p.x, y, p.z)
    r.g.rotation.y = -0.3
    group.add(r.g)
    routers.set(i, r)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 1.1, hd: 0.7, rot: -0.3, top: 1000, solid: true })
    updaters.push((t) => r.update(t))
  }
  addRouter(1, 52, 3.9, 0)
  addRouter(2, 108, 3.6, 5)
  addRouter(3, 181.6, -2.6, MP.top)

  // ---------------- компьютеры ----------------
  // старт: слева от тропы, экран повёрнут к тропе
  const startComp = buildComputer({ title: 'ТРОПА ФИЛИНА', sign: null, sub: '', beam: 0.5 })
  startComp.g.position.set(-3.6, 0, 2)
  startComp.g.rotation.y = Math.PI / 2
  group.add(startComp.g)
  const startPad = new THREE.Vector3(-0.9, 0, 2)
  updaters.push((t, dt, f) => startComp.update(t, dt, Math.hypot(f.x - startPad.x, f.z - startPad.z) < 45))
  colliders.push({ type: 'box', x: -3.6, z: 2, hw: 0.85, hd: 1.7, top: 1000, solid: true })
  colliders.push({ type: 'box', x: -3.6, z: 2 + 2.2, hw: 0.56, hd: 0.42, top: 1000, solid: true })

  // конец: появляется после мини-вирусов, рядом с домом
  const endComp = buildComputer({ title: 'ДЕРЕВНЯ', sign: 'В ДЕРЕВНЮ ➜', sub: '▶ ДОМОЙ', beam: 1 })
  const endBase = W(COMP_S, COMP_X)
  endComp.g.position.set(endBase.x, GLADE_Y, endBase.z)
  endComp.g.rotation.y = Math.PI // экраном к бегущему от дома герою
  endComp.g.visible = false
  group.add(endComp.g)
  const endPad = new THREE.Vector3(endBase.x, GLADE_Y, endBase.z - endComp.padOffset)
  let endAppear = -1
  let endOn = false
  const endColliders: Collider[] = [
    { type: 'box', x: endBase.x, z: endBase.z, hw: 1.7, hd: 0.85, top: -1000, solid: false },
    { type: 'box', x: endBase.x - 2.2, z: endBase.z, hw: 0.42, hd: 0.56, top: -1000, solid: false },
  ]
  colliders.push(...endColliders)
  let nowT = 0
  updaters.push((t, dt, f) => {
    if (!endOn) return
    endComp.update(t, dt, Math.hypot(f.x - endPad.x, f.z - endPad.z) < 60)
    if (endAppear >= 0) {
      const u = clamp((t - endAppear) / 0.9, 0, 1)
      const k = u < 1 ? 1 - Math.pow(1 - u, 3) + Math.sin(u * Math.PI) * 0.12 : 1
      endComp.g.scale.setScalar(Math.max(0.01, k))
      if (u >= 1) endAppear = -1
    }
  })

  // ---------------- дом Филина ----------------
  const hp = W(HOUSE_S, HOUSE_X)
  const house = buildOwlHouse()
  house.position.set(hp.x, GLADE_Y, hp.z)
  group.add(house)
  const houseDoor = house.userData.door as THREE.Group
  const houseBox = { x: hp.x, z: hp.z, hw: 4.2, hd: 3.7 }
  colliders.push({ type: 'box', x: hp.x, z: hp.z, hw: 4.2, hd: 3.7, top: 1000, solid: true })
  buildGladeDecor({ group, colliders, updaters, fader, rand, y: GLADE_Y, s0: GLADE_S0, house, hx: hp.x, hz: hp.z })
  // дом — прозрачная преграда: если он между камерой и героем (или камера внутри), плавно «растворяется»
  fader.add(house, { kind: 'box', x: hp.x, z: hp.z + 0.5, hw: 4.5, hd: 4.4, bottom: GLADE_Y, top: GLADE_Y + 12 }, 0.12)
  // тропинка к двери и указатель
  const doorFront = { x: hp.x, z: hp.z + 3.6 }

  // ---------------- интерьер и вирус в небе ----------------
  const interior = buildInterior()
  group.add(interior.group, interior.cake)
  let interiorOn = false
  let cakeAvail = true
  const giant = buildGiantVirus()
  giant.group.rotation.y = Math.PI
  const giantBase = new THREE.Vector3(-115, GLADE_Y + 52, 70)
  giant.group.position.copy(giantBase)
  group.add(giant.group)
  updaters.push((t) => {
    if (giant.group.visible) giant.update(t)
  })

  // ---------------- движущаяся платформа ----------------
  const mvBase = W(MV.s, 0)
  const tick = (t: number) => {
    const nx = mvBase.x + Math.sin(t * 1.15) * MV.amp
    mv.c.carry!.dx = nx - mv.c.x
    mv.c.carry!.dz = 0
    mv.c.x = nx
    mv.g.position.x = nx
  }
  tick(0)
  mv.c.carry!.dx = 0

  updaters.push((_t, dt) => sprs.update(dt))

  // ---------------- пакеты ----------------
  const bits: THREE.Vector3[] = []
  const addBit = (s: number, lat: number, y: number) => {
    const p = W(s, lat)
    bits.push(new THREE.Vector3(p.x, y, p.z))
  }
  for (let s = 8; s < 56; s += 4) for (let i = 0; i < 3; i++) addBit(s + i * 1.4, Math.sin(s * 0.3 + i) * 1.6, 1.1)
  for (const l of [26, 40]) [1.1, 2.0, 2.6, 2.0, 1.1].forEach((h, i) => addBit(l + 3.2 - i * 1.6, 0, h))
  addBit(65, 0, 1.3)
  addBit(68.7, -0.8, 2.6)
  addBit(72.5, -1.6, 1.3)
  addBit(76.5, 0, 2.6)
  addBit(80.5, 0, 1.3)
  addBit(85, 1, 2.6)
  addBit(89, 1.6, 1.3)
  addBit(93.4, 0.8, 2.8)
  for (let i = 0; i < 3; i++) addBit(95.5 + i * 2.2, 0, 7.2 - i * 0.2 + (i === 1 ? 1 : 0))
  for (let s = 106; s < 116; s += 3) addBit(s, s % 2 ? 1.5 : -1.5, 6.1)
  CLIMB.forEach((c, i) => {
    addBit(c.s, c.lat, c.top + 1.2)
    const n = CLIMB[i + 1]
    if (n) addBit((c.s + n.s) / 2, (c.lat + n.lat) / 2, (c.top + n.top) / 2 + 2.3)
  })
  for (let i = 0; i < 3; i++) addBit(185.5 + i * 2.2, 0, 27.5 + (i === 1 ? 1 : 0))
  for (let s = GLADE_S0 + 4; s < HOUSE_S - 8; s += 4.2) addBit(s, Math.sin(s * 0.2) * 0.5, GLADE_Y + 1.1)
  const packets = new PacketField(thinPackets(bits), 0, trailTerrain)
  group.add(packets.group)
  updaters.push((t, dt) => packets.update(t, dt))

  // ---------------- лес по склонам, полки-садики, пыльца и бабочки ----------------
  const scen: ScenCtx = { group, updaters, rand, terrain: trailTerrain, cx: trailCx }
  buildWallForest(scen, 6, 188, (s) => keyed(WT, s))
  buildPollen(scen, 120)
  {
    const fly: { x: number; y: number; z: number }[] = []
    for (const s of [14, 26, 38, 49]) fly.push({ x: trailCx(s) + (s % 2 ? 2.6 : -2.6), y: 1.7, z: -s })
    for (const sp of platSpots) fly.push(sp)
    for (const s of [205, 226, 244]) fly.push({ x: s % 2 ? 4.5 : -5, y: GLADE_Y + 1.7, z: -s })
    buildButterflies(scen, fly)
  }

  // ---------------- обновление ----------------
  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    nowT = t
    for (const u of updaters) u(t, dt, focus)
  }
  const clampPlayer = (p: THREE.Vector3, v: THREE.Vector3) => {
    const s = -p.z
    const b = s < CORR_END - 2 ? 6.6 : 9.2
    const c0 = trailCx(s)
    if (p.x < c0 - b) {
      p.x = c0 - b
      if (v.x < 0) v.x = 0
    } else if (p.x > c0 + b) {
      p.x = c0 + b
      if (v.x > 0) v.x = 0
    }
    if (s < -6) {
      p.z = 6
      if (v.z > 0) v.z = 0
    }
    if (s > TRAIL_END) {
      p.z = -TRAIL_END
      if (v.z < 0) v.z = 0
    }
  }

  const spawns = [
    { x: startPad.x, y: 0, z: startPad.z, facing: Math.PI },
    { x: trailCx(56), y: 0, z: -56, facing: Math.PI },
    { x: 0, y: 5, z: -108, facing: Math.PI },
    { x: 2.6, y: MP.top, z: -181.5, facing: Math.PI },
    { x: doorFront.x, y: GLADE_Y, z: doorFront.z + 8.6, facing: 0 },
  ]
  const homes = [
    new THREE.Vector3(-1.2, GLADE_Y, -233),
    new THREE.Vector3(3.8, GLADE_Y, -227),
    new THREE.Vector3(-5.8, GLADE_Y, -225),
  ]

  const trail: TrailApi = {
    spawns,
    cpCheck: (p) => {
      const s = -p.z
      if (s > 180 && p.y > MP.top - 1) return 3
      if (s > 104 && p.y > 4) return 2
      if (s > 54 && p.y > -1 && p.y < 2) return 1
      return 0
    },
    quakeAt: (p) => -p.z > 111 && -p.z < 118 && p.y > 4 && p.y < 7,
    house: {
      x: hp.x,
      z: hp.z,
      y: GLADE_Y,
      near: (p) => p.y > GLADE_Y - 1 && Math.hypot(p.x - doorFront.x, p.z - (doorFront.z + 0.6)) < 2.8,
      doorStand: { x: doorFront.x, z: doorFront.z + 0.15 },
      exit: { x: doorFront.x, z: doorFront.z + 0.8 },
      start: { x: doorFront.x, z: doorFront.z + 8.6 },
      setDoor: (v) => {
        houseDoor.rotation.y = -v * 1.8
      },
      box: houseBox,
    },
    interior: {
      show: (on) => {
        interiorOn = on
        interior.group.visible = on
        interior.cake.visible = on && cakeAvail
      },
      enter: IC.clone().add(new THREE.Vector3(-5.2, 0, 0.4)),
      stand: IC.clone().add(new THREE.Vector3(-1.3, 0, 1.0)),
      cake: IC.clone().add(new THREE.Vector3(0, 2.5, 0)),
      setCake: (v) => {
        cakeAvail = v
        interior.cake.visible = interiorOn && v
      },
      cakeGroup: interior.cake,
      at: (x, y, z) => IC.clone().add(new THREE.Vector3(x, y, z)),
    },
    giant: {
      show: (on) => {
        giant.group.visible = on
      },
      base: giantBase,
      group: giant.group,
    },
    endComputer: {
      show: (on, t) => {
        endOn = on
        endComp.g.visible = on
        for (const c of endColliders) {
          c.solid = on
          c.top = on ? 1000 : -1000
        }
        if (on) {
          endAppear = t
          endComp.g.scale.setScalar(0.01)
        }
      },
      pad: endPad,
    },
    arena: { l0: -8.6, l1: 8.6, s0: 210, s1: 271, avoid: houseBox },
    virusHomes: homes,
    setCamFlip: (on) => {
      camFlip = on
    },
    setThreat: (k) => {
      skyUniforms.top.value.copy(topCol).lerp(threatCol, k)
      skyUniforms.mid.value.copy(midCol).lerp(midThreat, k)
    },
  }

  return {
    id: 'trail',
    name: 'Тропа Филина',
    group,
    sky,
    colliders,
    update,
    terrain: trailTerrain,
    clampPlayer,
    waterY: TRAIL_WATER_Y,
    deathY: TRAIL_DEATH_Y,
    freeCam: false,
    fog: { color: 0xdbe2ff, near: 70, far: 330 },
    // камера не «подъезжает» к герою из-за дома — дом сам становится прозрачным (см. fader)
    camBlockers: [],
    fader,
    spawnPoint: (i) => {
      const s = spawns[Math.min(i, spawns.length - 1)]
      return { x: s.x, z: s.z, facing: s.facing, y: s.y }
    },
    computerPos: endPad,
    setComputerOn: (on) => {
      endComp.setOn(on)
      startComp.setOn(false)
    },
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: (i) => routers.get(i)?.setActive(true, nowT),
    resetCheckpoints: () => routers.forEach((r) => r.setActive(false, nowT)),
    smashCrates: () => [],
    onEnter: () => {
      packets.reset()
      routers.forEach((r) => r.setActive(false, nowT))
      fader.reset()
    },
    camYawAt: (s) => (camFlip ? Math.PI : trailHeading(s)),
    tick,
    onBounce: (c, power, px, pz) => sprs.kick(c, power, px, pz),
    trail,
  }
}

/** для мягких переходов камеры */
export const lerpN = lerp
