// =====================================================================
//  Сохранение прогресса (localStorage)
// =====================================================================

export interface SaveData {
  v: 1
  /** общий счётчик пакетов данных — валюта для магазинов */
  packets: number
  /** обучающий уровень пройден → при следующих запусках игра начинается на Ярмарке (хаб) */
  tutorialDone: boolean
  /** квест Филина: 0 — не начат, 1 — идёт сбор ключей, 2 — пароль вспомнен, портал открыт */
  quest: 0 | 1 | 2
  /** собранные ключи: бит 0 — башня, бит 1 — крыша, бит 2 — ящик */
  keys: number
  /** торт Филина у Лугакома (пройдена «Тропа Филина») */
  cake: boolean
  /** портал утащил всех жителей в небо (катсцена после тропы Филина уже показана): площадь пуста */
  abducted: boolean
  /** Филин уже рассказал про мегавирус */
  owlTold: boolean
  /** Лугаком уже побывал в Зелёной сети (первый мир, открытый через компьютер на ярмарке) */
  greenNet: boolean
  /** Ёж Кеш уже рассказал про вирусов и лягушку Пинг */
  keshTold: boolean
  /** уведомление «Ящик разбит!» уже показывали (показываем только в самый первый раз) */
  crateHint: boolean
}

const KEY = 'lugacom-world-save'

export const freshSave = (): SaveData => ({ v: 1, packets: 0, tutorialDone: false, quest: 0, keys: 0, cake: false, abducted: false, owlTold: false, greenNet: false, keshTold: false, crateHint: false })

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return freshSave()
    const d = JSON.parse(raw) as Partial<SaveData>
    return {
      v: 1,
      packets: Math.max(0, Math.floor(Number(d.packets) || 0)),
      tutorialDone: !!d.tutorialDone,
      quest: d.quest === 2 ? 2 : d.quest === 1 ? 1 : 0,
      keys: Math.max(0, Math.min(7, Math.floor(Number(d.keys) || 0))),
      cake: !!d.cake,
      abducted: !!d.abducted,
      owlTold: !!d.owlTold,
      greenNet: !!d.greenNet,
      keshTold: !!d.keshTold,
      crateHint: !!d.crateHint,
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
