// =====================================================================
//  Раскладка «Ярмарки Интернет» — чистые данные (без three.js),
//  чтобы по ним строились и мир, и персонажи.
//  Углы: 0° — север (−z), 90° — восток (+x), 180° — юг (+z, ворота).
// =====================================================================

export const FAIR_R = 44.5 // граница, где можно ходить
export const SHOP_R = 31
export const KIOSK_R = 11
export const TREE_R = 17
export const LAMP_R = 22

export const rad = (d: number) => (d * Math.PI) / 180
/** точка на площади по углу (в градусах) и радиусу */
export const polar = (angDeg: number, r: number) => ({ x: r * Math.sin(rad(angDeg)), z: -r * Math.cos(rad(angDeg)) })
/** локальные координаты объекта (повёрнут на rot вокруг Y) → мировые */
export const localToWorld = (cx: number, cz: number, rot: number, lx: number, lz: number) => ({
  x: cx + lx * Math.cos(rot) + lz * Math.sin(rot),
  z: cz - lx * Math.sin(rot) + lz * Math.cos(rot),
})

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// =====================================================================
//  Квест Филина: домик на холме за ярмаркой, три ключа
// =====================================================================
export const DECK_Y = 6.4
/** деревянная лестница от северного выхода с площади вверх к домику */
export const STAIRS = { x: 0, z0: -44.6, n: 17, run: 0.95, hw: 1.7 }
export const STAIR_RISE = DECK_Y / (STAIRS.n + 1)
export const DECK_S = STAIRS.z0 - STAIRS.n * STAIRS.run // южный край площадки
/** площадка перед домиком: ходить по ней можно, внизу — склон холма */
export const DECK = { x: 0, z: DECK_S - 7, hw: 8.5, hd: 7 }
/** сам домик Филина (фасад — на юг, к лестнице) */
export const OWL_HOUSE = { x: 0, z: DECK.z - 3.2, hw: 4.2, hd: 3.4 }
export const OWL_SPOT = { x: 0, z: OWL_HOUSE.z - 1.5 }
export const PORTAL = { x: -5.4, z: DECK.z + 1.6, yaw: 0 }
PORTAL.yaw = Math.atan2(0 - PORTAL.x, DECK_S + 1 - PORTAL.z)

/** Ключ 1: башня-майское дерево с платформами (северо-запад) */
const TC = polar(-67.5, 37.4)
export const KEY_TOWER = { x: TC.x, z: TC.z, rho: 4.3, n: 6, rise: 1.4, pr: 1.45 }
/** Ключ 2: домик с плоской крышей и гриб-батут (юго-восток) */
const HC = polar(112.5, 38.8)
export const KEY_ROOF = { x: HC.x, z: HC.z, rot: -rad(112.5), w: 6.2, d: 6.8, top: 5.0 }
/** гриб-батут перед домиком */
export const KEY_MUSH = localToWorld(HC.x, HC.z, -rad(112.5), 0, KEY_ROOF.d / 2 + 5.6)
/** Ключ 3: ящик с нарисованным ключом на стопке (юго-запад) */
const CC = polar(-112.5, 39.5)
export const KEY_CRATE = { x: CC.x, z: CC.z }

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
  (z < -33 && Math.abs(x) < 6.5 + Math.max(0, (-z - 60) * 0.1)) ||
  Math.hypot(x - DECK.x, z - DECK.z) < 24 + m

/** Площадь плоская; за оградой земля поднимается чашей холмов */
export function fairHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  let h = 0
  h += Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.1 * smooth(37, 47, r)
  h += smooth(47.5, 64, r) * 4.5 + smooth(64, 104, r) * 16
  h += smooth(56, 95, r) * (Math.sin(x * 0.07 + 1) * 2.6 + Math.sin(z * 0.09) * 2.6)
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
  if (box(STAIRS.x - 2.3, STAIRS.x + 2.3, DECK_S, -40)) return { x, z, moved: false }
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

export const FAIR_SPAWN = { x: 0, z: 39.5, facing: Math.PI }
export const ARCH_Z = 35.6

export interface ShopDef {
  id: string
  ang: number
  name: string
  wall: number
  roof: number
  accent: number
  x: number
  z: number
  /** поворот здания (фасад смотрит в центр площади) */
  rot: number
  /** где стоит продавец */
  keeper: { x: number; z: number }
}

const mkShop = (id: string, ang: number, name: string, wall: number, roof: number, accent: number): ShopDef => {
  const c = polar(ang, SHOP_R)
  const rot = -rad(ang)
  return { id, ang, name, wall, roof, accent, x: c.x, z: c.z, rot, keeper: localToWorld(c.x, c.z, rot, 0, 5.5) }
}

export const SHOPS: ShopDef[] = [
  mkShop('emoji', -135, 'ЭМОДЗИ-ЛАВКА', 0xffd6e8, 0xd9458a, 0xff5fa8),
  mkShop('bakery', -90, 'ПЕКАРНЯ «БАЙТ»', 0xf8e0b0, 0xb5502f, 0xffa24a),
  mkShop('cafe', -45, 'КАФЕ «ВАЙФАЙ»', 0xcdf2ff, 0x2f8fd0, 0x59e0ff),
  mkShop('exchange', 0, 'ОБМЕННИК ПАКЕТОВ', 0xdaf7d2, 0x2fa860, 0x59ffa0),
  mkShop('style', 45, 'ПИКСЕЛЬ-СТИЛЬ', 0xe6d8ff, 0x7a52d6, 0xb48cff),
  mkShop('gadgets', 90, 'МАСТЕРСКАЯ «ПИНГ»', 0xd3e2f2, 0x4a5a8a, 0xffe14a),
  mkShop('books', 135, 'КНИГИ-ЗАКЛАДКИ', 0xffe4c8, 0x8a5a36, 0xff9a4d),
]

export type KioskPattern = 'stripes' | 'checks' | 'dots' | 'zigzag'

export interface KioskDef {
  id: string
  ang: number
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

const mkKiosk = (id: string, k: number, sign: string, c1: number, c2: number, pattern: KioskPattern, goods: number[]): KioskDef => {
  const ang = 22.5 + k * 45
  const c = polar(ang, KIOSK_R)
  const rot = -rad(ang) // лицом внутрь — к центру площади (как и магазины); продавец стоит спиной к краю
  return { id, ang, sign, c1, c2, pattern, goods, x: c.x, z: c.z, rot, vendor: localToWorld(c.x, c.z, rot, 0, -0.25) }
}

export const KIOSKS: KioskDef[] = [
  // красно-белый
  mkKiosk('memes', 0, 'МЕМЫ', 0xe53935, 0xffffff, 'stripes', [0xff5fa8, 0x7dffb0, 0xffe14a, 0x59e0ff]),
  // розово-белый
  mkKiosk('likes', 1, 'ЛАЙКИ', 0xff4f8b, 0xffffff, 'dots', [0xff3d6e, 0xff3d6e, 0xff8fa8, 0xff3d6e]),
  // сине-белый
  mkKiosk('post', 2, 'ПОЧТА', 0x1f66e5, 0xffffff, 'stripes', [0xfff2c8, 0xffffff, 0xfff2c8, 0xb8d8ff]),
  // зелёно-белый
  mkKiosk('chat', 3, 'ЧАТ-ЧАЙ', 0x1faa59, 0xffffff, 'checks', [0x8fe3a0, 0xffc83a, 0xffffff, 0x8fe3a0]),
  // фиолетово-жёлтый
  mkKiosk('stickers', 4, 'СТИКЕРЫ', 0x7a52d6, 0xffd84a, 'zigzag', [0xffd84a, 0x59e0ff, 0xff5fa8, 0x7dffb0]),
  // зелёно-синий
  mkKiosk('pixels', 5, 'ПИКСЕЛИ', 0x17b98a, 0x1f66e5, 'checks', [0x59ffa0, 0xff5fa8, 0x59e0ff, 0xffe14a]),
  // сине-оранжевый
  mkKiosk('games', 6, 'ИГРЫ', 0x2a4fd0, 0xff8a2a, 'stripes', [0xff5fa8, 0x2f6fe0, 0x7dffb0, 0xffe14a]),
  // бирюзово-розовый
  mkKiosk('music', 7, 'МУЗЫКА', 0x19b8d6, 0xff5fa8, 'dots', [0xffe14a, 0xffffff, 0xb48cff, 0xffe14a]),
]

/** Разбиваемые ящики. stack — второй ящик сверху */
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
  { x: -12.5, z: 33.5, stack: true, rot: 0.2 },
  { x: -10.85, z: 33.5, rot: 0.0 },
  { x: 11.5, z: 33.8, rot: 0.5 },
  // восток
  { x: 37, z: -9, rot: 0.3 },
  { x: 38.6, z: -6.4, rot: -0.2 },
  // северо-запад
  { x: -31, z: -20.2, stack: true, rot: -0.4 },
  { x: -32.65, z: -20.2, rot: 0.1 },
  // у киосков
  { x: -17.5, z: -11.5, rot: 0.6 },
  { x: 19, z: 11, rot: -0.5 },
  // квест Филина: ступенька + стопка, на которой стоит ящик с нарисованным ключом
  { x: KEY_CRATE.x, z: KEY_CRATE.z, stack: true, key: true, rot: 0.15 },
  { x: KEY_CRATE.x + 1.7, z: KEY_CRATE.z + 0.5, rot: -0.1 },
]
