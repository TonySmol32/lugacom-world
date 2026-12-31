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

/** Площадь плоская; за оградой земля поднимается чашей холмов */
export function fairHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  let h = 0
  h += Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.1 * smooth(37, 47, r)
  h += smooth(47.5, 64, r) * 4.5 + smooth(64, 104, r) * 16
  h += smooth(56, 95, r) * (Math.sin(x * 0.07 + 1) * 2.6 + Math.sin(z * 0.09) * 2.6)
  return h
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

export interface KioskDef {
  id: string
  ang: number
  sign: string
  c1: number
  c2: number
  goods: number[]
  x: number
  z: number
  rot: number
  /** где стоит продавец (за прилавком) */
  vendor: { x: number; z: number }
}

const mkKiosk = (id: string, k: number, sign: string, c1: number, c2: number, goods: number[]): KioskDef => {
  const ang = 22.5 + k * 45
  const c = polar(ang, KIOSK_R)
  const rot = -rad(ang) // лицом внутрь — к центру площади (как и магазины); продавец стоит спиной к краю
  return { id, ang, sign, c1, c2, goods, x: c.x, z: c.z, rot, vendor: localToWorld(c.x, c.z, rot, 0, -0.25) }
}

export const KIOSKS: KioskDef[] = [
  mkKiosk('memes', 0, 'МЕМЫ', 0xff7a3d, 0xffd84a, [0xff5fa8, 0x7dffb0, 0xffe14a, 0x59e0ff]),
  mkKiosk('likes', 1, 'ЛАЙКИ', 0xe0457b, 0xffffff, [0xff3d6e, 0xff3d6e, 0xff8fa8, 0xff3d6e]),
  mkKiosk('post', 2, 'ПОЧТА', 0x2f8fd0, 0xffffff, [0xfff2c8, 0xffffff, 0xfff2c8, 0xb8d8ff]),
  mkKiosk('chat', 3, 'ЧАТ-ЧАЙ', 0x2fa860, 0xf6f1e4, [0x8fe3a0, 0xffc83a, 0xffffff, 0x8fe3a0]),
  mkKiosk('stickers', 4, 'СТИКЕРЫ', 0x7a52d6, 0xffd84a, [0xffd84a, 0x59e0ff, 0xff5fa8, 0x7dffb0]),
  mkKiosk('pixels', 5, 'ПИКСЕЛИ', 0x19b8d6, 0xffffff, [0x59ffa0, 0xff5fa8, 0x59e0ff, 0xffe14a]),
  mkKiosk('games', 6, 'ИГРЫ', 0x4a5a8a, 0xff9a4d, [0xff5fa8, 0x2f6fe0, 0x7dffb0, 0xffe14a]),
  mkKiosk('music', 7, 'МУЗЫКА', 0xd9458a, 0xffe14a, [0xffe14a, 0xffffff, 0xb48cff, 0xffe14a]),
]

/** Разбиваемые ящики. stack — второй ящик сверху */
export interface CrateDef {
  x: number
  z: number
  stack?: boolean
  rot: number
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
]
