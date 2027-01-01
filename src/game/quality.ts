// =====================================================================
//  Уровни качества графики. Определяются автоматически по устройству
//  (телефон / слабое железо / программный рендер → «низкое»), а дальше
//  игра сама подстраивает разрешение под реальный FPS (см. Game.trackPerf).
//  Принудительно: ?q=low|medium|high или localStorage['lugacom-world-quality'].
// =====================================================================

export type Tier = 'low' | 'medium' | 'high'
export type QualityPref = 'auto' | Tier

export interface Quality {
  tier: Tier
  antialias: boolean
  /** максимальный pixelRatio канваса */
  maxDpr: number
  /** на сколько можно уменьшать разрешение при просадках FPS (доля от базового) */
  minScale: number
  shadows: boolean
  shadowSize: number
  /** половина стороны области, покрытой тенью вокруг героя, м */
  shadowArea: number
  aniso: number
  mobile: boolean
}

const KEY = 'lugacom-world-quality'

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  const touchMac = /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1 // iPad в режиме «компьютер»
  return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || touchMac || (coarse && Math.min(screen.width, screen.height) < 900)
}

export function readPref(): QualityPref {
  try {
    const u = new URLSearchParams(location.search).get('q')
    if (u === 'low' || u === 'medium' || u === 'high') return u
    const s = localStorage.getItem(KEY)
    if (s === 'low' || s === 'medium' || s === 'high') return s
  } catch {
    /* хранилище недоступно */
  }
  return 'auto'
}

export function writePref(p: QualityPref) {
  try {
    if (p === 'auto') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, p)
  } catch {
    /* хранилище недоступно */
  }
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i
const WEAK_GPU = /mali-4|mali-t[0-9]|mali-g[1-5]\d?\b|adreno \(tm\) [2-5]\d\d\b|adreno [2-5]\d\d\b|powervr|videocore|vivante|intel.*(hd graphics|uhd graphics) ?[0-5]\d\d\b|intel\(r\) (hd|uhd) graphics( family)?$/i

export function buildQuality(tier: Tier, mobile: boolean): Quality {
  switch (tier) {
    case 'low':
      return { tier, mobile, antialias: false, maxDpr: 1, minScale: 0.6, shadows: true, shadowSize: 512, shadowArea: 16, aniso: 1 }
    case 'medium':
      return { tier, mobile, antialias: !mobile, maxDpr: 1.5, minScale: 0.6, shadows: true, shadowSize: 1024, shadowArea: 22, aniso: 2 }
    default:
      return { tier, mobile, antialias: true, maxDpr: 2, minScale: 0.65, shadows: true, shadowSize: 2048, shadowArea: 26, aniso: 4 }
  }
}

/** Первичная оценка (до создания WebGL-контекста) */
export function detectTier(): { tier: Tier; mobile: boolean } {
  const pref = readPref()
  const mobile = isMobileDevice()
  if (pref !== 'auto') return { tier: pref, mobile }
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = nav.hardwareConcurrency || 4
  const mem = nav.deviceMemory ?? (mobile ? 3 : 8)
  let tier: Tier
  if (mobile) tier = mem <= 3 || cores <= 4 ? 'low' : 'medium'
  else tier = cores <= 2 || mem <= 2 ? 'medium' : 'high'
  return { tier, mobile }
}

/** Уточнение по названию видеокарты (после создания контекста) */
export function refineTier(tier: Tier, gpu: string, auto: boolean): Tier {
  if (!auto) return tier
  if (SOFTWARE.test(gpu)) return 'low'
  if (WEAK_GPU.test(gpu)) return tier === 'high' ? 'medium' : 'low'
  return tier
}

/** Текущие настройки — модуль-синглтон, чтобы генераторы текстур знали анизотропию */
const first = detectTier()
export const Q: Quality = buildQuality(first.tier, first.mobile)
export const qualityIsAuto = () => readPref() === 'auto'

export function applyTier(tier: Tier) {
  Object.assign(Q, buildQuality(tier, Q.mobile))
}
