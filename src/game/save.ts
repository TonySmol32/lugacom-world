// =====================================================================
//  Сохранение прогресса (localStorage)
// =====================================================================

export interface SaveData {
  v: 1
  /** общий счётчик пакетов данных — валюта для магазинов */
  packets: number
  /** обучающий уровень пройден → при следующих запусках игра начинается на Ярмарке (хаб) */
  tutorialDone: boolean
}

const KEY = 'lugacom-world-save'

export const freshSave = (): SaveData => ({ v: 1, packets: 0, tutorialDone: false })

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return freshSave()
    const d = JSON.parse(raw) as Partial<SaveData>
    return {
      v: 1,
      packets: Math.max(0, Math.floor(Number(d.packets) || 0)),
      tutorialDone: !!d.tutorialDone,
    }
  } catch {
    return freshSave()
  }
}

export function writeSave(s: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* хранилище недоступно — играем без сохранения */
  }
}

export function resetSave(): SaveData {
  const s = freshSave()
  writeSave(s)
  return s
}
