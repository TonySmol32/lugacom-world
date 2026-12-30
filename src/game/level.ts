import * as THREE from 'three'
import { box, clamp, lerp, mat, mesh, rng, smooth } from './materials'
import { taperGeo } from './pixel'

// =====================================================================
//  Коридорный уровень «Лес Интернета»
//  s — расстояние вдоль тропы (вперёд = -z), lat — боковое смещение
// =====================================================================

export const WATER_Y = -0.9
export const DEATH_Y = -1.8
export const FINISH_S = 224
export const SPAWN_S = 6
export const LEVEL_END_S = 238

export const pathX = (s: number) => 10 * Math.sin(s / 50)
export const pathDX = (s: number) => 0.2 * Math.cos(s / 50)
/** Рыскание камеры вдоль тропы */
export const pathYaw = (s: number) => -Math.atan(pathDX(s))
export const toWorld = (s: number, lat: number) => ({ x: pathX(s) + lat, z: -s })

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

// границы, где можно ходить (лево / право)
const BL: Keys = [[-10, 10.5], [34, 10.5], [50, 7.5], [112, 7.5], [122, 9], [152, 9], [165, 8], [300, 8]]
const BRt: Keys = [[-10, 14], [34, 14], [50, 7.5], [112, 7.5], [122, 9], [152, 9], [165, 8], [300, 8]]
// ширина для холмов-стен
const TW: Keys = [[-12, 28], [30, 28], [58, 9.5], [112, 9.5], [124, 11], [152, 11], [168, 11], [300, 11]]

export const boundLeft = (s: number) => keyed(BL, s)
export const boundRight = (s: number) => keyed(BRt, s)

export const HOUSE = { s: 13, lat: -12.6, rot: 0.7 }
export const RIVER = { s0: 117, s1: 153 }
export const MUSHROOMS = [
  { s: 124.5, lat: -1.2 },
  { s: 134, lat: 1.4 },
  { s: 143.5, lat: -0.4 },
]
export const PLATFORMS = Array.from({ length: 7 }, (_, i) => ({
  s: 177 + i * 5.6,
  lat: i % 2 ? 1.7 : -1.7,
  top: 1.2 * (i + 1),
  size: 4.0,
}))
export const GOAL = { s: 221.2, top: 9.6, r: 5.4 }
export const FLAG = { s: FINISH_S, lat: 0 }
export const BUNNY = { s: 170, lat: 3.6 }
export const CHECKPOINTS = [
  { s: SPAWN_S, name: '' },
  { s: 112, name: 'Чекпоинт!' },
  { s: 160, name: 'Чекпоинт!' },
]

const LOGS = [62, 80, 98]
const ROCKS: [number, number][] = [[50, 3], [70, -3.5], [89, 2.5], [106, -2]]

export function terrainHeight(x: number, z: number): number {
  const s = -z
  const lat = x - pathX(s)
  const al = Math.abs(lat)
  const tw = keyed(TW, s)
  const calm = smooth(24, 44, s)
  let h = (Math.sin(s * 0.11 + lat * 0.2) * 0.22 + Math.sin(lat * 0.45 - s * 0.07) * 0.14) * (0.35 + 0.65 * calm)
  const wall = smooth(tw - 1.5, tw + 9, al)
  h += wall * (6 + 2.5 * Math.sin(s * 0.09 + lat * 0.13) + 1.5 * Math.sin(s * 0.23)) + smooth(tw + 9, tw + 24, al) * 10
  // река
  const rv = smooth(RIVER.s0, RIVER.s0 + 4, s) * (1 - smooth(RIVER.s1 - 4, RIVER.s1, s))
  if (rv > 0) {
    const inside = 1 - smooth(tw + 0.5, tw + 4, al)
    h = lerp(h, -3.4, rv * inside)
    for (const m of MUSHROOMS) {
      const d = Math.hypot(lat - m.lat, s - m.s)
      h = lerp(h, 0.12, (1 - smooth(2.7, 3.9, d)) * rv)
    }
  }
  h += smooth(-14, -30, s) * 16 + smooth(240, 262, s) * 16
  return h
}

export interface Collider {
  type: 'box' | 'cyl'
  x: number
  z: number
  hw?: number
  hd?: number
  r?: number
  top: number
  bottom?: number
  solid: boolean
  bounce?: number
  /** поворот коробки вокруг оси Y (как у домика) */
  rot?: number
  /** высота поверхности в зависимости от расстояния до центра (купол гриба) */
  profile?: (d: number) => number
}

export interface World {
  group: THREE.Group
  sky: THREE.Mesh
  colliders: Collider[]
  update: (t: number, dt: number, focus: THREE.Vector3) => void
  flagPos: THREE.Vector3
  setFlagJoy: (on: boolean) => void
  bitsTotal: number
  /** возвращает позиции собранных «битов» */
  collectBits: (p: THREE.Vector3) => THREE.Vector3[]
  resetBits: () => void
  activateCheckpoint: (i: number) => void
  resetCheckpoints: () => void
}

// ---------------------------------------------------------------- текстуры
function dataTexture(repeat: number) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 256, 256)
  g.font = '700 26px monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const r = rng(7)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const a = r() * 0.28
      g.fillStyle = r() > 0.5 ? `rgba(0,70,140,${a})` : `rgba(255,255,255,${a + 0.3})`
      g.fillText(r() > 0.5 ? '1' : '0', x * 32 + 16, y * 32 + 16)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.5)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

const FONT = '"Nunito", "Arial Rounded MT Bold", "Trebuchet MS", Arial, sans-serif'

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  draw(g)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  // перерисовать, когда загрузится шрифт
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      g.clearRect(0, 0, w, h)
      draw(g)
      t.needsUpdate = true
    })
  }
  return t
}

function woodSignTexture(text: string, w: number, h: number, size: number, textCol: string, bg = '#7a4a2c') {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    g.fillStyle = 'rgba(0,0,0,0.12)'
    for (let y = 14; y < h; y += 26) g.fillRect(0, y, w, 3)
    g.strokeStyle = '#f2d9a0'
    g.lineWidth = 8
    g.strokeRect(10, 10, w - 20, h - 20)
    // подгоняем размер, чтобы надпись всегда помещалась в рамку
    let fs = size
    g.font = `900 ${fs}px ${FONT}`
    const maxW = w - 78
    const tw = g.measureText(text).width
    if (tw > maxW) fs = Math.floor((fs * maxW) / tw)
    g.font = `900 ${fs}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = fs * 0.16
    g.strokeStyle = '#2a1608'
    g.strokeText(text, w / 2, h / 2 + 4)
    g.fillStyle = textCol
    g.fillText(text, w / 2, h / 2 + 4)
  })
}

function hash(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}

// ---------------------------------------------------------------- рельеф
function buildTerrain(dirtSpots: { x: number; z: number; r: number }[]): THREE.Mesh {
  const SX = 100
  const SZ = 340
  const NX = 80
  const NZ = 272
  const geo = new THREE.PlaneGeometry(SX, SZ, NX, NZ)
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, 0, -135)
  const pos = geo.attributes.position
  const uv = geo.attributes.uv
  const colors = new Float32Array(pos.count * 3)
  const grassA = new THREE.Color(0x35a84d)
  const grassB = new THREE.Color(0x8ae65c)
  const teal = new THREE.Color(0x2fc7a4)
  const dirt = new THREE.Color(0xd8b06a)
  const sand = new THREE.Color(0xeedc9a)
  const meadow = new THREE.Color(0x7fe85c)
  const dark = new THREE.Color(0x1f8a52)
  const rock = new THREE.Color(0x8d7a66)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = terrainHeight(x, z)
    pos.setY(i, h)
    uv.setXY(i, uv.getX(i) * NX * 0.5, uv.getY(i) * NZ * 0.5)
    const s = -z
    const lat = x - pathX(s)
    const n = hash(Math.round(x * 0.8), Math.round(z * 0.8))
    c.copy(grassA).lerp(grassB, 0.25 + n * 0.5)
    c.lerp(teal, (Math.sin(x * 0.12 + 1) * Math.sin(z * 0.1) * 0.5 + 0.5) * 0.25)
    c.lerp(meadow, (1 - smooth(30, 52, s)) * 0.45)
    const tw = keyed(TW, s)
    const wall = smooth(tw - 1.5, tw + 9, Math.abs(lat))
    c.lerp(dark, wall * 0.55)
    if (h > 8) c.lerp(rock, smooth(8, 14, h) * 0.5)
    // тропа
    if (s > -6 && s < 117) {
      const d = Math.abs(lat - 1.4 * Math.sin(s * 0.13))
      const w = 1.7 + (s < 36 ? 0.3 : 0)
      if (d < w) c.lerp(dirt, (1 - smooth(0.9, w, d)) * (0.8 + n * 0.2))
    }
    for (const dsp of dirtSpots) {
      const d = Math.hypot(x - dsp.x, z - dsp.z)
      if (d < dsp.r) c.lerp(dirt, (1 - smooth(dsp.r * 0.5, dsp.r, d)) * 0.9)
    }
    // берега реки
    if (s > RIVER.s0 - 6 && s < RIVER.s1 + 6 && h < 0.6) c.lerp(sand, smooth(0.6, -0.4, h))
    if (h < -1.5) c.lerp(rock, smooth(-1.5, -3.2, h))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const m = new THREE.Mesh(geo, mat(0xffffff, { vertexColors: true, flat: true }))
  m.receiveShadow = true
  return m
}

// ---------------------------------------------------------------- домик
function buildHouse(): THREE.Group {
  const g = new THREE.Group()
  const WALL = 0xf3dcae
  const WOOD = 0x7a4a2c
  const ROOF = 0xb5502f
  box(8.2, 0.5, 7.4, 0x9a9fb8, 0, 0.25, 0, g)
  box(7.2, 3.4, 6.2, WALL, 0, 2.2, 0, g)
  // балки
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(0.34, 3.5, 0.34, WOOD, sx * 3.6, 2.2, sz * 3.1, g)
  box(7.4, 0.3, 0.3, WOOD, 0, 3.95, 3.1, g)
  box(7.4, 0.3, 0.3, WOOD, 0, 3.95, -3.1, g)
  box(0.3, 0.3, 6.4, WOOD, 3.6, 3.95, 0, g)
  box(0.3, 0.3, 6.4, WOOD, -3.6, 3.95, 0, g)
  box(0.22, 3.4, 0.14, WOOD, -1.6, 2.2, 3.12, g)
  box(0.22, 3.4, 0.14, WOOD, 1.6, 2.2, 3.12, g)
  // фронтон (передняя «треугольная» стена)
  const tri = new THREE.Shape()
  tri.moveTo(-3.7, 0)
  tri.lineTo(3.7, 0)
  tri.lineTo(0, 2.2)
  tri.closePath()
  const gable = (z: number) => {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }), mat(WALL, { flat: true }))
    m.position.set(0, 3.9, z)
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
  }
  gable(2.85)
  gable(-3.15)
  // крыша: скаты идут вниз от конька к краям (раньше были наклонены наоборот — «вверх ногами»)
  for (const sx of [-1, 1]) {
    const slope = box(4.65, 0.28, 7.4, ROOF, sx * 1.781, 5.044, 0, g)
    slope.rotation.z = -sx * 0.55
    const edge = box(0.12, 0.34, 7.5, 0x8a3a20, sx * 3.8, 3.93, 0, g)
    edge.rotation.z = -sx * 0.55
  }
  box(0.6, 0.26, 7.6, 0x8a3a20, 0, 6.3, 0, g)
  // дымоход
  box(0.9, 2.2, 0.9, 0x8d8aa8, 2.3, 5.6, -1.6, g)
  box(1.1, 0.2, 1.1, 0x6f6c88, 2.3, 6.75, -1.6, g)
  // дверь
  box(1.7, 2.6, 0.2, 0x5b3520, 0, 1.8, 3.14, g)
  box(1.3, 2.35, 0.2, 0x9a5c32, 0, 1.75, 3.2, g)
  box(1.3, 0.12, 0.22, 0x7a4a2c, 0, 2.0, 3.22, g)
  box(0.14, 0.14, 0.14, 0xffd84a, 0.45, 1.7, 3.35, g, { emissive: 0xffc400, ei: 0.4 })
  box(2.2, 0.15, 1.2, 0xb8bdd6, 0, 0.55, 3.9, g)
  box(1.3, 0.04, 0.8, 0xe05a8a, 0, 0.65, 4.0, g) // коврик
  // окна
  for (const sx of [-1, 1]) {
    box(1.4, 1.4, 0.18, WOOD, sx * 2.35, 2.5, 3.14, g)
    box(1.1, 1.1, 0.2, 0xffe08a, sx * 2.35, 2.5, 3.2, g, { emissive: 0xffc54a, ei: 0.9, plain: true })
    box(1.14, 0.08, 0.22, WOOD, sx * 2.35, 2.5, 3.22, g)
    box(0.08, 1.14, 0.22, WOOD, sx * 2.35, 2.5, 3.22, g)
    box(1.6, 0.3, 0.5, WOOD, sx * 2.35, 1.6, 3.4, g)
    const cols = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d]
    for (let k = 0; k < 5; k++) {
      const fl = mesh(new THREE.OctahedronGeometry(0.17, 0), cols[k], sx * 2.35 - 0.6 + k * 0.3, 1.88, 3.45, g, { emissive: cols[k], ei: 0.2 })
      fl.castShadow = false
    }
  }
  // вывеска «ЛУГАКОМ» — на фронтоне под скатами, целиком помещается в стену
  box(3.3, 0.95, 0.22, 0x4a2a14, 0, 4.42, 3.2, g)
  const signTex = woodSignTexture('ЛУГАКОМ', 768, 220, 150, '#ffe9a8')
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.888), new THREE.MeshBasicMaterial({ map: signTex }))
  sign.position.set(0, 4.42, 3.32)
  g.add(sign)
  for (const sx of [-1, 1]) box(0.2, 0.2, 0.12, 0xffd84a, sx * 2.15, 4.42, 3.28, g, { emissive: 0xffc400, ei: 0.5 })
  // фонарь
  box(0.14, 2.2, 0.14, 0x3a2a60, 2.2, 1.6, 4.6, g)
  box(0.42, 0.42, 0.42, 0xfff0a0, 2.2, 2.9, 4.6, g, { emissive: 0xffe070, ei: 1.2, plain: true })
  return g
}

// ---------------------------------------------------------------- пакет данных
function packetTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 92)
  grd.addColorStop(0, '#ffffff')
  grd.addColorStop(1, '#c4efff')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  g.font = '800 27px monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(0,85,140,0.78)'
  const rows = ['1011', '0100', '1101']
  rows.forEach((r, i) => g.fillText(r.split('').join(' '), 64, 36 + i * 29))
  g.strokeStyle = 'rgba(0,70,125,0.95)'
  g.lineWidth = 9
  g.strokeRect(5, 5, 118, 118)
  g.fillStyle = '#ffffff'
  for (const [x, y] of [[14, 14], [114, 14], [14, 114], [114, 114]]) g.fillRect(x - 5, y - 5, 10, 10)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function packetShellTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = 'rgba(255,255,255,0.1)'
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = 'rgba(255,255,255,0.8)'
  g.lineWidth = 7
  g.strokeRect(4, 4, 120, 120)
  g.fillStyle = '#ffffff'
  for (const [x, y] of [[0, 0], [104, 0], [0, 104], [104, 104]]) g.fillRect(x, y, 24, 24)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ---------------------------------------------------------------- роутер-чекпоинт
function buildRouter() {
  const g = new THREE.Group()
  // постамент с табличкой
  box(2.0, 0.9, 1.3, 0xb8bdd6, 0, 0.45, 0, g)
  box(2.15, 0.12, 1.45, 0x9a9fb8, 0, 0.94, 0, g)
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 0.5),
    new THREE.MeshBasicMaterial({ map: woodSignTexture('ЧЕКПОИНТ', 512, 142, 70, '#9ff3ff', '#1c2250') }),
  )
  plate.position.set(0, 0.5, 0.655)
  g.add(plate)

  // корпус роутера
  const by = 1.0
  box(2.3, 0.34, 1.3, 0xf3f5ff, 0, by + 0.17, 0, g, { plain: true })
  box(2.34, 0.06, 1.34, 0x1d4be8, 0, by + 0.05, 0, g, { plain: true, emissive: 0x1d4be8, ei: 0.35 })
  box(2.0, 0.17, 0.04, 0x1c2250, 0, by + 0.2, 0.66, g, { plain: true })
  // порты сзади
  for (let i = 0; i < 4; i++) box(0.22, 0.1, 0.04, 0x1c2250, -0.6 + i * 0.4, by + 0.18, -0.66, g, { plain: true })

  // огоньки на передней панели
  const leds: THREE.MeshBasicMaterial[] = []
  for (let i = 0; i < 5; i++) {
    const m = new THREE.MeshBasicMaterial({ color: 0x4a2a14 })
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.03), m)
    led.position.set(-0.7 + i * 0.35, by + 0.2, 0.69)
    g.add(led)
    leds.push(m)
  }

  // антенны
  const tips: THREE.MeshBasicMaterial[] = []
  for (const sx of [-1, 1]) {
    const ant = new THREE.Group()
    ant.position.set(sx * 0.95, by + 0.34, -0.38)
    ant.rotation.z = -sx * 0.14
    box(0.14, 1.5, 0.14, 0x20254f, 0, 0.75, 0, ant, { plain: true })
    const tm = new THREE.MeshBasicMaterial({ color: 0x6a7399 })
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), tm)
    tip.position.y = 1.55
    ant.add(tip)
    tips.push(tm)
    g.add(ant)
  }

  // значок Wi-Fi над корпусом
  const wifi = new THREE.Group()
  wifi.position.set(0, by + 0.62, 0.05)
  g.add(wifi)
  const dotM = new THREE.MeshBasicMaterial({ color: 0x7f89b8, transparent: true })
  wifi.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), dotM))
  const arcMs: THREE.MeshBasicMaterial[] = []
  ;[0.42, 0.72, 1.02].forEach((r) => {
    const m = new THREE.MeshBasicMaterial({ color: 0x7f89b8, transparent: true })
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.065, 6, 26, 1.6), m)
    arc.rotation.z = Math.PI / 2 - 0.8
    wifi.add(arc)
    arcMs.push(m)
  })

  let active = false
  let actT = -99
  const cOff = new THREE.Color(0x7f89b8)
  const cOn = new THREE.Color(0x59e0ff)
  const cOn2 = new THREE.Color(0x9affd8)
  const tmp = new THREE.Color()
  const update = (t: number) => {
    leds.forEach((m, i) => {
      if (active) m.color.setHex(Math.sin(t * 9 + i * 1.7) > 0.55 ? 0x9bffc0 : 0x2fe07a)
      else m.color.setHex(Math.floor(t * 2.2 + i * 0.8) % 3 === 0 ? 0xffb02e : 0x4a2a14)
    })
    const since = t - actT
    const pop = since < 0.7 ? 1 - since / 0.7 : 0
    g.scale.setScalar(1 + 0.07 * pop * Math.sin(since * 20))
    dotM.color.copy(active ? cOn2 : cOff)
    dotM.opacity = active ? 1 : 0.6
    arcMs.forEach((m, i) => {
      if (active) {
        const w = Math.max(0, Math.sin(t * 4.2 - i * 0.95))
        m.opacity = 0.3 + 0.7 * w * w
        m.color.copy(tmp.copy(cOn).lerp(cOn2, i / 2))
      } else {
        m.opacity = 0.42 + 0.1 * Math.sin(t * 1.5 + i)
        m.color.copy(cOff)
      }
    })
    tips.forEach((m) => m.color.copy(active ? tmp.copy(cOn).multiplyScalar(0.7 + 0.3 * Math.sin(t * 6)) : cOff))
  }
  const setActive = (on: boolean, t: number) => {
    if (on && !active) actT = t
    active = on
  }
  update(0)
  return { g, update, setActive }
}

// ---------------------------------------------------------------- флаг
function buildFlag() {
  const g = new THREE.Group()
  const white = 0xffffff
  mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.35, 10), 0xe6e8f4, 0, 0.17, 0, g, { flat: true })
  mesh(new THREE.CylinderGeometry(0.09, 0.11, 5.0, 8), white, 0, 2.6, 0, g, { emissive: 0xffffff, ei: 0.25 })
  mesh(new THREE.SphereGeometry(0.2, 10, 8), 0xffffff, 0, 5.2, 0, g, { emissive: 0xffffff, ei: 0.4 })
  const W = 2.2
  const H = 1.35
  const cloth = new THREE.PlaneGeometry(W, H, 14, 6)
  const cols = new Float32Array(cloth.attributes.position.count * 3)
  const a = new THREE.Color(0x1d4be8)
  const b = new THREE.Color(0x19d6a0)
  const cc = new THREE.Color()
  for (let i = 0; i < cloth.attributes.position.count; i++) {
    const u = (cloth.attributes.position.getX(i) + W / 2) / W
    cc.copy(a).lerp(b, smooth(0.25, 0.75, u))
    cols[i * 3] = cc.r
    cols[i * 3 + 1] = cc.g
    cols[i * 3 + 2] = cc.b
  }
  cloth.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  const flag = new THREE.Mesh(
    cloth,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x0a3a50, emissiveIntensity: 0.5 }),
  )
  flag.position.set(W / 2 + 0.1, 4.45, 0)
  flag.castShadow = true
  g.add(flag)
  const base = cloth.attributes.position.array.slice() as Float32Array
  const update = (t: number, joy: boolean) => {
    const p = cloth.attributes.position
    const amp = joy ? 0.34 : 0.17
    const sp = joy ? 7 : 3.6
    for (let i = 0; i < p.count; i++) {
      const x = base[i * 3]
      const y = base[i * 3 + 1]
      const u = (x + W / 2) / W
      p.setZ(i, Math.sin(u * 6 - t * sp + y * 0.8) * amp * u + Math.sin(u * 3.2 - t * sp * 0.7) * amp * 0.5 * u)
      p.setY(i, y - Math.sin(u * 6 - t * sp) * 0.03 * u)
    }
    p.needsUpdate = true
    cloth.computeVertexNormals()
  }
  return { g, update }
}

// ---------------------------------------------------------------- мир
export function buildWorld(): World {
  const group = new THREE.Group()
  const colliders: Collider[] = []
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = []
  const rand = rng(1337)

  const houseW = toWorld(HOUSE.s, HOUSE.lat)
  const doorDir = new THREE.Vector3(Math.sin(HOUSE.rot), 0, Math.cos(HOUSE.rot))
  const doorW = { x: houseW.x + doorDir.x * 6.5, z: houseW.z + doorDir.z * 6.5 }

  // ---------------- рельеф ----------------
  group.add(buildTerrain([{ x: doorW.x, z: doorW.z, r: 3.2 }]))

  // ---------------- вода ----------------
  const seaTex = dataTexture(70)
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({
      color: 0x38d0ff,
      map: seaTex,
      emissive: 0x0a6fa8,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.92,
    }),
  )
  sea.position.y = WATER_Y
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
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x4f86ff) },
        mid: { value: new THREE.Color(0x9fdcff) },
        bot: { value: new THREE.Color(0xe3d6ff) },
      },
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
  sun.position.set(120, 190, -520)
  sun.lookAt(0, 0, 0)
  group.add(sun)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a8, fog: false, transparent: true, opacity: 0.6, depthWrite: false }))
  halo.scale.set(260, 260, 1)
  halo.position.copy(sun.position)
  group.add(halo)

  // облака
  const clouds: THREE.Group[] = []
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xaab6e8, emissiveIntensity: 0.55, flatShading: true })
  for (let i = 0; i < 22; i++) {
    const g = new THREE.Group()
    const n = 4 + Math.floor(rand() * 3)
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(5 + rand() * 5, 0), cloudMat)
      m.position.set(k * 7 - n * 3.5, rand() * 3, rand() * 4)
      m.scale.y = 0.6
      g.add(m)
    }
    g.position.set((rand() - 0.5) * 400, 55 + rand() * 30, 60 - rand() * 380)
    g.scale.setScalar(1.2 + rand())
    group.add(g)
    clouds.push(g)
  }
  updaters.push((_t, dt) => {
    for (const c of clouds) {
      c.position.x += dt * 1.2
      if (c.position.x > 230) c.position.x = -230
    }
  })

  // далёкие горы по сторонам и в конце
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1
    const zz = 60 - (i / 26) * 460
    const d = 95 + rand() * 60
    const h = 40 + rand() * 50
    const m = mesh(new THREE.ConeGeometry(28 + rand() * 20, h, 5), i % 3 === 0 ? 0xa88cf0 : 0x7fb4f0, side * d, h / 2 - 8, zz, group, { flat: true, plain: true })
    m.castShadow = false
    m.receiveShadow = false
  }
  for (let i = 0; i < 6; i++) {
    const h = 50 + rand() * 40
    const m = mesh(new THREE.ConeGeometry(36 + rand() * 20, h, 5), i % 2 ? 0xa88cf0 : 0x7fb4f0, -90 + i * 36, h / 2 - 8, -330 - rand() * 30, group, { flat: true, plain: true })
    m.castShadow = false
    m.receiveShadow = false
  }

  // ---------------- деревья (инстансами) ----------------
  const treeSpots: { x: number; z: number; y: number; sc: number; col: number }[] = []
  const canopyCols = [0x2fb36b, 0x39d27d, 0x1f9e8a, 0x3dbf5a, 0x7a52d6, 0xe05ab0, 0x28b8c8]
  for (let s = -16; s < 262; s += 2.6 + rand() * 1.6) {
    for (const side of [-1, 1]) {
      const bound = side < 0 ? boundLeft(s) : boundRight(s)
      for (let row = 0; row < 4; row++) {
        const lat = side * (bound + 1.8 + row * 3.1 + rand() * 1.8)
        const { x, z } = toWorld(s + rand() * 2, lat)
        if (Math.hypot(x - houseW.x, z - houseW.z) < 9) continue
        const gy = terrainHeight(x, z)
        if (gy < -0.2) continue
        const sc = 0.95 + rand() * 1.05
        const col = canopyCols[rand() < 0.62 ? Math.floor(rand() * 4) : 4 + Math.floor(rand() * 3)]
        treeSpots.push({ x, z, y: gy, sc, col })
      }
    }
  }
  {
    const n = treeSpots.length
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.7, 1, 7), mat(0x7a4a2c), n)
    const blobs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(0xffffff, { flat: true, emissive: 0x335544, ei: 0.35 }), n * 3)
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    treeSpots.forEach((t, i) => {
      const th = 2.8 * t.sc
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
  }

  // ---------------- кусты, цветы ----------------
  {
    const N = 200
    const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(0xffffff, { flat: true }), N)
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    let nb = 0
    const bcols = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a, 0x8d93b8]
    for (let i = 0; i < 400 && nb < N; i++) {
      const s = -8 + rand() * 250
      const side = rand() < 0.5 ? -1 : 1
      const bound = side < 0 ? boundLeft(s) : boundRight(s)
      const { x, z } = toWorld(s, side * (bound + (rand() - 0.4) * 1.6))
      const gy = terrainHeight(x, z)
      if (gy < 0 || Math.hypot(x - houseW.x, z - houseW.z) < 7) continue
      const sc = 0.45 + rand() * 0.65
      o.position.set(x, gy + sc * 0.3, z)
      o.scale.set(sc * 1.3, sc, sc * 1.3)
      o.rotation.set(0, rand() * 3, 0)
      o.updateMatrix()
      bushes.setMatrixAt(nb, o.matrix)
      bushes.setColorAt(nb, tc.setHex(bcols[Math.floor(rand() * bcols.length)]))
      nb++
    }
    bushes.count = nb
    bushes.castShadow = true
    bushes.receiveShadow = true
    group.add(bushes)

    const FN = 560
    const heads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ emissive: 0x222222 }), FN)
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), mat(0x2e8a3a, { plain: true }), FN)
    const petals = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
    let nf = 0
    for (let i = 0; i < 2000 && nf < FN; i++) {
      const s = -10 + rand() * 255
      const lat = (rand() - 0.5) * 2 * (Math.max(boundLeft(s), boundRight(s)) + 2)
      const { x, z } = toWorld(s, lat)
      const gy = terrainHeight(x, z)
      if (gy < 0.0 || Math.hypot(x - houseW.x, z - houseW.z) < 5.5) continue
      // не на самой тропе
      if (s > -6 && s < 117 && Math.abs(lat - 1.4 * Math.sin(s * 0.13)) < 1.5) continue
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
      o.position.set(x, gy + 0.2, z)
      o.updateMatrix()
      stems.setMatrixAt(nf, o.matrix)
      o.position.set(x, gy + 0.43, z)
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

    // светящиеся грибочки
    const GN = 110
    const caps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.34, 0.3, 7), new THREE.MeshBasicMaterial(), GN)
    const gstems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 5), mat(0xf4efe0, { plain: true }), GN)
    let ng = 0
    const glowCols = [0x6af0ff, 0xff7ad9, 0xb48cff, 0x7dffb0]
    for (let cl = 0; cl < 60 && ng < GN - 5; cl++) {
      const s = -8 + rand() * 245
      const side = rand() < 0.5 ? -1 : 1
      const bound = side < 0 ? boundLeft(s) : boundRight(s)
      const base = toWorld(s, side * (bound - 0.4 + rand() * 1.8))
      if (Math.hypot(base.x - houseW.x, base.z - houseW.z) < 7) continue
      const col = glowCols[Math.floor(rand() * glowCols.length)]
      const n = 3 + Math.floor(rand() * 3)
      for (let k = 0; k < n && ng < GN; k++) {
        const x = base.x + (rand() - 0.5) * 2
        const z = base.z + (rand() - 0.5) * 2
        const gy = terrainHeight(x, z)
        if (gy < -0.2) continue
        const sc = 0.7 + rand() * 0.9
        o.rotation.set(0, rand() * 3, 0)
        o.scale.setScalar(sc)
        o.position.set(x, gy + 0.15 * sc, z)
        o.updateMatrix()
        gstems.setMatrixAt(ng, o.matrix)
        o.position.set(x, gy + 0.42 * sc, z)
        o.updateMatrix()
        caps.setMatrixAt(ng, o.matrix)
        caps.setColorAt(ng, tc.setHex(col))
        ng++
      }
    }
    caps.count = ng
    gstems.count = ng
    group.add(caps, gstems)
  }

  // ---------------- домик «ЛУГАКОМ» ----------------
  {
    const house = buildHouse()
    house.position.set(houseW.x, terrainHeight(houseW.x, houseW.z), houseW.z)
    house.rotation.y = HOUSE.rot
    group.add(house)
    // дорожка из плиток к калитке
    for (let k = 0; k < 6; k++) {
      const d = 5.2 + k * 1.2
      const x = houseW.x + doorDir.x * d
      const z = houseW.z + doorDir.z * d
      const st = mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.12, 7), 0xb8bdd6, x + (k % 2 ? 0.25 : -0.25), terrainHeight(x, z) + 0.04, z, group, { flat: true })
      st.castShadow = false
    }
    // коллайдер дома (повёрнутая коробка), чтобы сквозь стены нельзя было пройти
    colliders.push({ type: 'box', x: houseW.x, z: houseW.z, hw: 4.0, hd: 3.6, rot: HOUSE.rot, top: 1000, solid: true })
    // забор вдоль левой границы поляны: упирается в стены домика и не проходит перед фасадом
    const fenceLat = -11.2
    const hc = Math.cos(HOUSE.rot)
    const hsn = Math.sin(HOUSE.rot)
    const inHouse = (x: number, z: number) => {
      const dx = x - houseW.x
      const dz = z - houseW.z
      const lx = dx * hc - dz * hsn
      const lz = dx * hsn + dz * hc
      return Math.abs(lx) < 4.1 + 0.3 && Math.abs(lz) < 3.7 + 0.3
    }
    type P2 = { x: number; z: number }
    const raw: P2[] = []
    for (let s = -4; s <= 36; s += 2) raw.push(toWorld(s, fenceLat))
    const posts: P2[] = []
    const rails: [P2, P2][] = []
    const edgePoint = (out: P2, inn: P2): P2 => {
      let lo = 0
      let hi = 1
      for (let k = 0; k < 14; k++) {
        const m = (lo + hi) / 2
        if (inHouse(out.x + (inn.x - out.x) * m, out.z + (inn.z - out.z) * m)) hi = m
        else lo = m
      }
      return { x: out.x + (inn.x - out.x) * lo, z: out.z + (inn.z - out.z) * lo }
    }
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i]
      if (!inHouse(a.x, a.z)) posts.push(a)
      if (i === raw.length - 1) break
      const b = raw[i + 1]
      const ia = inHouse(a.x, a.z)
      const ib = inHouse(b.x, b.z)
      if (!ia && !ib) rails.push([a, b])
      else if (!ia && ib) {
        const q = edgePoint(a, b)
        posts.push(q)
        rails.push([a, q])
      } else if (ia && !ib) {
        const q = edgePoint(b, a)
        posts.push(q)
        rails.push([q, b])
      }
    }
    const postGeo = new THREE.BoxGeometry(0.2, 1.1, 0.2)
    const pim = new THREE.InstancedMesh(postGeo, mat(0xf4efe0), posts.length)
    const o = new THREE.Object3D()
    posts.forEach((q, i) => {
      o.position.set(q.x, terrainHeight(q.x, q.z) + 0.5, q.z)
      o.updateMatrix()
      pim.setMatrixAt(i, o.matrix)
    })
    pim.castShadow = true
    group.add(pim)
    for (const [a, b] of rails) {
      const len = Math.hypot(b.x - a.x, b.z - a.z)
      for (const yy of [0.35, 0.8]) {
        const ya = terrainHeight(a.x, a.z)
        const r = box(0.1, 0.12, len, 0xf4efe0, (a.x + b.x) / 2, ya + yy, (a.z + b.z) / 2, group)
        r.rotation.y = Math.atan2(b.x - a.x, b.z - a.z)
      }
    }
  }

  // ---------------- указатели ----------------
  const makeSign = (text: string, s: number, lat: number, rotY: number, tint = '#7dffd6') => {
    const g = new THREE.Group()
    const p = toWorld(s, lat)
    g.position.set(p.x, terrainHeight(p.x, p.z), p.z)
    g.rotation.y = rotY
    // два столбика стоят ПОЗАДИ щита — надпись ничем не перекрыта
    for (const sx of [-1, 1]) box(0.2, 2.35, 0.2, 0x7a4a2c, sx * 1.2, 1.17, -0.2, g)
    box(3.2, 1.12, 0.14, 0x4a2a14, 0, 2.1, 0, g)
    const tex = woodSignTexture(text, 512, 170, 66, tint)
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.96, 0.983), new THREE.MeshBasicMaterial({ map: tex }))
    pl.position.set(0, 2.1, 0.085)
    g.add(pl)
    group.add(g)
    // коллайдеры — только у столбиков
    for (const sx of [-1, 1]) {
      const lx = sx * 1.2
      const lz = -0.2
      colliders.push({
        type: 'cyl',
        x: p.x + lx * Math.cos(rotY) + lz * Math.sin(rotY),
        z: p.z - lx * Math.sin(rotY) + lz * Math.cos(rotY),
        r: 0.22,
        top: 1000,
        solid: true,
      })
    }
  }
  makeSign('ВПЕРЁД  ➜', 24, 4.2, -0.15)
  makeSign('ЛЕС ИНТЕРНЕТА', 46, 4.4, 0.1)
  makeSign('ПРЫГАЙ НА ГРИБЫ!', 108, -4.5, 0.2, '#ffd0ef')
  makeSign('ВВЕРХ  ▲', 164, -5.2, -0.25, '#ffe9a8')

  // ---------------- бревна и камни (препятствия) ----------------
  for (const s of LOGS) {
    const p = toWorld(s, 0)
    const gy = terrainHeight(p.x, p.z)
    const log = mesh(new THREE.CylinderGeometry(0.5, 0.5, 6.6, 9), 0x8a5a36, p.x, gy + 0.4, p.z, group, { flat: true })
    log.rotation.z = Math.PI / 2
    for (const sx of [-1, 1]) {
      const cap = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 9), 0xe8c88a, p.x + sx * 3.3, gy + 0.4, p.z, group, { flat: true })
      cap.rotation.z = Math.PI / 2
    }
    mesh(new THREE.SphereGeometry(0.3, 6, 4), 0xff5fa8, p.x - 1.2, gy + 0.9, p.z + 0.1, group, { emissive: 0xff2f7e, ei: 0.25 }).scale.y = 0.6
    mesh(new THREE.SphereGeometry(0.24, 6, 4), 0x7dffb0, p.x + 1.7, gy + 0.88, p.z - 0.1, group, { emissive: 0x2fff90, ei: 0.25 }).scale.y = 0.6
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 3.3, hd: 0.5, top: gy + 0.9, solid: true })
  }
  ROCKS.forEach(([s, lat], i) => {
    const p = toWorld(s, lat)
    const gy = terrainHeight(p.x, p.z)
    const r = 0.9 + (i % 2) * 0.2
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r * 1.1, 0.9, 7), mat(i % 2 ? 0x9a9fb8 : 0xb3a8c8, { flat: true }))
    m.position.set(p.x, gy + 0.2, p.z)
    m.rotation.y = i
    m.castShadow = m.receiveShadow = true
    group.add(m)
    colliders.push({ type: 'cyl', x: p.x, z: p.z, r: r * 0.95, top: gy + 0.65, solid: true })
  })

  // ---------------- грибы-батуты ----------------
  // шляпка — купол: отскок от ВСЕЙ шляпки, а не только от центра
  const CAP_R = 2.6
  const CAP_Y0 = 0.62
  const CAP_H = 0.85
  const capPts: THREE.Vector2[] = [new THREE.Vector2(0.5, CAP_Y0 + 0.05), new THREE.Vector2(CAP_R * 0.88, CAP_Y0 - 0.12)]
  for (let i = 0; i <= 16; i++) {
    const a = (1 - i / 16) * (Math.PI / 2)
    capPts.push(new THREE.Vector2(Math.sin(a) * CAP_R, CAP_Y0 + Math.cos(a) * CAP_H))
  }
  const capGeo = new THREE.LatheGeometry(capPts, 28)
  const domeY = (r: number) => CAP_Y0 + CAP_H * Math.sqrt(Math.max(0, 1 - (r / CAP_R) ** 2))
  for (const mp of MUSHROOMS) {
    const { x, z } = toWorld(mp.s, mp.lat)
    const gy = terrainHeight(x, z)
    const g = new THREE.Group()
    g.position.set(x, gy, z)
    mesh(new THREE.CylinderGeometry(0.55, 0.8, 1.1, 10), 0xfff0dc, 0, 0.55, 0, g)
    mesh(capGeo, 0xff4f9e, 0, 0, 0, g, { emissive: 0xff2f7e, ei: 0.25, side: THREE.DoubleSide })
    // пятнышки на шляпке; жёлтое в центре — «батут»
    const spot = (r: number, a: number, rad: number, col: number, em: number) => {
      const sp = mesh(new THREE.SphereGeometry(rad, 8, 5), col, Math.cos(a) * r, domeY(r) + 0.02, Math.sin(a) * r, g, { emissive: em, ei: 0.35 })
      sp.scale.y = 0.4
    }
    spot(0, 0, 0.6, 0xffe14a, 0xffc400)
    for (let k = 0; k < 5; k++) spot(1.15, (k / 5) * Math.PI * 2 + 0.3, 0.27, 0xffffff, 0xffffff)
    for (let k = 0; k < 8; k++) spot(1.95, (k / 8) * Math.PI * 2, 0.3, 0xffffff, 0xffffff)
    group.add(g)
    colliders.push({ type: 'cyl', x, z, r: CAP_R, top: gy + CAP_Y0 + CAP_H, solid: true, bounce: 21, profile: (d) => gy + domeY(d) })
  }

  // ---------------- платформы вверх ----------------
  PLATFORMS.forEach((pl, i) => {
    const { x, z } = toWorld(pl.s, pl.lat)
    const g = new THREE.Group()
    g.position.set(x, pl.top, z)
    const sz = pl.size
    const under = new THREE.Mesh(taperGeo(sz, 1.6, sz, { bottom: 0.45, bottomZ: 0.45 }), mat(0x9a6a44, { flat: true }))
    under.position.y = -0.85
    under.castShadow = under.receiveShadow = true
    g.add(under)
    box(sz + 0.15, 0.28, sz + 0.15, 0x59d36a, 0, -0.14, 0, g)
    box(sz - 0.6, 0.05, sz - 0.6, 0x86f08a, 0, 0.01, 0, g)
    // подсвеченный «ободок» с номером этапа
    const cols = [0x59e0ff, 0x59ffa0]
    for (const sx of [-1, 1]) box(0.12, 0.12, 0.12, cols[i % 2], sx * (sz / 2 - 0.05), 0.12, sz / 2 - 0.05, g, { emissive: cols[i % 2], ei: 1.2, plain: true })
    group.add(g)
    colliders.push({ type: 'box', x, z, hw: sz / 2 + 0.05, hd: sz / 2 + 0.05, top: pl.top, bottom: pl.top - 1.4, solid: true })
    // лёгкая «левитация»
    updaters.push((t) => {
      g.position.y = pl.top + Math.sin(t * 1.4 + i) * 0.0
    })
  })

  // финальный остров
  {
    const { x, z } = toWorld(GOAL.s, 0)
    const g = new THREE.Group()
    g.position.set(x, GOAL.top, z)
    mesh(new THREE.CylinderGeometry(GOAL.r, GOAL.r * 0.35, 2.6, 12), 0x9a6a44, 0, -1.4, 0, g, { flat: true })
    mesh(new THREE.CylinderGeometry(GOAL.r + 0.15, GOAL.r + 0.15, 0.3, 12), 0x59d36a, 0, -0.15, 0, g, { flat: true })
    mesh(new THREE.CylinderGeometry(GOAL.r - 1.2, GOAL.r - 1.2, 0.05, 12), 0x86f08a, 0, 0.02, 0, g, { flat: true })
    // огоньки по краю
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2
      const col = k % 2 ? 0x59ffa0 : 0x59e0ff
      box(0.16, 0.16, 0.16, col, Math.cos(a) * (GOAL.r - 0.3), 0.1, Math.sin(a) * (GOAL.r - 0.3), g, { emissive: col, ei: 1.3, plain: true })
    }
    group.add(g)
    colliders.push({ type: 'cyl', x, z, r: GOAL.r + 0.1, top: GOAL.top, solid: true })
  }

  // ---------------- флажок ----------------
  const flagW = toWorld(FLAG.s, FLAG.lat)
  const flagPos = new THREE.Vector3(flagW.x, GOAL.top, flagW.z)
  const flag = buildFlag()
  flag.g.position.copy(flagPos)
  group.add(flag.g)
  let flagJoy = false
  updaters.push((t) => flag.update(t, flagJoy))
  colliders.push({ type: 'cyl', x: flagW.x, z: flagW.z, r: 0.45, top: 1000, solid: true })

  // ---------------- чекпоинты: роутеры ----------------
  const routers = new Map<number, ReturnType<typeof buildRouter>>()
  CHECKPOINTS.forEach((cp, i) => {
    if (i === 0) return
    const r = buildRouter()
    const side = i % 2 ? 1 : -1
    const p = toWorld(cp.s, side * 3.9)
    r.g.position.set(p.x, terrainHeight(p.x, p.z), p.z)
    r.g.rotation.y = -side * 0.35
    group.add(r.g)
    routers.set(i, r)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 1.1, hd: 0.7, rot: -side * 0.35, top: 1000, solid: true })
    updaters.push((t) => r.update(t))
  })
  let nowT = 0

  // ---------------- летающие 0 и 1 ----------------
  const digitTex = ['0', '1'].map((d) => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    g.font = '900 56px monospace'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.shadowColor = '#6dffe6'
    g.shadowBlur = 10
    g.fillStyle = '#d6fff6'
    g.fillText(d, 32, 34)
    return new THREE.CanvasTexture(c)
  })
  const digits: { s: THREE.Sprite; sp: number; ph: number }[] = []
  for (let i = 0; i < 120; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: digitTex[i % 2], transparent: true, opacity: 0.6, depthWrite: false }))
    s.scale.setScalar(0.35 + rand() * 0.3)
    const p = toWorld(-6 + rand() * 250, (rand() - 0.5) * 22)
    s.position.set(p.x, rand() * 10, p.z)
    group.add(s)
    digits.push({ s, sp: 0.5 + rand() * 0.9, ph: rand() * 6 })
  }
  updaters.push((t, dt) => {
    for (const d of digits) {
      d.s.position.y += dt * d.sp
      d.s.position.x += Math.sin(t + d.ph) * dt * 0.3
      const gy = Math.max(terrainHeight(d.s.position.x, d.s.position.z), -1)
      const rel = d.s.position.y - gy
      if (rel > 11) d.s.position.y = gy + 0.5
      ;(d.s.material as THREE.SpriteMaterial).opacity = 0.6 * Math.min(1, rel / 1.5) * Math.min(1, (11 - rel) / 3)
    }
  })

  // ---------------- светлячки ----------------
  const FN = 260
  const fpos = new Float32Array(FN * 3)
  const fbase: number[] = []
  for (let i = 0; i < FN; i++) {
    const p = toWorld(-8 + rand() * 250, (rand() - 0.5) * 24)
    fbase.push(p.x, Math.max(terrainHeight(p.x, p.z), -0.5) + 0.8 + rand() * 3, p.z, rand() * 6)
  }
  const fgeo = new THREE.BufferGeometry()
  fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3))
  const flies = new THREE.Points(
    fgeo,
    new THREE.PointsMaterial({ size: 0.55, map: glowTexture(), color: 0xfff1a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  )
  flies.frustumCulled = false
  group.add(flies)
  updaters.push((t) => {
    for (let i = 0; i < FN; i++) {
      const ph = fbase[i * 4 + 3]
      fpos[i * 3] = fbase[i * 4] + Math.sin(t * 0.6 + ph) * 1.4
      fpos[i * 3 + 1] = fbase[i * 4 + 1] + Math.sin(t * 0.9 + ph * 2) * 0.5
      fpos[i * 3 + 2] = fbase[i * 4 + 2] + Math.cos(t * 0.5 + ph) * 1.4
    }
    fgeo.attributes.position.needsUpdate = true
  })

  // ---------------- «биты» (собираемые кристаллы) ----------------
  const bitPts: THREE.Vector3[] = []
  const addBit = (s: number, lat: number, dy: number, groundRel = true) => {
    const { x, z } = toWorld(s, lat)
    const y = groundRel ? terrainHeight(x, z) + dy : dy
    bitPts.push(new THREE.Vector3(x, y, z))
  }
  // поляна
  for (let i = 0; i < 6; i++) addBit(14 + i * 2.4, 3 + Math.sin(i * 0.9) * 2, 1.1)
  for (let i = 0; i < 5; i++) addBit(34 + i * 1.8, -2 + i * 0.4, 1.1)
  // лес — группы по тропе
  for (let s = 44; s < 112; s += 9) {
    if (LOGS.some((l) => Math.abs(l - s) < 6)) continue
    for (let i = 0; i < 4; i++) addBit(s + i * 1.6, 1.4 * Math.sin((s + i * 1.6) * 0.13) + (i % 2 ? 0.8 : -0.8), 1.1)
  }
  for (const l of LOGS) {
    const arc = [1.1, 2.0, 2.6, 2.0, 1.1]
    arc.forEach((h, i) => addBit(l + 3.2 - i * 1.6, 0, h))
  }
  // над грибами и рекой
  MUSHROOMS.forEach((m, i) => {
    addBit(m.s, m.lat, 6.2, false)
    addBit(m.s - 0.8, m.lat, 8.0, false)
    addBit(m.s + 0.8, m.lat, 8.0, false)
    if (i < MUSHROOMS.length - 1) {
      const n = MUSHROOMS[i + 1]
      addBit((m.s + n.s) / 2, (m.lat + n.lat) / 2, 6.8, false)
    }
  })
  for (let i = 0; i < 3; i++) addBit(148.6 + i * 2.6, 0, 6.0 - i * 1.5, false)
  // платформы
  PLATFORMS.forEach((p, i) => {
    addBit(p.s, p.lat, p.top + 1.2, false)
    if (i < PLATFORMS.length - 1) {
      const n = PLATFORMS[i + 1]
      addBit((p.s + n.s) / 2, (p.lat + n.lat) / 2, (p.top + n.top) / 2 + 2.3, false)
    }
  })
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const q = toWorld(GOAL.s, 0)
    bitPts.push(new THREE.Vector3(q.x + Math.cos(a) * 3.2, GOAL.top + 1.1, q.z + Math.sin(a) * 3.2))
  }
  const BN = bitPts.length
  const BIT_COLS = [0x8ff0ff, 0x8fffc4]
  // ядро — светящийся «пакет данных»: кубик с нулями и единицами, вокруг — прозрачная «рамка-оболочка» и ореол
  const core = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), new THREE.MeshBasicMaterial({ map: packetTexture(), toneMapped: false }), BN)
  const shell = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.68, 0.68, 0.68),
    new THREE.MeshBasicMaterial({
      map: packetShellTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
    BN,
  )
  const haloPos = new Float32Array(BN * 3)
  const haloCol = new Float32Array(BN * 3)
  const haloGeo = new THREE.BufferGeometry()
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3))
  haloGeo.setAttribute('color', new THREE.BufferAttribute(haloCol, 3))
  const bitHalo = new THREE.Points(
    haloGeo,
    new THREE.PointsMaterial({ size: 2.1, map: glowTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  )
  const taken = new Array<boolean>(BN).fill(false)
  const takenAt = new Array<number>(BN).fill(0)
  const tcol = new THREE.Color()
  const baseCols = bitPts.map((_, i) => new THREE.Color(BIT_COLS[i % 2]))
  baseCols.forEach((c, i) => {
    core.setColorAt(i, c)
    shell.setColorAt(i, tcol.copy(c).multiplyScalar(1.1))
  })
  core.frustumCulled = shell.frustumCulled = bitHalo.frustumCulled = false
  group.add(core, shell, bitHalo)
  const bo = new THREE.Object3D()
  const refreshBits = (t: number) => {
    for (let i = 0; i < BN; i++) {
      const since = t - takenAt[i]
      // при сборе пакет «вспыхивает» и тает
      const k = taken[i] ? Math.max(0, 1 - since / 0.22) * (1 + since * 3) : 1
      const b = bitPts[i]
      const y = b.y + Math.sin(t * 2.4 + i) * 0.12 + (taken[i] ? since * 2 : 0)
      bo.position.set(b.x, y, b.z)
      bo.rotation.set(0.5, t * 1.7 + i, 0.3)
      bo.scale.setScalar(k * (1 + 0.06 * Math.sin(t * 5 + i)))
      bo.updateMatrix()
      core.setMatrixAt(i, bo.matrix)
      bo.rotation.set(-0.35, -t * 1.1 - i, 0.55)
      bo.scale.setScalar(k * (1 + 0.1 * Math.sin(t * 3 + i * 1.7)))
      bo.updateMatrix()
      shell.setMatrixAt(i, bo.matrix)
      haloPos[i * 3] = b.x
      haloPos[i * 3 + 1] = k > 0.01 ? y : -999
      haloPos[i * 3 + 2] = b.z
      const glow = k * (0.62 + 0.28 * Math.sin(t * 4 + i * 1.3))
      haloCol[i * 3] = baseCols[i].r * glow
      haloCol[i * 3 + 1] = baseCols[i].g * glow
      haloCol[i * 3 + 2] = baseCols[i].b * glow
    }
    core.instanceMatrix.needsUpdate = true
    shell.instanceMatrix.needsUpdate = true
    haloGeo.attributes.position.needsUpdate = true
    haloGeo.attributes.color.needsUpdate = true
  }
  updaters.push((t) => refreshBits(t))
  refreshBits(0)

  const collectBits = (p: THREE.Vector3) => {
    const got: THREE.Vector3[] = []
    for (let i = 0; i < BN; i++) {
      if (taken[i]) continue
      const b = bitPts[i]
      if (Math.hypot(p.x - b.x, p.z - b.z) < 1.25 && Math.abs(p.y + 0.9 - b.y) < 1.5) {
        taken[i] = true
        takenAt[i] = nowT
        got.push(b.clone())
      }
    }
    return got
  }
  const resetBits = () => taken.fill(false)

  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    nowT = t
    for (const u of updaters) u(t, dt, focus)
  }
  return {
    group,
    sky,
    colliders,
    update,
    flagPos,
    setFlagJoy: (on) => {
      flagJoy = on
    },
    bitsTotal: BN,
    collectBits,
    resetBits,
    activateCheckpoint: (i) => routers.get(i)?.setActive(true, nowT),
    resetCheckpoints: () => routers.forEach((r) => r.setActive(false, nowT)),
  }
}

export { clamp }
