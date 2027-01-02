import { smooth } from './materials'
import { fbm } from './trailTerrain'

// =====================================================================================
//  ЗЕЛЁНАЯ СЕТЬ — РАЗМЕТКА КАРТЫ
//
//  Вся «география» в одном месте: где стоят платформы, лестницы, мосты, дома, грибы,
//  где живут вирусы и где стоят маяки-чекпоинты. Чтобы сдвинуть или добавить что-то на
//  карте, достаточно поправить числа здесь — геометрия и коллайдеры строятся из этих данных.
//
//  Система координат как в остальной игре: +z — на юг (там вход), -z — на север.
//
//                      С Е В Е Р
//            ┌──────────────┐            ┌─────────┐
//            │ КОРОНА ЛЕСА  │            │ ВИСЯЧИЙ │   ← второй ярус (15 м и 11 м)
//            └──────────────┘            │  САД    │
//   заражённая пуща      светлячковая    └─────────┘
//   ┌───────────┐ ┌──────────────────────────┐ ┌──────────────┐
//   │ ПЛАТО     │ │   БОЛЬШАЯ ПОЛЯНА         │ │ ТЕРРАСА      │  ← первый ярус (8 м)
//   │ ДРЕВНИХ   ═══                          ═══ ГРИБОВ       │     мосты между ними
//   └───────────┘ └──────────────────────────┘ └──────────────┘
//        деревня          опушка             озеро пикселей
//                        ВХОД (компьютер, Ёж Кеш)
// =====================================================================================

/** где можно ходить (половина размера карты) */
export const HX = 186
export const HZ = 188
/** размер меша рельефа (с запасом: за границей карты — лесистые холмы) */
export const WORLD_R = 252

// ---------------------------------------------------------------- платформы второго яруса
export interface Mesa {
  id: string
  name: string
  kind: 'cyl' | 'box'
  x: number
  z: number
  /** радиус (для коробки — большая полуось) */
  r: number
  hw: number
  hd: number
  /** высота верхней площадки */
  top: number
}

export const MESAS: Mesa[] = [
  { id: 'center', name: 'Большая Поляна', kind: 'cyl', x: 0, z: -8, r: 50, hw: 50, hd: 50, top: 8 },
  { id: 'west', name: 'Плато Древних', kind: 'cyl', x: -118, z: -38, r: 34, hw: 34, hd: 34, top: 8 },
  { id: 'east', name: 'Терраса Грибов', kind: 'box', x: 122, z: -22, r: 36, hw: 36, hd: 30, top: 8 },
  { id: 'crown', name: 'Корона Леса', kind: 'cyl', x: 0, z: -140, r: 40, hw: 40, hd: 40, top: 15 },
  { id: 'garden', name: 'Висячий Сад', kind: 'box', x: 128, z: -122, r: 30, hw: 30, hd: 26, top: 11 },
]
export const mesa = (id: string) => MESAS.find((m) => m.id === id)!

/** расстояние от точки до края платформы (минус — внутри) */
export function mesaEdgeDist(m: Mesa, x: number, z: number): number {
  if (m.kind === 'cyl') return Math.hypot(x - m.x, z - m.z) - m.r
  const dx = Math.abs(x - m.x) - m.hw
  const dz = Math.abs(z - m.z) - m.hd
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0)
}
/** платформа, на которой стоит точка (с запасом pad внутрь) */
export function mesaAt(x: number, z: number, pad = 0): Mesa | null {
  for (const m of MESAS) if (mesaEdgeDist(m, x, z) < -pad) return m
  return null
}

// ---------------------------------------------------------------- лестницы с земли на платформы
export interface StairDef {
  id: string
  mesa: string
  /** нижний конец лестницы (на земле, y = 0) */
  x: number
  z: number
  /** куда поднимаемся: направление (sin yaw, cos yaw) */
  yaw: number
  hw: number
  top: number
}
export const STEP_RISE = 0.36
export const STEP_RUN = 1.0
const stairTo = (id: string, m: Mesa, x: number, z: number, yaw: number, hw = 4.2): StairDef => ({ id, mesa: m.id, x, z, yaw, hw, top: m.top })
export const STAIRS: StairDef[] = [
  stairTo('center', mesa('center'), 0, 42 + 23, Math.PI),
  stairTo('west', mesa('west'), -118, -4 + 23, Math.PI),
  stairTo('east', mesa('east'), 122, 8 + 23, Math.PI),
  stairTo('garden', mesa('garden'), 140, -96 + 31, Math.PI),
]
export const stairSteps = (s: StairDef) => Math.ceil(s.top / STEP_RISE)

// ---------------------------------------------------------------- мосты между платформами (на высоте платформ)
export interface BridgeDef {
  id: string
  x0: number
  x1: number
  z: number
  y: number
  w: number
}
export const BRIDGES: BridgeDef[] = [
  { id: 'cw', x0: -48.6, x1: -89.2, z: -20, y: 8, w: 3.6 },
  { id: 'ce', x0: 49.8, x1: 86, z: -12, y: 8, w: 3.6 },
]

// ---------------------------------------------------------------- парящие острова-ступеньки
export interface IslandDef {
  x: number
  z: number
  y: number
  r: number
}
/** цепочка островов от края платформы А до края платформы Б: равные зазоры, высота плавно растёт */
function chain(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, k: number, r: number): IslandDef[] {
  const D = Math.hypot(x1 - x0, z1 - z0)
  const g = (D - 2 * r * k) / (k + 1)
  const ux = (x1 - x0) / D
  const uz = (z1 - z0) / D
  const out: IslandDef[] = []
  for (let j = 0; j < k; j++) {
    const s = g + r + j * (g + 2 * r)
    const wob = j % 2 ? 2.4 : -2.0
    out.push({ x: x0 + ux * s - uz * wob, z: z0 + uz * s + ux * wob, y: +(y0 + ((y1 - y0) * (j + 1)) / (k + 1)).toFixed(2), r })
  }
  return out
}
export const ISLANDS: IslandDef[] = [
  // Большая Поляна → Корона Леса
  ...chain(0, -58, 8, 0, -100, 15, 5, 2.9),
  // Терраса Грибов → Висячий Сад
  ...chain(128, -52, 8, 128, -96, 11, 5, 3.1),
]

// ---------------------------------------------------------------- грибы-батуты
export interface MushDef {
  x: number
  z: number
  /** размер гриба: 1 — обычный, 1.6 — большой, 2 — гигант */
  s: number
  /** сила отскока (обычный гриб — 21) */
  bounce: number
}
const mu = (x: number, z: number, s = 1, bounce = 21): MushDef => ({ x, z, s, bounce })
const ringAround = (cx: number, cz: number, r: number, n: number, a0: number, s: number, bounce: number): MushDef[] =>
  Array.from({ length: n }, (_, i) => mu(cx + Math.cos(a0 + (i / n) * Math.PI * 2) * r, cz + Math.sin(a0 + (i / n) * Math.PI * 2) * r, s, bounce))
export const MUSHROOMS: MushDef[] = [
  // опушка у входа: «поиграться»
  mu(-13, 138), mu(15, 131, 1.2, 22), mu(-4, 126),
  // лес шёпота: тропа из грибов через чащу
  mu(-30, 116), mu(-38, 126, 1.3, 23), mu(24, 112), mu(34, 120, 1.3, 23),
  // великаны у подножий платформ: перепрыгнуть на платформу прямо с земли
  mu(-62, 36, 2, 30), mu(62, 30, 2, 30), mu(-30, 62, 1.6, 26), mu(30, 64, 1.6, 26),
  mu(-118, 26, 1.6, 26), mu(-158, -20, 2, 30),
  mu(86, 20, 2, 30), mu(162, -6, 2, 30),
  // Корона: два великана у южного края
  mu(-16, -97, 2, 31), mu(16, -97, 2, 31),
  // Висячий сад: великан у западного края
  mu(92, -122, 2, 29),
  // Большая Поляна (верх)
  ...ringAround(0, -8, 17, 6, 0.3, 1, 21),
  mu(-34, -30, 1.3, 23), mu(34, -30, 1.3, 23),
  // Терраса Грибов (верх): целый сад
  ...[-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => mu(122 + i * 15 + (j % 2) * 3, -22 + j * 12 - 2, 1 + ((i + j + 2) % 3) * 0.2, 21 + ((i + j + 2) % 3)))),
  // Плато Древних (верх)
  mu(-118, -14, 1), mu(-134, -56), mu(-100, -56),
  // Висячий сад (верх)
  mu(112, -112), mu(146, -132), mu(128, -142, 1.3, 23),
  // Светлячковая роща, цветочные луга, заражённая пуща
  mu(56, -122), mu(80, -134, 1.3, 23), mu(120, 140), mu(140, 158, 1.3, 23), mu(98, 150), mu(-64, -112), mu(-96, -124, 1.3, 23),
  // берег озера и деревня
  mu(60, 86), mu(-70, 76), mu(-112, 100),
]

// ---------------------------------------------------------------- тропы (для окраски земли и расстановки леса)
export interface PathDef {
  w: number
  pts: [number, number][]
}
/** окружность тропы на платформе */
const loop = (cx: number, cz: number, r: number, n = 14): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r] as [number, number])
export const PATHS: PathDef[] = [
  // главная дорога: вход → опушка → подножие лестницы Большой Поляны
  { w: 2.9, pts: [[0, 178], [0, 160], [-6, 140], [-2, 120], [8, 102], [0, 84], [0, 65]] },
  // на запад — к деревне, потом вдоль ущелья на север
  { w: 2.5, pts: [[8, 102], [-22, 106], [-52, 100], [-76, 94], [-92, 92]] },
  { w: 2.5, pts: [[-92, 92], [-92, 80], [-104, 56], [-114, 36], [-118, 21]] },
  { w: 2.5, pts: [[-80, 92], [-70, 60], [-69, 20], [-69, -20], [-70, -60], [-78, -96], [-80, -112]] },
  // на восток — к озеру, потом вдоль ущелья на север и к подножию террасы
  { w: 2.5, pts: [[8, 102], [34, 108], [60, 104], [76, 100]] },
  { w: 2.5, pts: [[76, 100], [68, 60], [68, 20], [68, -20], [68, -60], [68, -100], [68, -122]] },
  { w: 2.5, pts: [[96, 80], [112, 58], [122, 44], [122, 31]] },
  // роща → Корона (южный край) и заражённая пуща → Корона
  { w: 2.3, pts: [[68, -110], [44, -100], [16, -95], [-16, -95], [-44, -106], [-80, -112]] },
  // к цветочным лугам и каменным холмам
  { w: 2.3, pts: [[34, 108], [70, 138], [120, 150]] },
  { w: 2.3, pts: [[-22, 106], [-60, 128], [-112, 140]] },
  // к Висячему Саду
  { w: 2.3, pts: [[68, -60], [104, -64], [140, -64], [140, -65]] },
  // на платформах
  { w: 2.4, pts: [[0, 42], [0, 20], [0, 0], [0, -30], [0, -57]] },
  { w: 2.2, pts: loop(0, -8, 24) },
  { w: 2.4, pts: [[122, 8], [122, -16], [122, -40], [122, -52]] },
  { w: 2.4, pts: [[-118, -4], [-118, -22], [-118, -38]] },
  { w: 2.2, pts: loop(-118, -38, 16, 12) },
  { w: 2.4, pts: [[0, -100], [0, -122], [0, -140]] },
  { w: 2.2, pts: loop(0, -140, 14, 12) },
  { w: 2.4, pts: [[140, -96], [140, -110], [128, -122]] },
  { w: 2.2, pts: [[128, -96], [128, -122], [128, -148]] },
]

interface PathSeg {
  ax: number
  az: number
  dx: number
  dz: number
  l2: number
  hw: number
  x0: number
  x1: number
  z0: number
  z1: number
}
let SEGS: PathSeg[] | null = null
/** дальше этого расстояния до тропы pathGap не считает точно (возвращает 99): всем вызывающим нужны пороги до ~6 м */
const PATH_NEAR = 14

/** расстояние от точки до ближайшей тропы (0 — на кромке тропы, минус — на самой тропе; далёкие точки — 99) */
export function pathGap(x: number, z: number): number {
  if (!SEGS) {
    SEGS = []
    for (const p of PATHS) {
      for (let i = 0; i + 1 < p.pts.length; i++) {
        const [ax, az] = p.pts[i]
        const [bx, bz] = p.pts[i + 1]
        const dx = bx - ax
        const dz = bz - az
        SEGS.push({
          ax, az, dx, dz, l2: dx * dx + dz * dz || 1, hw: p.w / 2,
          x0: Math.min(ax, bx) - PATH_NEAR, x1: Math.max(ax, bx) + PATH_NEAR, z0: Math.min(az, bz) - PATH_NEAR, z1: Math.max(az, bz) + PATH_NEAR,
        })
      }
    }
  }
  let best = 99
  for (const s of SEGS) {
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2))
    const d = Math.hypot(x - (s.ax + s.dx * t), z - (s.az + s.dz * t)) - s.hw
    if (d < best) best = d
  }
  return best
}

// ---------------------------------------------------------------- места и поляны
export const START = { x: 0, z: 168 }
export const COMP = { x: START.x + 2.7, z: START.z, rot: -Math.PI / 2 }
/** Ёж Кеш ждёт у входа, лицом к прибывшему герою */
export const KESH = { x: 3.4, z: 155, face: -0.26 }
export const VILLAGE = { x: -92, z: 92 }
export const WELL = { x: VILLAGE.x, z: VILLAGE.z }
export const POND = { x: 96, z: 100, r: 22 }
export const POND_Y = -0.35
export const INFECTED = { x: -80, z: -112, r: 30 }
export const GROVE = { x: 68, z: -128, r: 24 }
export const ROCKY = { x: -126, z: 142, r: 34 }
export const MEADOWS = { x: 124, z: 148, r: 34 }

/** области, где рельеф делается ровным (стройка, лестницы, деревня) — иначе ступени «висят» или тонут */
const FLATS = [
  { x: START.x, z: START.z - 6, r0: 20, r1: 44 },
  { x: VILLAGE.x, z: VILLAGE.z, r0: 26, r1: 50 },
  { x: POND.x, z: POND.z, r0: 34, r1: 56 },
  ...STAIRS.map((s) => ({ x: s.x - Math.sin(s.yaw) * 6, z: s.z - Math.cos(s.yaw) * 6, r0: 20, r1: 42 })),
  { x: 0, z: 84, r0: 12, r1: 30 },
]

function flatAmp(x: number, z: number): number {
  let a = 1
  for (const f of FLATS) a = Math.min(a, smooth(f.r0, f.r1, Math.hypot(x - f.x, z - f.z)))
  for (const m of MESAS) a = Math.min(a, smooth(8, 40, mesaEdgeDist(m, x, z)))
  return a
}

const gauss = (x: number, z: number, cx: number, cz: number, s: number) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * s * s))

/** высота земли (без платформ): мягкие холмы, ровные площадки, озеро, кратер заражённой пущи, лесистые холмы по краю */
export function gnHeight(x: number, z: number): number {
  const a = flatAmp(x, z)
  const hills = (fbm(x * 0.0105 + 3, z * 0.0105 + 9) - 0.5) * 15
  const detail = (fbm(x * 0.055 + 1, z * 0.055 + 2) - 0.5) * 1.5
  let h = (hills + detail) * a
  h += 9 * gauss(x, z, ROCKY.x, ROCKY.z, 26) * smooth(0.2, 1, a + 0.2)
  h += 2.4 * gauss(x, z, MEADOWS.x, MEADOWS.z, 30) * a
  h -= 2.4 * (1 - smooth(6, 26, Math.hypot(x - INFECTED.x, z - INFECTED.z)))
  const dp = Math.hypot(x - POND.x, z - POND.z)
  h -= 1.55 * (1 - smooth(POND.r * 0.35, POND.r * 1.08, dp))
  h += 15 * smooth(178, 240, Math.max(Math.abs(x), Math.abs(z)))
  return h
}

/** высота поверхности под ногами: верх платформы, если точка на ней, иначе земля */
export function surfaceY(x: number, z: number): number {
  const m = mesaAt(x, z)
  return m ? m.top : gnHeight(x, z)
}

// ---------------------------------------------------------------- дома
export interface HouseDef {
  x: number
  z: number
  rot: number
  w: number
  d: number
  h: number
  wall: number
  roof: number
  trim?: number
  y?: number
  tall?: boolean
}
export const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z)
export const WALLS = [0xf4e3c1, 0xe8c9a0, 0xd9e8c4, 0xf2d6d0, 0xd6e3f2, 0xf4ecb8]
export const ROOFS = [0xc8553d, 0x3f7fd0, 0x7a52d6, 0xd9892b, 0x2fa890, 0xd14a88]
function villageHouses(): HouseDef[] {
  const out: HouseDef[] = []
  const angs = [35, 70, 125, 165, 205, 245, 285, 325]
  angs.forEach((deg, i) => {
    const a = (deg * Math.PI) / 180
    const R = 21 + (i % 2) * 3
    const x = VILLAGE.x + Math.cos(a) * R
    const z = VILLAGE.z + Math.sin(a) * R
    out.push({ x, z, rot: faceTo(x, z, VILLAGE.x, VILLAGE.z) + ((i % 3) - 1) * 0.08, w: 7 + (i % 3) * 0.8, d: 6 + (i % 2) * 0.8, h: 3.3 + (i % 2) * 0.3, wall: WALLS[i % WALLS.length], roof: ROOFS[i % ROOFS.length], tall: i % 3 === 0 })
  })
  return out
}
export const HOUSES: HouseDef[] = [
  ...villageHouses(),
  // у входа
  { x: -20, z: 150, rot: faceTo(-20, 150, 0, 160), w: 6.4, d: 5.6, h: 3.2, wall: 0xd9e8c4, roof: 0x2fa890, trim: 0x5a8f3e },
  { x: 22, z: 152, rot: faceTo(22, 152, 0, 160), w: 6, d: 5.4, h: 3.1, wall: 0xf4e3c1, roof: 0xd9892b },
  // у озера
  { x: 70, z: 78, rot: faceTo(70, 78, POND.x, POND.z), w: 6.6, d: 5.8, h: 3.2, wall: 0xd6e3f2, roof: 0x3f7fd0 },
  { x: 120, z: 80, rot: faceTo(120, 80, POND.x, POND.z), w: 6.2, d: 5.6, h: 3.2, wall: 0xf2d6d0, roof: 0xd14a88 },
  { x: 118, z: 124, rot: faceTo(118, 124, POND.x, POND.z), w: 6.6, d: 5.6, h: 3.4, wall: 0xf4ecb8, roof: 0x7a52d6 },
  // на платформах
  { x: -30, z: 14, rot: faceTo(-30, 14, 0, -8), w: 7, d: 6, h: 3.4, wall: 0xf4e3c1, roof: 0xc8553d, y: 8 },
  { x: 31, z: 12, rot: faceTo(31, 12, 0, -8), w: 7, d: 6, h: 3.4, wall: 0xd6e3f2, roof: 0x3f7fd0, y: 8 },
  { x: 96, z: -4, rot: faceTo(96, -4, 122, -22), w: 6.4, d: 5.6, h: 3.2, wall: 0xf2d6d0, roof: 0xd14a88, y: 8 },
  { x: 150, z: -40, rot: faceTo(150, -40, 122, -22), w: 6.4, d: 5.6, h: 3.2, wall: 0xd9e8c4, roof: 0x2fa890, y: 8 },
  { x: -118, z: -62, rot: 0, w: 7.6, d: 6.4, h: 3.6, wall: 0xcfc8d8, roof: 0x5a4a8a, trim: 0x8a7ad6, y: 8 },
  { x: 152, z: -112, rot: faceTo(152, -112, 128, -122), w: 6, d: 5.4, h: 3.1, wall: 0xf4ecb8, roof: 0xd9892b, y: 11 },
]

// ---------------------------------------------------------------- вирусы
export interface VirusSpot {
  x: number
  z: number
  zone: number
}
const vs = (x: number, z: number, zone = 13): VirusSpot => ({ x, z, zone })
const vgroup = (cx: number, cz: number, n: number, spread: number, zone = 13, a0 = 0.4): VirusSpot[] =>
  Array.from({ length: n }, (_, i) => vs(cx + Math.cos(a0 + (i / n) * Math.PI * 2) * spread, cz + Math.sin(a0 + (i / n) * Math.PI * 2) * spread, zone))
export const VIRUS_SPOTS: VirusSpot[] = [
  // опушка и лес шёпота — мягкое начало
  vs(-26, 128, 10), vs(22, 120, 10), vs(-10, 104, 10), vs(16, 92, 10),
  // деревня — заражена
  ...vgroup(VILLAGE.x, VILLAGE.z, 4, 10, 9), vs(-110, 70, 10), vs(-62, 104, 10),
  // озеро
  vs(74, 92, 9), vs(112, 104, 10), vs(96, 128, 10), vs(124, 100, 10),
  // подножие Большой Поляны и ущелья
  vs(-40, 70, 12), vs(42, 68, 12), vs(-69, 0, 12), vs(68, 0, 12), vs(-69, -60, 12), vs(68, -62, 12),
  // Большая Поляна (верх)
  vs(-18, 6, 12), vs(18, 4, 12), vs(-30, -26, 12), vs(30, -26, 12), vs(0, -34, 10), vs(0, 22, 9), vs(-8, -48, 8),
  // Плато Древних (верх)
  vs(-134, -28, 10), vs(-104, -28, 10), vs(-118, -60, 10), vs(-118, -16, 8),
  // Терраса Грибов (верх)
  vs(106, -30, 10), vs(140, -30, 10), vs(122, -44, 8), vs(100, -6, 8), vs(148, -6, 8),
  // Корона Леса (верх): самое опасное место
  ...vgroup(0, -140, 5, 15, 13, 0.2),
  // Висячий Сад (верх)
  vs(110, -128, 9), vs(146, -118, 9), vs(128, -136, 9), vs(112, -108, 8),
  // заражённая пуща: гнездо вирусов
  ...vgroup(INFECTED.x, INFECTED.z, 6, 12, 10, 0.1), vs(INFECTED.x, INFECTED.z, 9), vs(-100, -140, 12), vs(-60, -150, 12),
  // светлячковая роща
  vs(GROVE.x - 10, GROVE.z + 6, 10), vs(GROVE.x + 10, GROVE.z - 6, 10), vs(GROVE.x, GROVE.z - 16, 10),
  // каменные холмы и цветочные луга
  vs(ROCKY.x, ROCKY.z, 14), vs(ROCKY.x + 24, ROCKY.z - 12, 12), vs(ROCKY.x - 20, ROCKY.z + 14, 12), vs(MEADOWS.x - 14, MEADOWS.z, 12), vs(MEADOWS.x + 16, MEADOWS.z + 10, 12),
]

// ---------------------------------------------------------------- маяки-чекпоинты
export interface BeaconDef {
  name: string
  x: number
  z: number
  y?: number
}
export const BEACONS: BeaconDef[] = [
  { name: 'Вход в Зелёную сеть', x: START.x, z: START.z - 2 },
  { name: 'Опушка', x: -8, z: 112 },
  { name: 'Лесная деревня', x: VILLAGE.x + 6, z: VILLAGE.z + 6 },
  { name: 'Озеро Пикселей', x: 76, z: 92 },
  { name: 'Большая Поляна', x: 0, z: 30, y: 8 },
  { name: 'Терраса Грибов', x: 122, z: -6, y: 8 },
  { name: 'Плато Древних', x: -118, z: -8, y: 8 },
  { name: 'Корона Леса', x: 0, z: -118, y: 15 },
  { name: 'Заражённая пуща', x: -70, z: -96 },
  { name: 'Светлячковая роща', x: 68, z: -108 },
  { name: 'Висячий Сад', x: 140, z: -102, y: 11 },
]
