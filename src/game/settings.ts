// =====================================================================
//  Настройки игрока (localStorage) — отдельно от сохранения прогресса
// =====================================================================

export interface Settings {
  /** громкость музыки, 0..1 */
  music: number
  /** громкость эффектов, 0..1 */
  sfx: number
  /** вибрация (геймпад / телефон) */
  vibration: boolean
  /** чувствительность камеры, 0.5..1.5 */
  camSens: number
}

const KEY = 'lugacom-world-settings'

export const defaultSettings = (): Settings => ({ music: 0.8, sfx: 1, vibration: true, camSens: 1 })

const num = (v: unknown, a: number, b: number, d: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d
}

export function loadSettings(): Settings {
  const d = defaultSettings()
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return d
    const s = JSON.parse(raw) as Partial<Settings>
    return {
      music: num(s.music, 0, 1, d.music),
      sfx: num(s.sfx, 0, 1, d.sfx),
      vibration: s.vibration === undefined ? d.vibration : !!s.vibration,
      camSens: num(s.camSens, 0.5, 1.5, d.camSens),
    }
  } catch {
    return d
  }
}

export function writeSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* хранилище недоступно */
  }
}
