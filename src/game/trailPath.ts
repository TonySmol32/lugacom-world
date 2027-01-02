// =====================================================================
//  Ось «Тропы Филина» — настоящая кривая на плоскости (а не прямая по -z).
//  s — длина вдоль тропы, lat — смещение вправо от оси.
//  Угол th: 0 — смотрим вдоль -z, +π/2 — вдоль +x (поворот направо).
//  Кусочки: прямые и дуги постоянной кривизны (k > 0 — поворот направо).
//  Опушка с домом закреплена: при s >= 190 ось идёт строго по x = 0, z = -s,
//  поэтому всё, что на вершине (дом, вирусы, катсцены), осталось на своих местах.
// =====================================================================

export const S_BEG = -40
export const GLADE_ANCHOR = 190
export const GLADE_Y = 25.5
export const GLADE_S0 = 190
export const GLADE_S1 = 274
export const TRAIL_END = 272
/** плато с домиком тянется далеко назад (до самого горного кольца): по нему течёт река */
export const PLATEAU_END = 430
/** невидимая стена у края обрыва, когда торт уже взят: с лужайки нельзя спрыгнуть вниз */
export const CLIFF_WALL_S = GLADE_S0 + 1.7

const sm01 = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/**
 * Ось реки на лужайке: gs = -z (расстояние от начала тропы вдоль «севера»).
 * У самого обрыва русло прямое (x = 7.6, оттуда вода падает вниз), дальше плавно извивается
 * и уходит к самому концу карты, в дымку гор.
 */
export function riverX(gs: number): number {
  const amp = (2.4 + 2.2 * sm01(280, 390, gs)) * sm01(200, 236, gs)
  return 7.6 + amp * Math.sin((gs - 190) * 0.06 + 0.6)
}
/** ширина русла: у обрыва — 3 м, к истоку сужается */
export const riverW = (gs: number) => 3.0 - 1.3 * sm01(260, PLATEAU_END, gs)
/** где кончается коридор с землёй и начинается озеро */
export const CORR_END = 64.2
/** первая точка, куда герой может зайти (за ней — холм) */
export const S_MIN = -22

const R1 = 18
const L1 = (R1 * Math.PI) / 2
const A1 = 36
const L2 = 56
const SWING = 0.022

interface Piece {
  s0: number
  s1: number
  k: number
  x: number
  z: number
  th: number
}

const RAW: { s0: number; s1: number; k: number }[] = [
  { s0: S_BEG, s1: -4, k: 0 },
  // лёгкая «змейка» в начале коридора
  { s0: -4, s1: 10, k: -SWING },
  { s0: 10, s1: 24, k: SWING },
  { s0: 24, s1: A1, k: 0 },
  // поворот направо, к озеру
  { s0: A1, s1: A1 + L1, k: 1 / R1 },
  { s0: A1 + L1, s1: 121, k: 0 },
  // подъём по платформам плавно заворачивает налево, к горе с домиком
  { s0: 121, s1: 121 + L2, k: -(Math.PI / 2) / L2 },
  { s0: 121 + L2, s1: 1e4, k: 0 },
]

function adv(x0: number, z0: number, th0: number, k: number, t: number) {
  if (Math.abs(k) < 1e-9) return { x: x0 + Math.sin(th0) * t, z: z0 - Math.cos(th0) * t, th: th0 }
  const th = th0 + k * t
  return { x: x0 + (Math.cos(th0) - Math.cos(th)) / k, z: z0 - (Math.sin(th) - Math.sin(th0)) / k, th }
}

const PIECES: Piece[] = (() => {
  const out: Piece[] = []
  let x = 0
  let z = 0
  let th = 0
  for (const r of RAW) {
    out.push({ ...r, x, z, th })
    if (r.s1 < 1e3) {
      const e = adv(x, z, th, r.k, r.s1 - r.s0)
      x = e.x
      z = e.z
      th = e.th
    }
  }
  // сдвиг так, чтобы в s = 190 ось проходила через (0, -190)
  const last = out[out.length - 1]
  const x190 = last.x
  const z190 = last.z - (GLADE_ANCHOR - last.s0)
  const dx = -x190
  const dz = -GLADE_ANCHOR - z190
  for (const p of out) {
    p.x += dx
    p.z += dz
  }
  return out
})()

const LAST = PIECES.length - 1

function pieceAt(s: number): Piece {
  for (let i = 0; i < LAST; i++) if (s < PIECES[i].s1) return PIECES[i]
  return PIECES[LAST]
}

export function trailPose(s: number): { x: number; z: number; th: number } {
  const p = pieceAt(s)
  return adv(p.x, p.z, p.th, p.k, s - p.s0)
}

export const trailHeading = (s: number) => {
  const p = pieceAt(s)
  return p.th + p.k * (s - p.s0)
}

/** точка мира по (s, lat) */
export function trailAt(s: number, lat: number): { x: number; z: number } {
  const p = trailPose(s)
  return { x: p.x + Math.cos(p.th) * lat, z: p.z + Math.sin(p.th) * lat }
}

/** единичный вектор «вперёд по тропе» в точке s */
export function trailDir(s: number): { x: number; z: number } {
  const th = trailHeading(s)
  return { x: Math.sin(th), z: -Math.cos(th) }
}

const TAU = Math.PI * 2
function wrapPi(a: number) {
  a = (a + Math.PI) % TAU
  if (a < 0) a += TAU
  return a - Math.PI
}

export interface Proj {
  s: number
  lat: number
  d: number
}
const _out: Proj = { s: 0, lat: 0, d: 0 }

/** ближайшая точка оси: s, смещение вправо и расстояние (результат — общий объект, копируйте при необходимости) */
export function trailProject(x: number, z: number, out: Proj = _out): Proj {
  let bestD2 = Infinity
  for (let i = 0; i <= LAST; i++) {
    const p = PIECES[i]
    const len = p.s1 - p.s0
    let t: number
    let px: number
    let pz: number
    let th: number
    if (Math.abs(p.k) < 1e-9) {
      const fx = Math.sin(p.th)
      const fz = -Math.cos(p.th)
      t = (x - p.x) * fx + (z - p.z) * fz
      if (i > 0 && t < 0) t = 0
      if (i < LAST && t > len) t = len
      px = p.x + fx * t
      pz = p.z + fz * t
      th = p.th
    } else {
      const cx = p.x + Math.cos(p.th) / p.k
      const cz = p.z + Math.sin(p.th) / p.k
      const sg = p.k > 0 ? -1 : 1
      const thq = Math.atan2(sg * (z - cz), sg * (x - cx))
      const dth = wrapPi(thq - p.th)
      t = dth / p.k
      if (t < 0) t = 0
      else if (t > len) t = len
      const e = adv(p.x, p.z, p.th, p.k, t)
      px = e.x
      pz = e.z
      th = e.th
    }
    const dx = x - px
    const dz = z - pz
    const d2 = dx * dx + dz * dz
    if (d2 < bestD2) {
      bestD2 = d2
      out.s = p.s0 + t
      out.lat = dx * Math.cos(th) + dz * Math.sin(th)
    }
  }
  out.d = Math.abs(out.lat)
  return out
}

/** расстояние до «конечной» части оси (s ∈ [a, b]) — чтобы рельеф не тянулся в бесконечность */
export function trailDistClamped(x: number, z: number, a = S_BEG, b = 352): number {
  const p = trailProject(x, z)
  if (p.s > b) return Math.hypot(p.d, p.s - b)
  if (p.s < a) return Math.hypot(p.d, a - p.s)
  return p.d
}

/** габариты пути в мире (для рельефа и гор) */
export function trailBounds() {
  let x0 = 1e9
  let x1 = -1e9
  let z0 = 1e9
  let z1 = -1e9
  for (let s = S_BEG; s <= 352; s += 4) {
    const p = trailPose(s)
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    z0 = Math.min(z0, p.z)
    z1 = Math.max(z1, p.z)
  }
  return { x0, x1, z0, z1 }
}
