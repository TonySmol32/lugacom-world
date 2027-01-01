// =====================================================================
//  Раскладка «Ярмарки Интернет» — чистые данные (без three.js),
//  чтобы по ним строились и мир, и персонажи.
//  Это маленькая деревушка: постройки стоят вразнобой вдоль извилистых
//  дорожек, а не по кругу. x — на восток, z — на юг (ворота и компьютер
//  на юге, лестница к домику Филина на севере).
// =====================================================================

export const FAIR_R = 57 // граница, где можно ходить
/** насколько площадь больше прежней (было 44.5) */
export const GROW = FAIR_R - 44.5

export const rad = (d: number) => (d * Math.PI) / 180
/** точка по углу (в градусах, 0° — север) и радиусу */
export const polar = (angDeg: number, r: number) => ({ x: r * Math.sin(rad(angDeg)), z: -r * Math.cos(rad(angDeg)) })
/** локальные координаты объекта (повёрнут на rot вокруг Y) → мировые */
export const localToWorld = (cx: number, cz: number, rot: number, lx: number, lz: number) => ({
  x: cx + lx * Math.cos(rot) + lz * Math.sin(rot),
  z: cz - lx * Math.sin(rot) + lz * Math.cos(rot),
})
/** поворот здания, фасад которого (локальный +z) смотрит на точку (tx, tz) */
export const lookRot = (x: number, z: number, tx: number, tz: number, jitter = 0) => Math.atan2(tx - x, tz - z) + jitter

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// =====================================================================
//  Квест Филина: домик на холме за ярмаркой, три спрятанных ключа
// =====================================================================
export const DECK_Y = 6.4
/** деревянная лестница от северного выхода с площади вверх к домику */
export const STAIRS = { x: 0, z0: -(FAIR_R + 0.1), n: 17, run: 0.95, hw: 1.7 }
export const STAIR_RISE = DECK_Y / (STAIRS.n + 1)
export const DECK_S = STAIRS.z0 - STAIRS.n * STAIRS.run // южный край площадки
/** площадка перед домиком: ходить по ней можно, внизу — склон холма */
export const DECK = { x: 0, z: DECK_S - 7, hw: 8.5, hd: 7 }
/** сам домик Филина (фасад — на юг, к лестнице) */
export const OWL_HOUSE = { x: 0, z: DECK.z - 3.2, hw: 4.2, hd: 3.4 }
export const OWL_SPOT = { x: 0, z: OWL_HOUSE.z - 1.5 }

/** Ключ 1: башня-майское дерево с платформами (запад) */
export const KEY_TOWER = { x: -48, z: -8, rho: 4.3, n: 6, rise: 1.4, pr: 1.45 }
/** Ключ 2: домик с плоской крышей и гриб-батут (юго-восток) */
const ROOF_AT = { x: 45, z: 23 }
const ROOF_ROT = lookRot(ROOF_AT.x, ROOF_AT.z, 8, 10)
export const KEY_ROOF = { x: ROOF_AT.x, z: ROOF_AT.z, rot: ROOF_ROT, w: 6.2, d: 6.8, top: 5.0 }
/** гриб-батут перед домиком */
export const KEY_MUSH = localToWorld(KEY_ROOF.x, KEY_ROOF.z, KEY_ROOF.rot, 0, KEY_ROOF.d / 2 + 5.6)
/** Ключ 3: ящик с нарисованным ключом на стопке (юго-запад) */
export const KEY_CRATE = { x: -29, z: 41 }

/** области квеста, где не должно быть деревьев, цветов и т.п. */
export const QUEST_ZONES: { x: number; z: number; r: number }[] = [
  { x: KEY_TOWER.x, z: KEY_TOWER.z, r: 8.2 },
  { x: KEY_ROOF.x, z: KEY_ROOF.z, r: 6.2 },
  { x: KEY_MUSH.x, z: KEY_MUSH.z, r: 4.6 },
  { x: KEY_CRATE.x, z: KEY_CRATE.z, r: 5.2 },
]
export const nearQuest = (x: number, z: number, m = 0) =>
  QUEST_ZONES.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + m) ||
  // северный проход: лестница и склон за ней
  (z < -(FAIR_R - 11.5) && Math.abs(x) < 6.5 + Math.max(0, (-z - (FAIR_R + 15.5)) * 0.1)) ||
  Math.hypot(x - DECK.x, z - DECK.z) < 24 + m

/** Площадь плоская; за оградой земля поднимается чашей холмов */
export function fairHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  const G = GROW
  let h = 0
  h += Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.1 * smooth(37 + G, 47 + G, r)
  h += smooth(47.5 + G, 64 + G, r) * 4.5 + smooth(64 + G, 104 + G, r) * 16
  h += smooth(56 + G, 95 + G, r) * (Math.sin(x * 0.07 + 1) * 2.6 + Math.sin(z * 0.09) * 2.6)
  // уступ под площадкой домика: склон срезан, чтобы холм не торчал сквозь доски
  const ddx = Math.max(Math.abs(x - DECK.x) - DECK.hw, 0)
  const ddz = Math.max(Math.abs(z - DECK.z) - DECK.hd, 0)
  const w = 1 - smooth(0, 6.5, Math.hypot(ddx, ddz))
  if (w > 0) h += (Math.min(h, DECK_Y - 0.75) - h) * w
  return h
}

/** Куда можно ходить: площадь, лестница и площадка домика. Возвращает ближайшую допустимую точку */
export function fairWalkable(x: number, z: number): { x: number; z: number; moved: boolean } {
  const cands: { x: number; z: number }[] = []
  const r = Math.hypot(x, z)
  if (r <= FAIR_R) return { x, z, moved: false }
  cands.push({ x: (x / r) * FAIR_R, z: (z / r) * FAIR_R })
  const box = (x0: number, x1: number, z0: number, z1: number) => {
    const cx = Math.max(x0, Math.min(x1, x))
    const cz = Math.max(z0, Math.min(z1, z))
    if (cx === x && cz === z) return true
    cands.push({ x: cx, z: cz })
    return false
  }
  if (box(STAIRS.x - 2.3, STAIRS.x + 2.3, DECK_S, -(FAIR_R - 4.5))) return { x, z, moved: false }
  if (box(DECK.x - DECK.hw + 0.35, DECK.x + DECK.hw - 0.35, DECK.z - DECK.hd + 0.35, DECK_S + 0.01)) return { x, z, moved: false }
  let best = cands[0]
  let bd = Infinity
  for (const c of cands) {
    const d = Math.hypot(c.x - x, c.z - z)
    if (d < bd) {
      bd = d
      best = c
    }
  }
  return { x: best.x, z: best.z, moved: true }
}

// =====================================================================
//  Компьютер-телепорт: сюда игрок прибывает из леса и отсюда же уходит дальше
// =====================================================================
/** стол с компьютером: экран смотрит на восток, площадка телепорта — перед ним */
export const COMPUTER = { x: -12, z: 50, rot: Math.PI / 2 }
export const COMPUTER_PAD = localToWorld(COMPUTER.x, COMPUTER.z, COMPUTER.rot, 0, 2.7)
/** появление игрока: на площадке, лицом к экрану */
export const FAIR_SPAWN = { x: COMPUTER_PAD.x, z: COMPUTER_PAD.z, facing: Math.atan2(COMPUTER.x - COMPUTER_PAD.x, COMPUTER.z - COMPUTER_PAD.z) }
export const ARCH_Z = 42.5

// =====================================================================
//  Магазины — разного размера, вразнобой, фасадом к дорожкам
// =====================================================================
export interface ShopDef {
  id: string
  name: string
  wall: number
  roof: number
  accent: number
  x: number
  z: number
  /** поворот здания (фасад смотрит на дорожку / площадь) */
  rot: number
  /** размеры: ширина, глубина, высота стен */
  w: number
  d: number
  h: number
  /** где стоит продавец */
  keeper: { x: number; z: number }
}

const mkShop = (
  id: string,
  name: string,
  x: number,
  z: number,
  look: [number, number],
  jitter: number,
  size: [number, number, number],
  wall: number,
  roof: number,
  accent: number,
): ShopDef => {
  const rot = lookRot(x, z, look[0], look[1], jitter)
  const [w, d, h] = size
  return { id, name, wall, roof, accent, x, z, rot, w, d, h, keeper: localToWorld(x, z, rot, 0, d / 2 + 2.4) }
}

export const SHOPS: ShopDef[] = [
  mkShop('exchange', 'ОБМЕННИК ПАКЕТОВ', -14, -31, [-2, -24], 0.1, [10.4, 7.0, 5.0], 0xdaf7d2, 0x2fa860, 0x59ffa0),
  mkShop('cafe', 'КАФЕ «ВАЙФАЙ»', 14, -38, [1, -31], -0.12, [9.0, 6.4, 4.4], 0xcdf2ff, 0x2f8fd0, 0x59e0ff),
  mkShop('bakery', 'ПЕКАРНЯ «БАЙТ»', 35, -24, [21, -13], 0.08, [10.0, 6.6, 4.8], 0xf8e0b0, 0xb5502f, 0xffa24a),
  mkShop('emoji', 'ЭМОДЗИ-ЛАВКА', -36, -22, [-21, -9], -0.1, [8.4, 6.0, 4.2], 0xffd6e8, 0xd9458a, 0xff5fa8),
  mkShop('books', 'КНИГИ-ЗАКЛАДКИ', -42, 13, [-28, 9], 0.14, [8.8, 6.4, 4.6], 0xffe4c8, 0x8a5a36, 0xff9a4d),
  mkShop('gadgets', 'МАСТЕРСКАЯ «ПИНГ»', 40, 6, [26, 4], -0.08, [9.6, 6.8, 4.6], 0xd3e2f2, 0x4a5a8a, 0xffe14a),
  mkShop('style', 'ПИКСЕЛЬ-СТИЛЬ', 28, 33, [17, 21], 0.12, [8.6, 6.2, 4.3], 0xe6d8ff, 0x7a52d6, 0xb48cff),
]

export type KioskPattern = 'stripes' | 'checks' | 'dots' | 'zigzag'

export interface KioskDef {
  id: string
  sign: string
  /** два цвета полосатого навеса и росписи киоска (напр. красно-белый, зелёно-синий) */
  c1: number
  c2: number
  pattern: KioskPattern
  goods: number[]
  x: number
  z: number
  rot: number
  /** где стоит продавец (за прилавком) */
  vendor: { x: number; z: number }
}

const mkKiosk = (
  id: string,
  sign: string,
  x: number,
  z: number,
  look: [number, number],
  jitter: number,
  c1: number,
  c2: number,
  pattern: KioskPattern,
  goods: number[],
): KioskDef => {
  const rot = lookRot(x, z, look[0], look[1], jitter)
  return { id, sign, c1, c2, pattern, goods, x, z, rot, vendor: localToWorld(x, z, rot, 0, -0.25) }
}

/** киоски сбиты в небольшие «торговые ряды» у дорожек — каждый смотрит на свою */
export const KIOSKS: KioskDef[] = [
  // красно-белый
  mkKiosk('memes', 'МЕМЫ', 13, -14.7, [12.5, -18.5], 0.3, 0xe53935, 0xffffff, 'stripes', [0xff5fa8, 0x7dffb0, 0xffe14a, 0x59e0ff]),
  // розово-белый
  mkKiosk('likes', 'ЛАЙКИ', -10.5, -10.8, [-10.5, -15], -0.3, 0xff4f8b, 0xffffff, 'dots', [0xff3d6e, 0xff3d6e, 0xff8fa8, 0xff3d6e]),
  // сине-белый
  mkKiosk('post', 'ПОЧТА', 20, 10.5, [19, 4], 0.15, 0x1f66e5, 0xffffff, 'stripes', [0xfff2c8, 0xffffff, 0xfff2c8, 0xb8d8ff]),
  // зелёно-белый
  mkKiosk('chat', 'ЧАТ-ЧАЙ', -21, 11, [-20, 5], -0.25, 0x1faa59, 0xffffff, 'checks', [0x8fe3a0, 0xffc83a, 0xffffff, 0x8fe3a0]),
  // фиолетово-жёлтый
  mkKiosk('stickers', 'СТИКЕРЫ', -4.6, 21, [1.5, 21], 0.25, 0x7a52d6, 0xffd84a, 'zigzag', [0xffd84a, 0x59e0ff, 0xff5fa8, 0x7dffb0]),
  // зелёно-синий
  mkKiosk('pixels', 'ПИКСЕЛИ', 11.5, 17.3, [11.5, 22], -0.2, 0x17b98a, 0x1f66e5, 'checks', [0x59ffa0, 0xff5fa8, 0x59e0ff, 0xffe14a]),
  // сине-оранжевый
  mkKiosk('games', 'ИГРЫ', -24.5, -12.3, [-24, -16.5], 0.22, 0x2a4fd0, 0xff8a2a, 'stripes', [0xff5fa8, 0x2f6fe0, 0x7dffb0, 0xffe14a]),
  // бирюзово-розовый
  mkKiosk('music', 'МУЗЫКА', 24, -12.6, [24, -17], -0.3, 0x19b8d6, 0xff5fa8, 'dots', [0xffe14a, 0xffffff, 0xb48cff, 0xffe14a]),
]

// =====================================================================
//  Деревенские дома (просто для красоты), колодец, фонари, скамейки
// =====================================================================
export interface CottageDef {
  x: number
  z: number
  rot: number
  w: number
  d: number
  wall: number
  roof: number
  door: number
}
const mkCottage = (x: number, z: number, look: [number, number], w: number, d: number, wall: number, roof: number, door: number): CottageDef => ({
  x,
  z,
  rot: lookRot(x, z, look[0], look[1]),
  w,
  d,
  wall,
  roof,
  door,
})
export const COTTAGES: CottageDef[] = [
  mkCottage(-27, -43, [-10, -24], 6.0, 4.8, 0xfff0c2, 0xc2552e, 0x2f7fb8),
  mkCottage(27, -44, [10, -26], 5.4, 4.4, 0xd6f0dc, 0x2f7fb8, 0xe53935),
  mkCottage(-41, 32, [-22, 16], 6.4, 5.0, 0xf6d9c8, 0x7a3d2a, 0x17b98a),
  mkCottage(47, -9, [28, -1], 5.6, 4.6, 0xe9e1ff, 0xd9458a, 0xffd84a),
  // домик сторожа у ворот
  mkCottage(11, 50, [0, 40], 5.2, 4.4, 0xfff0c2, 0x4a5a8a, 0xff8a2a),
]

export const WELL = { x: -15, z: 26 }
export const STAGE = { x: 0, z: 0, r: 4.0 }

export const LAMPS: [number, number][] = [
  [4.6, -12],
  [-6, -27],
  [4.4, -41],
  [-4.6, -47],
  [6.4, 12],
  [-5.6, 27],
  [5, 33],
  [-5.4, 38.5],
  [16, -3],
  [-16, 0.5],
  [19, -14.3],
  [-20, -13],
  [25, 23],
  [-13, 14],
  [30, 0],
  [-30, 1],
  [-1, 47.5],
  [30, -37],
]

/** скамейки: x, z, поворот */
export const BENCHES: [number, number, number][] = [
  [6.5, 14, lookRot(6.5, 14, 6.5, 9)],
  [-6.5, -21.5, lookRot(-6.5, -21.5, -6.5, -17)],
  [8, -22.5, lookRot(8, -22.5, 8, -18)],
  [-16, 19, lookRot(-16, 19, -8, 14)],
  [31, 13, lookRot(31, 13, 26, 4)],
  [-33, -5, lookRot(-33, -5, -26, -9)],
]

/** разбиваемые ящики. stack — второй ящик сверху */
export interface CrateDef {
  x: number
  z: number
  stack?: boolean
  rot: number
  /** верхний ящик в стопке — с нарисованным ключом (квест Филина) */
  key?: boolean
}
export const CRATES: CrateDef[] = [
  // у входа: стопка из двух + одиночный ящик-«ступенька» рядом
  { x: -19.5, z: 38.5, stack: true, rot: 0.2 },
  { x: -17.85, z: 38.5, rot: 0.0 },
  { x: 16.5, z: 40.2, rot: 0.5 },
  // восток
  { x: 31, z: -3, rot: 0.3 },
  { x: 32.6, z: -0.4, rot: -0.2 },
  // северо-запад
  { x: -26, z: -28, stack: true, rot: -0.4 },
  { x: -27.65, z: -28, rot: 0.1 },
  // у киосков
  { x: -17, z: -22, rot: 0.6 },
  { x: 23, z: 15.5, rot: -0.5 },
  // квест Филина: ступенька + стопка, на которой стоит ящик с нарисованным ключом
  { x: KEY_CRATE.x, z: KEY_CRATE.z, stack: true, key: true, rot: 0.15 },
  { x: KEY_CRATE.x + 1.7, z: KEY_CRATE.z + 0.5, rot: -0.1 },
]

/** указатели-таблички: текст, x, z, поворот */
export const NOTICES: { lines: string[]; x: number; z: number; rot: number; bg?: string; border?: string }[] = [
  { lines: ['ЯЩИКИ С ДАННЫМИ', 'Прыгни и ударь сверху!'], x: -9, z: 37, rot: 0.15, bg: '#7a3d10', border: '#ffd84a' },
  { lines: ['ОБЪЯВЛЕНИЕ', 'Ярмарка скоро откроется!'], x: 9.4, z: 37.6, rot: -0.15 },
]

// =====================================================================
//  Дорожки и мощёные пятачки
// =====================================================================
export interface Disc {
  x: number
  z: number
  r: number
}
export interface PathDef {
  pts: [number, number][]
  w: number
}

const shopYard = (s: ShopDef): Disc => {
  const c = localToWorld(s.x, s.z, s.rot, 0, s.d / 2 + 3.2)
  return { x: c.x, z: c.z, r: 8.6 + (s.w - 8.4) * 0.35 }
}
/** мощёные круглые площадки: главная площадь, дворики перед магазинами, вход */
export const DISCS: Disc[] = [
  { x: 0, z: 0, r: 22 },
  { x: 0, z: 37, r: 10.5 },
  { x: -10.5, z: 50, r: 6.4 },
  { x: 24, z: -16, r: 8 },
  { x: -17, z: -10, r: 7.5 },
  { x: -7, z: 19, r: 7 },
  ...SHOPS.map(shopYard),
  ...COTTAGES.map((c) => {
    const f = localToWorld(c.x, c.z, c.rot, 0, c.d / 2 + 2.4)
    return { x: f.x, z: f.z, r: 3.6 }
  }),
]

const shopById = (id: string) => SHOPS.find((q) => q.id === id)!
const yardOf = (id: string): [number, number] => {
  const y = shopYard(shopById(id))
  return [y.x, y.z]
}
/** дорожки: извилистые; от главных улиц отходят переулки к каждому фасаду */
export const PATHS: PathDef[] = [
  // главная улица: с севера (лестница к Филину) через площадь к воротам
  { w: 4.6, pts: [[0, -57], [0, -42], [-2, -28], [-2.6, -17], [0, -8]] },
  { w: 4.6, pts: [[0, 8], [1.6, 19], [-1.4, 30], [0, 37], [-0.5, 44]] },
  // поперечная улица: книги — площадь — мастерская «Пинг»
  { w: 4.2, pts: [yardOf('books'), [-28, 9], [-18, 5], [-9, 7], [0, 9.5], [9, 7], [17, 3.2], [27, 6.5], yardOf('gadgets')] },
  // вход ← компьютер
  { w: 4.2, pts: [[0, 41], [-3.5, 45.5], [-7.5, 49.5], [-10.5, 50]] },
  // переулок к пекарне
  { w: 3.8, pts: [[-2.6, -17], [7, -18.6], [16, -19.6], [23, -18], yardOf('bakery')] },
  // переулок к эмодзи-лавке
  { w: 3.8, pts: [[-2.6, -17], [-12, -15.6], [-22, -17], yardOf('emoji')] },
  // переулок к пиксель-стилю
  { w: 3.8, pts: [[1.6, 19], [9, 21], [17, 23.5], yardOf('style')] },
  // переулок на юго-запад
  { w: 3.6, pts: [[-1.4, 30], [-10, 30.5], [-19, 32.5], [-27, 35]] },
  // к кафе
  { w: 3.4, pts: [[-1.5, -33], [3.5, -34.5], yardOf('cafe')] },
  // к обменнику
  { w: 3.4, pts: [[-2.2, -26], yardOf('exchange')] },
  // к домику на северо-западе
  { w: 3.0, pts: [[0, -41], [-8, -41.5], [-16, -42], [-22.5, -40]] },
  // к домику на юго-западе
  { w: 3.0, pts: [[-19, 32.5], [-28, 32], [-34, 31.5]] },
]

/** Catmull-Rom по контрольным точкам дорожки */
export function samplePath(pts: [number, number][], step = 1.2): [number, number][] {
  const out: [number, number][] = []
  const P = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))]
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1)
    const p1 = P(i)
    const p2 = P(i + 1)
    const p3 = P(i + 2)
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    const n = Math.max(2, Math.ceil(len / step))
    for (let k = 0; k < n; k++) {
      const t = k / n
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  out.push(pts[pts.length - 1])
  return out
}
const PATH_SAMPLES = PATHS.map((p) => ({ w: p.w, s: samplePath(p.pts, 1.5) }))

/** расстояние от точки до ближайшей дорожки минус её полуширина (<0 — стоим на дорожке) */
export function pathGap(x: number, z: number): number {
  let best = Infinity
  for (const p of PATH_SAMPLES) for (const q of p.s) best = Math.min(best, Math.hypot(x - q[0], z - q[1]) - p.w / 2)
  return best
}
/** на мощёной площадке или дорожке */
export function isPaved(x: number, z: number, m = 0): boolean {
  if (DISCS.some((d) => Math.hypot(x - d.x, z - d.z) < d.r + m)) return true
  return pathGap(x, z) < m
}

// =====================================================================
//  «Занято»: места, где нельзя ставить деревья, цветы и т.п.
// =====================================================================
const inObb = (x: number, z: number, cx: number, cz: number, rot: number, hw: number, hd: number, m: number, lzc = 0) => {
  const dx = x - cx
  const dz = z - cz
  const lx = dx * Math.cos(rot) - dz * Math.sin(rot)
  const lz = dx * Math.sin(rot) + dz * Math.cos(rot) - lzc
  return Math.abs(lx) < hw + m && Math.abs(lz) < hd + m
}
export const shopBox = (s: ShopDef) => ({ hw: s.w / 2 + 0.8, hd: s.d / 2 + 1.3, lz: 0.7 })
export const kioskBox = { hw: 2.1, hd: 1.75, lz: 0.3 }

export function nearStructure(x: number, z: number, m = 0): boolean {
  for (const s of SHOPS) {
    const b = shopBox(s)
    if (inObb(x, z, s.x, s.z, s.rot, b.hw, b.hd, m, b.lz)) return true
  }
  for (const k of KIOSKS) if (inObb(x, z, k.x, k.z, k.rot, kioskBox.hw, kioskBox.hd, m, kioskBox.lz)) return true
  for (const c of COTTAGES) if (inObb(x, z, c.x, c.z, c.rot, c.w / 2 + 0.9, c.d / 2 + 2.2, m, 1.1)) return true
  if (Math.hypot(x - WELL.x, z - WELL.z) < 2.2 + m) return true
  if (Math.hypot(x - STAGE.x, z - STAGE.z) < STAGE.r + 0.8 + m) return true
  if (Math.abs(x) < 6.6 + m && Math.abs(z - ARCH_Z) < 1.2 + m) return true
  if (inObb(x, z, COMPUTER.x, COMPUTER.z, COMPUTER.rot, 3.2, 1.2, m, 0) || Math.hypot(x - COMPUTER_PAD.x, z - COMPUTER_PAD.z) < 2.8 + m) return true
  for (const c of CRATES) if (Math.hypot(x - c.x, z - c.z) < 1.6 + m) return true
  for (const n of NOTICES) if (Math.hypot(x - n.x, z - n.z) < 2.3 + m) return true
  for (const l of LAMPS) if (Math.hypot(x - l[0], z - l[1]) < 0.8 + m) return true
  for (const b of BENCHES) if (Math.hypot(x - b[0], z - b[1]) < 1.8 + m) return true
  return false
}
