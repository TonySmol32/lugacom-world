// =====================================================================
//  Геймпад (Gamepad API) + вибрация (геймпад / телефон)
// =====================================================================

export type InputMode = 'keyboard' | 'gamepad' | 'touch'
export type PadStyle = 'xbox' | 'ps'

export interface PadFrame {
  connected: boolean
  /** движение: my > 0 — вперёд */
  mx: number
  my: number
  /** камера (правый стик) */
  cx: number
  cy: number
  /** LB / RB: -1..1 */
  camRot: number
  jumpHeld: boolean
  jumpPressed: boolean
  poundPressed: boolean
  /** RT / L3 удерживается — спринт */
  sprintHeld: boolean
  talkPressed: boolean
  /** Start / Back */
  menuPressed: boolean
  /** A / Start — подтверждение в меню и на финише */
  confirmPressed: boolean
  /** B — «назад» в меню / пропуск катсцены */
  backPressed: boolean
  /** навигация по меню: однократные импульсы (D-pad или левый стик), -1 = влево / вверх, +1 = вправо / вниз */
  navX: number
  navY: number
  /** любое «живое» действие — переключает подсказки на геймпад */
  activity: boolean
}

const EMPTY: PadFrame = {
  connected: false,
  mx: 0,
  my: 0,
  cx: 0,
  cy: 0,
  camRot: 0,
  jumpHeld: false,
  jumpPressed: false,
  poundPressed: false,
  sprintHeld: false,
  talkPressed: false,
  menuPressed: false,
  confirmPressed: false,
  backPressed: false,
  navX: 0,
  navY: 0,
  activity: false,
}

const DEAD = 0.2

function stick(x: number, y: number): [number, number] {
  const m = Math.hypot(x, y)
  if (m < DEAD) return [0, 0]
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m
  return [x * k, y * k]
}

export class PadInput {
  private prev: boolean[] = []
  private prevNav = { x: 0, y: 0 }
  private idx = -1
  style: PadStyle = 'xbox'
  name = ''

  /** текущий подключённый геймпад (свежий снимок) */
  current(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null
    const list = navigator.getGamepads()
    if (this.idx >= 0 && list[this.idx]?.connected) return list[this.idx]
    for (const p of list) if (p?.connected) return p
    return null
  }

  poll(): PadFrame {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return EMPTY
    let gp: Gamepad | null = null
    for (const p of navigator.getGamepads()) {
      if (!p || !p.connected) continue
      if (!gp || (p.mapping === 'standard' && gp.mapping !== 'standard')) gp = p
    }
    if (!gp) {
      this.idx = -1
      this.prev = []
      this.prevNav = { x: 0, y: 0 }
      return EMPTY
    }
    if (gp.index !== this.idx) {
      this.idx = gp.index
      this.name = gp.id
      this.style = /054c|playstation|dualshock|dualsense|wireless controller/i.test(gp.id) ? 'ps' : 'xbox'
    }

    const cur: boolean[] = []
    for (let i = 0; i < 17; i++) cur[i] = !!gp.buttons[i]?.pressed
    const edge = (i: number) => cur[i] && !this.prev[i]
    const ax = (i: number) => gp!.axes[i] ?? 0

    const [lx, ly] = stick(ax(0), ax(1))
    const [rx, ry] = stick(ax(2), ax(3))
    let mx = lx
    let my = -ly
    if (cur[14]) mx -= 1
    if (cur[15]) mx += 1
    if (cur[12]) my += 1
    if (cur[13]) my -= 1

    // направление для меню: D-pad или левый стик с порогом; сообщаем только о смене направления
    const rawX = cur[14] ? -1 : cur[15] ? 1 : ax(0) < -0.6 ? -1 : ax(0) > 0.6 ? 1 : 0
    const rawY = cur[12] ? -1 : cur[13] ? 1 : ax(1) < -0.6 ? -1 : ax(1) > 0.6 ? 1 : 0
    const navX = rawX !== this.prevNav.x ? rawX : 0
    const navY = rawY !== this.prevNav.y ? rawY : 0
    this.prevNav = { x: rawX, y: rawY }

    const f: PadFrame = {
      connected: true,
      mx,
      my,
      cx: rx,
      cy: ry,
      camRot: (cur[5] ? 1 : 0) - (cur[4] ? 1 : 0),
      jumpHeld: cur[0],
      jumpPressed: edge(0),
      // B, LT — удар вниз; RT или нажатие левого стика — спринт
      poundPressed: edge(1) || edge(6),
      sprintHeld: cur[7] || cur[10],
      // X, Y — говорить
      talkPressed: edge(2) || edge(3),
      menuPressed: edge(9) || edge(8),
      confirmPressed: edge(0) || edge(9),
      backPressed: edge(1),
      navX,
      navY,
      activity: false,
    }
    let any = false
    for (let i = 0; i < 17; i++) if (edge(i)) any = true
    f.activity = any || Math.hypot(ax(0), ax(1)) > 0.5 || Math.hypot(ax(2), ax(3)) > 0.5
    this.prev = cur
    return f
  }
}

type Actuator = {
  playEffect?: (type: string, p: { startDelay: number; duration: number; weakMagnitude: number; strongMagnitude: number }) => Promise<unknown>
  pulse?: (value: number, duration: number) => Promise<unknown>
  reset?: () => Promise<unknown>
}

/** Вибрация: геймпад (dual-rumble) или телефон (navigator.vibrate) */
export class Haptics {
  enabled = true
  mode: InputMode = 'keyboard'
  private timers: number[] = []
  constructor(private pad: PadInput) {}

  /** dur — мс; weak — «высокие» частоты (0..1); strong — «низкие» (0..1); phone — мс/паттерн для телефона */
  private fx(dur: number, weak: number, strong: number, phone: number | number[]) {
    if (!this.enabled) return
    if (this.mode === 'gamepad') {
      const gp = this.pad.current() as (Gamepad & { vibrationActuator?: Actuator; hapticActuators?: Actuator[] }) | null
      const act: Actuator | undefined = gp?.vibrationActuator ?? gp?.hapticActuators?.[0]
      if (!act) return
      try {
        if (act.playEffect) {
          act.playEffect('dual-rumble', { startDelay: 0, duration: dur, weakMagnitude: weak, strongMagnitude: strong })?.catch?.(() => {})
        } else if (act.pulse) {
          act.pulse(Math.max(weak, strong), dur)?.catch?.(() => {})
        }
      } catch {
        /* вибрация не поддерживается */
      }
    } else if (this.mode === 'touch') {
      try {
        navigator.vibrate?.(phone)
      } catch {
        /* ignore */
      }
    }
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(window.setTimeout(fn, ms))
  }

  stop() {
    this.timers.forEach((t) => window.clearTimeout(t))
    this.timers = []
    const gp = this.pad.current() as (Gamepad & { vibrationActuator?: Actuator }) | null
    gp?.vibrationActuator?.reset?.()?.catch?.(() => {})
  }

  jump(level: number) {
    if (level >= 2) this.fx(150, 0.55, 0.55, 26)
    else this.fx(60, 0.3, 0.16, 11)
  }
  land(impact: number) {
    const k = Math.max(0, Math.min(1, (impact - 8) / 30))
    this.fx(50 + k * 90, 0.2 + 0.3 * k, 0.15 + 0.6 * k, 12 + k * 20)
  }
  bounce() {
    this.fx(210, 0.85, 0.85, 42)
  }
  pound() {
    this.fx(280, 0.7, 1, [55, 25, 55])
  }
  bit() {
    this.fx(26, 0.5, 0, 6)
  }
  checkpoint() {
    this.fx(110, 0.7, 0.45, 30)
    this.later(170, () => this.fx(230, 0.9, 0.7, 60))
  }
  splash() {
    this.fx(300, 0.5, 0.75, 70)
  }
  talk() {
    this.fx(45, 0.35, 0.1, 10)
  }
  finish() {
    for (let i = 0; i < 6; i++) this.later(i * 340, () => this.fx(170, 0.8, 0.6, 35))
  }
}
