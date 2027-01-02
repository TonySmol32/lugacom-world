import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Game, type DialogState, type MarkerState, type ObjectiveState, type ProgressState, type PromptState, type QuestState } from './game/Game'
import { MUSIC_BASE } from './game/audio'
import type { InputMode, PadStyle } from './game/input'
import { loadSettings, writeSettings, type Settings } from './game/settings'
import { CutsceneOverlay, BAR } from './ui/CutsceneOverlay'
import { exitFullscreen, isTouchDevice, useFullscreen } from './ui/fullscreen'
import { MainMenu } from './ui/MainMenu'
import type { NavDir } from './ui/nav'
import { PacketCounter } from './ui/PacketCounter'
import { WorldSelect } from './ui/WorldSelect'
import type { WorldId } from './game/worlds'

function VibeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-5 w-5 ${off ? 'opacity-60' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="8" y="3.5" width="8" height="17" rx="2" />
      <path d="M4 8v8M20 8v8" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  )
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 11.5 12 4l8.5 7.5" />
      <path d="M6 10v9.5h4.5V14h3v5.5H18V10" />
    </svg>
  )
}

function FullscreenIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {active ? (
        <>
          <path d="M9 4v5H4" />
          <path d="M15 4v5h5" />
          <path d="M9 20v-5H4" />
          <path d="M15 20v-5h5" />
        </>
      ) : (
        <>
          <path d="M4 9V4h5" />
          <path d="M20 9V4h-5" />
          <path d="M4 15v5h5" />
          <path d="M20 15v5h-5" />
        </>
      )}
    </svg>
  )
}

/** Синее сердечко — жизнь Лугакома */
function Heart({ full, shake }: { full: boolean; shake: boolean }) {
  return (
    <svg viewBox="0 0 32 30" className={`h-9 w-9 sm:h-11 sm:w-11 ${shake ? 'anim-heart' : ''} ${full ? 'drop-shadow-[0_0_6px_rgba(80,170,255,0.9)]' : ''}`} fill="none" strokeLinejoin="round">
      <path
        d="M16 28C5 20 2 14.5 2 9.6 2 5.6 5 3 8.6 3c3 0 5.5 1.7 7.4 4.6C17.9 4.7 20.4 3 23.4 3 27 3 30 5.6 30 9.6 30 14.5 27 20 16 28Z"
        fill={full ? '#2f8bff' : '#1d1458'}
        fillOpacity={full ? 1 : 0.55}
        stroke={full ? '#ffffff' : '#8b86c9'}
        strokeWidth="2.6"
      />
      {full && <path d="M8 9.5c0-1.8 1.3-3 3-3" stroke="#bfe0ff" strokeWidth="2.4" strokeLinecap="round" />}
    </svg>
  )
}

/** Золотой ключ квеста: яркий, если уже найден, и тусклый, если ещё нет */
function KeyIcon({ got }: { got: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-5 w-5 sm:h-6 sm:w-6 ${got ? 'drop-shadow-[0_0_4px_rgba(255,216,74,0.9)]' : 'opacity-35'}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="4.6" fill={got ? '#ffd84a' : '#ffffff'} stroke="#7a4a00" strokeWidth="1.6" />
      <circle cx="8" cy="8" r="1.7" fill="#2b2090" />
      <path d="M11.5 11.5 20 20M16.4 16.4l2.6-2.6M13.8 13.8l2-2" stroke={got ? '#ffd84a' : '#ffffff'} strokeWidth="3" />
      <path d="M11.5 11.5 20 20" stroke="#7a4a00" strokeWidth="0.9" />
    </svg>
  )
}

/** Мини-хранилище: часто меняющиеся данные (маркер цели, текст диалога) обновляют только свой компонент, а не всё приложение */
class Store<T> {
  private v: T
  private subs = new Set<() => void>()
  constructor(init: T) {
    this.v = init
  }
  set = (v: T) => {
    this.v = v
    this.subs.forEach((f) => f())
  }
  get = () => this.v
  subscribe = (f: () => void) => {
    this.subs.add(f)
    return () => {
      this.subs.delete(f)
    }
  }
}

/** Маркер цели: над целью — плашка со стрелкой вниз, если цель за краем экрана — стрелка у края, указывающая направление */
const GoalMarker = memo(function GoalMarker({ m }: { m: MarkerState }) {
  return (
    <div className="pointer-events-none absolute left-0 top-0 z-[19] will-change-transform" style={{ transform: `translate3d(${m.x}px, ${m.y}px, 0) translate(-50%, -50%)` }} aria-hidden>
      {m.onScreen ? (
        <div className="anim-marker flex flex-col items-center">
          <div className="flex items-center gap-2 whitespace-nowrap rounded-full border-4 border-[#1d1458] bg-[#ffd93b] px-3 py-0.5 text-sm text-[#2b2090] shadow-xl sm:text-base">
            <span className="text-lg leading-none">❗</span>
            {m.label}
            <span className="text-xs opacity-70">{m.dist} м</span>
          </div>
          <div className="-mt-1 h-0 w-0 border-x-[10px] border-t-[14px] border-x-transparent border-t-[#ffd93b] drop-shadow-lg" />
        </div>
      ) : (
        <div className="flex flex-col items-center">
          <div
            className="anim-marker flex h-12 w-12 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#ffd93b] text-2xl text-[#2b2090] shadow-xl"
            style={{ transform: `rotate(${m.angle}deg)` }}
          >
            ➤
          </div>
          <div className="mt-0.5 whitespace-nowrap rounded-full bg-[#1d1458]/85 px-2 text-xs text-[#ffd93b]">
            {m.label} · {m.dist} м
          </div>
        </div>
      )}
    </div>
  )
})

function MarkerLayer({ store }: { store: Store<MarkerState | null> }) {
  const m = useSyncExternalStore(store.subscribe, store.get)
  return m ? <GoalMarker m={m} /> : null
}

function DialogView({ store, cutscene, touch, pad, L, onAdvance }: { store: Store<DialogState | null>; cutscene: boolean; touch: boolean; pad: boolean; L: { a: string; x: string }; onAdvance: () => void }) {
  const dialog = useSyncExternalStore(store.subscribe, store.get)
  if (!dialog) return null
  return (
    <div
      className="anim-pop absolute left-1/2 z-[27] w-[min(94vw,820px)] -translate-x-1/2 cursor-pointer"
      style={{
        transform: 'translateX(-50%)',
        bottom: cutscene ? `calc(${BAR} + 10px)` : 'max(10px, calc(env(safe-area-inset-bottom) + 6px))',
      }}
      onClick={onAdvance}
    >
      <div
        className="relative z-10 mb-[-14px] ml-6 inline-block rounded-full border-4 border-white px-4 py-0.5 text-[#1d1458] shadow-lg"
        style={{ background: dialog.color, fontSize: 'clamp(14px, min(4.2vw, 4.4vh), 22px)' }}
      >
        {dialog.species} {dialog.name}
      </div>
      <div className="relative rounded-[28px] border-[5px] border-white bg-[#120c46]/95 px-5 pb-4 pt-6 shadow-2xl">
        <p className="min-h-[3.6em] font-extrabold leading-snug text-white" style={{ fontSize: 'clamp(15px, min(4.4vw, 4.8vh), 26px)' }}>
          {dialog.shown}
          <span className="invisible">{dialog.full.slice(dialog.shown.length)}</span>
        </p>
        {!dialog.auto && (
          <div className="mt-1 flex items-center justify-between text-sm text-white/60">
            <span>
              {dialog.page} / {dialog.pages}
            </span>
            <span className={`text-[#ffd93b] ${dialog.done ? 'anim-blink' : 'opacity-40'}`}>
              {touch ? 'коснись' : pad ? `${L.a} / ${L.x}` : 'E / Пробел'} ▼
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- сенсорное управление */
const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const UNIT = 'clamp(52px, min(14vw, 20vh), 96px)'

/** Плавающий джойстик: появляется там, где коснулись левой половины экрана */
function Joystick({ game }: { game: Game }) {
  const zone = useRef<HTMLDivElement>(null)
  const pid = useRef<number | null>(null)
  const origin = useRef({ x: 0, y: 0, R: 50 })
  const [st, setSt] = useState<{ ox: number; oy: number; dx: number; dy: number; R: number } | null>(null)
  const [idleR, setIdleR] = useState(50)

  useEffect(() => {
    const f = () => setIdleR(Math.round(clampN(Math.min(window.innerWidth, window.innerHeight) * 0.14, 38, 66)))
    f()
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])

  const move = (e: React.PointerEvent) => {
    const rect = zone.current!.getBoundingClientRect()
    const { x, y, R } = origin.current
    let dx = e.clientX - rect.left - x
    let dy = e.clientY - rect.top - y
    const d = Math.hypot(dx, dy)
    if (d > R) {
      dx = (dx / d) * R
      dy = (dy / d) * R
    }
    setSt({ ox: x, oy: y, dx, dy, R })
    let nx = dx / R
    let ny = -dy / R
    const m = Math.hypot(nx, ny)
    if (m < 0.12) {
      nx = 0
      ny = 0
    } else if (m > 0.85) {
      nx /= m
      ny /= m
    }
    game.setStick(nx, ny)
  }
  const end = (e: React.PointerEvent) => {
    if (pid.current !== e.pointerId) return
    pid.current = null
    setSt(null)
    game.setStick(0, 0)
  }

  return (
    <div
      ref={zone}
      className="absolute bottom-0 left-0 z-10"
      style={{ width: '52%', height: '72%', touchAction: 'none' }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (pid.current !== null) return
        pid.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        const rect = e.currentTarget.getBoundingClientRect()
        const R = idleR
        origin.current = {
          x: clampN(e.clientX - rect.left, R + 10, rect.width - R - 10),
          y: clampN(e.clientY - rect.top, R + 10, rect.height - R - 10),
          R,
        }
        move(e)
      }}
      onPointerMove={(e) => pid.current === e.pointerId && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      {/* подсказка, где джойстик */}
      {!st && (
        <div
          className="pointer-events-none absolute rounded-full border-4 border-white/35 bg-white/10"
          style={{
            width: idleR * 2,
            height: idleR * 2,
            left: 'max(16px, calc(env(safe-area-inset-left) + 12px))',
            bottom: 'max(16px, calc(env(safe-area-inset-bottom) + 12px))',
          }}
        >
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white/60 bg-white/25"
            style={{ width: idleR * 0.95, height: idleR * 0.95 }}
          />
        </div>
      )}
      {st && (
        <div
          className="pointer-events-none absolute rounded-full border-4 border-white/60 bg-white/15"
          style={{ width: st.R * 2, height: st.R * 2, left: st.ox - st.R, top: st.oy - st.R }}
        >
          <div
            className="absolute left-1/2 top-1/2 rounded-full border-4 border-white bg-white/65 shadow-lg"
            style={{
              width: st.R * 0.95,
              height: st.R * 0.95,
              transform: `translate(calc(-50% + ${st.dx}px), calc(-50% + ${st.dy}px))`,
            }}
          />
        </div>
      )}
    </div>
  )
}

function ActionBtn({
  label,
  sub,
  color,
  size,
  style,
  highlight,
  onDown,
  onUp,
}: {
  label: string
  sub?: string
  color: string
  size: number
  style: React.CSSProperties
  highlight?: boolean
  onDown: () => void
  onUp?: () => void
}) {
  return (
    <button
      className={`game-font absolute flex flex-col items-center justify-center rounded-full border-4 border-white/85 leading-none text-white shadow-xl transition-transform active:scale-90 ${highlight ? 'anim-pulse' : ''}`}
      style={{
        background: color,
        width: `calc(${UNIT} * ${size})`,
        height: `calc(${UNIT} * ${size})`,
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        ...style,
      }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          /* захват указателя недоступен — кнопка всё равно сработает */
        }
        onDown()
      }}
      onPointerUp={() => onUp?.()}
      onPointerCancel={() => onUp?.()}
      onLostPointerCapture={() => onUp?.()}
    >
      <span style={{ fontSize: `calc(${UNIT} * ${size * 0.42})` }}>{label}</span>
      {sub && (
        <span className="mt-0.5 text-white/90" style={{ fontSize: `calc(${UNIT} * ${size * 0.17})` }}>
          {sub}
        </span>
      )}
    </button>
  )
}

/** Кнопка спринта: короткое касание — включить/выключить, удержание — бежать, пока держишь */
function SprintBtn({ game, style }: { game: Game; style: React.CSSProperties }) {
  const [on, setOn] = useState(false)
  const downAt = useRef(0)
  const wasOn = useRef(false)
  const set = (v: boolean) => {
    setOn(v)
    game.setSprint(v)
  }
  useEffect(() => () => game.setSprint(false), [game])
  return (
    <ActionBtn
      label="»"
      sub="СПРИНТ"
      color={on ? 'linear-gradient(180deg,#fde047,#f59e0b)' : 'linear-gradient(180deg,#a78bfa,#6d28d9)'}
      size={1.0}
      highlight={on}
      style={style}
      onDown={() => {
        downAt.current = performance.now()
        wasOn.current = on
        if (!on) set(true)
        else set(false)
      }}
      onUp={() => {
        // долгое удержание: бежим, пока палец на кнопке
        if (downAt.current && !wasOn.current && performance.now() - downAt.current > 380) set(false)
        downAt.current = 0
      }}
    />
  )
}

function TouchControls({ game, prompt }: { game: Game; prompt: PromptState | null }) {
  const canTalk = !!prompt
  const use = prompt?.kind === 'use'
  return (
    <>
      <Joystick game={game} />
      <div
        className="pointer-events-none absolute bottom-0 right-0 z-10"
        style={{
          width: `calc(${UNIT} * 3.1)`,
          height: `calc(${UNIT} * 3)`,
          marginRight: 'max(10px, calc(env(safe-area-inset-right) + 6px))',
          marginBottom: 'max(14px, calc(env(safe-area-inset-bottom) + 10px))',
        }}
      >
        <div className="pointer-events-auto">
          <ActionBtn
            label="⤒"
            sub="ПРЫЖОК"
            color="linear-gradient(180deg,#4ade80,#16a34a)"
            size={1.5}
            style={{ right: 0, bottom: 0 }}
            onDown={() => game.setJump(true)}
            onUp={() => game.setJump(false)}
          />
          <ActionBtn
            label="⤓"
            sub="УДАР"
            color="linear-gradient(180deg,#fb923c,#ea580c)"
            size={1.05}
            style={{ right: `calc(${UNIT} * 1.75)`, bottom: `calc(${UNIT} * 0.1)` }}
            onDown={() => game.pound()}
          />
          <SprintBtn game={game} style={{ right: `calc(${UNIT} * 1.62)`, bottom: `calc(${UNIT} * 1.42)` }} />
          <ActionBtn
            label={use ? '💻' : '💬'}
            sub={use ? 'ВКЛЮЧИТЬ' : 'ГОВОРИТЬ'}
            color="linear-gradient(180deg,#60a5fa,#2563eb)"
            size={1.1}
            highlight={canTalk}
            style={{ right: `calc(${UNIT} * 0.2)`, bottom: `calc(${UNIT} * 1.7)`, opacity: canTalk ? 1 : 0.6 }}
            onDown={() => game.interact()}
          />
        </div>
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- приложение */
export default function App() {
  const mountRef = useRef<HTMLDivElement>(null)
  const gameRef = useRef<Game | null>(null)
  const [game, setGame] = useState<Game | null>(null)
  const [started, setStarted] = useState(false)
  const [dialog, setDialog] = useState(false)
  const dialogStore = useRef(new Store<DialogState | null>(null)).current
  const markerStore = useRef(new Store<MarkerState | null>(null)).current
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [progress, setProgress] = useState<ProgressState>({ bits: 0, total: 0, pct: 0, packets: 0, level: 'forest', levelName: 'Лес Интернета' })
  const [toast, setToast] = useState<{ msg: string; id: number } | null>(null)
  const [quest, setQuest] = useState<QuestState | null>(null)
  const [hearts, setHearts] = useState<{ hp: number; max: number } | null>(null)
  const [heartShake, setHeartShake] = useState(0)
  const [objective, setObjective] = useState<ObjectiveState | null>(null)
  const [hitFlash, setHitFlash] = useState(0)
  const lastHp = useRef(3)
  const [fade, setFade] = useState({ alpha: 0, ms: 0 })
  const [curtain, setCurtain] = useState({ alpha: 0, ms: 0 })
  const [cutscene, setCutscene] = useState(false)
  const [card, setCard] = useState<{ title: string; sub: string; id: number } | null>(null)
  const [muted, setMuted] = useState(false)
  const [inputMode, setInputMode] = useState<InputMode>(() => (isTouchDevice() ? 'touch' : 'keyboard'))
  const [padStyle, setPadStyle] = useState<PadStyle>('xbox')
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [, setMenuTick] = useState(0)
  const [side, setSide] = useState(() => window.innerWidth > window.innerHeight && window.innerWidth >= 520)
  const touch = inputMode === 'touch'
  const pad = inputMode === 'gamepad'
  const L = padStyle === 'ps' ? { a: '✕', b: '○', x: '□', start: 'Options' } : { a: 'A', b: 'B', x: 'X', start: 'Start' }
  const [pulse, setPulse] = useState(0)
  const [locked, setLocked] = useState(false)
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth)
  const [rotateHintOff, setRotateHintOff] = useState(false)
  const fs = useFullscreen()
  const toastTimer = useRef<number | null>(null)
  const cardTimer = useRef<number | null>(null)
  const lastPackets = useRef(-1)
  const navRef = useRef<((d: NavDir) => void) | null>(null)
  const worldNavRef = useRef<((d: NavDir) => void) | null>(null)
  const [worldOpen, setWorldOpen] = useState(false)
  const busy = useRef(false)
  const settingsRef = useRef(settings)

  useEffect(() => {
    if (!mountRef.current) return
    const g = new Game(mountRef.current, {
      onDialog: (d) => {
        dialogStore.set(d)
        setDialog(!!d)
      },
      onPrompt: setPrompt,
      onQuest: setQuest,
      onHearts: (h) => {
        setHearts(h)
        if (h && h.hp < lastHp.current) setHeartShake(Date.now())
        lastHp.current = h ? h.hp : 3
      },
      onObjective: setObjective,
      onDamage: () => setHitFlash(Date.now()),
      onMarker: markerStore.set,
      onProgress: (p) => {
        setProgress(p)
        if (lastPackets.current >= 0 && p.packets > lastPackets.current) setPulse((x) => x + 1)
        lastPackets.current = p.packets
      },
      onFade: (alpha, ms) => setFade({ alpha, ms }),
      onCurtain: (alpha, ms) => setCurtain({ alpha, ms }),
      onCutscene: setCutscene,
      onLevelTitle: (title, sub) => {
        setCard({ title, sub, id: Date.now() })
        if (cardTimer.current) window.clearTimeout(cardTimer.current)
        cardTimer.current = window.setTimeout(() => setCard(null), 3600)
      },
      onLock: setLocked,
      onExit: () => {
        busy.current = false
        setStarted(false)
        dialogStore.set(null)
        setDialog(false)
        setPrompt(null)
        setToast(null)
        setCard(null)
        setCutscene(false)
        setHearts(null)
        setObjective(null)
        markerStore.set(null)
        setCurtain({ alpha: 0, ms: 0 })
        setMenuTick((t) => t + 1)
      },
      onInputMode: (m, st) => {
        setInputMode(m)
        setPadStyle(st)
      },
      // окно «Выбор мира» (компьютер на ярмарке) забирает команды геймпада себе, пока открыто
      onMenuNav: (n) => (worldNavRef.current ?? navRef.current)?.(n),
      onWorldSelect: (open) => {
        if (!open) worldNavRef.current = null
        setWorldOpen(open)
      },
      onToast: (msg, ms = 3000) => {
        setToast({ msg, id: Date.now() })
        if (toastTimer.current) window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => setToast(null), ms)
      },
    })
    gameRef.current = g
    g.applySettings(settingsRef.current)
    setGame(g)
    return () => {
      g.dispose()
      gameRef.current = null
      setGame(null)
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (cardTimer.current) window.clearTimeout(cardTimer.current)
    }
  }, [dialogStore, markerStore])

  // поворот экрана / раскладка меню
  useEffect(() => {
    const r = () => {
      setPortrait(window.innerHeight > window.innerWidth)
      setSide(window.innerWidth > window.innerHeight && window.innerWidth >= 520)
    }
    window.addEventListener('resize', r)
    window.addEventListener('orientationchange', r)
    return () => {
      window.removeEventListener('resize', r)
      window.removeEventListener('orientationchange', r)
    }
  }, [])

  // в меню сцена сдвигается: персонаж виден рядом с кнопками, а не прячется за ними
  useEffect(() => {
    game?.setMenuLayout(side ? 0.2 : 0, side ? 0 : 0.13)
  }, [game, side])

  // запрет жестов браузера (масштаб, прокрутка, долгое нажатие) во время игры
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault()
    document.addEventListener('gesturestart', stop)
    document.addEventListener('gesturechange', stop)
    document.addEventListener('dblclick', stop)
    return () => {
      document.removeEventListener('gesturestart', stop)
      document.removeEventListener('gesturechange', stop)
      document.removeEventListener('dblclick', stop)
    }
  }, [])

  /** «НОВАЯ ИГРА»: плавное затемнение → катсцена */
  const startNew = useCallback(() => {
    const g = gameRef.current
    if (!g || busy.current) return
    busy.current = true
    setCurtain({ alpha: 1, ms: 380 })
    window.setTimeout(() => {
      g.newGame()
      setStarted(true)
    }, 420)
  }, [])

  /** «ПРОДОЛЖИТЬ» */
  const continueGame = useCallback(() => {
    const g = gameRef.current
    if (!g || busy.current || !g.canContinue) return
    g.continueGame()
    setStarted(true)
  }, [])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...patch }
    settingsRef.current = next
    setSettings(next)
    writeSettings(next)
    const g = gameRef.current
    if (!g) return
    g.applySettings(next)
    // небольшой звуковой отклик, чтобы было слышно, что изменилось
    if (patch.music !== undefined || patch.sfx !== undefined) {
      g.audio.init()
      if (patch.sfx !== undefined) g.audio.bit()
    }
  }, [])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        setMuted((m) => {
          gameRef.current?.setMuted(!m)
          return !m
        })
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const toggleMute = () => {
    setMuted((m) => {
      gameRef.current?.setMuted(!m)
      return !m
    })
  }

  const vibe = settings.vibration
  // на ярмарке и в Зелёной сети нет полосы прогресса — это хабы / глобальная локация
  const inFair = progress.level === 'fair'
  const inGreen = progress.level === 'greennet'
  const hudBtn =
    'game-font flex h-11 w-11 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 text-xl text-white shadow-lg hover:brightness-125 active:scale-90'
  const key = 'text-[#ffd93b]'
  const canContinue = !!game?.canContinue

  return (
    <div className="game-font fixed inset-0 overflow-hidden text-white" style={{ touchAction: 'none' }}>
      <div ref={mountRef} className="absolute inset-0" />

      {/* ---------- кнопки в углу: полный экран + звук ---------- */}
      <div
        className="absolute z-20 flex gap-2"
        style={{
          right: 'max(12px, calc(env(safe-area-inset-right) + 8px))',
          top: 'max(12px, calc(env(safe-area-inset-top) + 8px))',
        }}
      >
        {fs.supported && (
          <button onClick={fs.toggle} className={hudBtn} title={fs.active ? 'Выйти из полного экрана' : 'На весь экран'} aria-label="На весь экран">
            <FullscreenIcon active={fs.active} />
          </button>
        )}
        {started && (
          <button onClick={toggleMute} className={hudBtn} title="Звук (M)" aria-label="Звук">
            <span className={muted ? 'line-through opacity-70' : ''}>♪</span>
          </button>
        )}
        {started && (touch || pad) && (
          <button onClick={() => updateSettings({ vibration: !vibe })} className={hudBtn} title={vibe ? 'Вибрация: вкл' : 'Вибрация: выкл'} aria-label="Вибрация">
            <VibeIcon off={!vibe} />
          </button>
        )}
        {started && (
          <button onClick={() => gameRef.current?.exitToMenu()} className={hudBtn} title="В главное меню (Esc)" aria-label="В главное меню">
            <HomeIcon />
          </button>
        )}
      </div>

      {/* ---------- ГЛАВНОЕ МЕНЮ ---------- */}
      {!started && (
        <MainMenu
          side={side}
          canContinue={canContinue}
          continueName={game?.levelName ?? ''}
          packets={game?.packetsTotal ?? 0}
          hasProgress={canContinue}
          settings={settings}
          onSettings={updateSettings}
          onNewGame={startNew}
          onContinue={continueGame}
          onWipe={() => {
            gameRef.current?.wipeProgress()
            setMenuTick((t) => t + 1)
          }}
          onBye={(open) => {
            const g = gameRef.current
            if (open) {
              g?.audio.setMusicLevel(0)
              void exitFullscreen()
            } else g?.audio.setMusicLevel(MUSIC_BASE)
          }}
          inputMode={inputMode}
          padStyle={padStyle}
          fs={fs}
          navRef={navRef}
        />
      )}

      {/* ---------- HUD ---------- */}
      {started && (
        <>
          {!cutscene && (
            <div
              className="pointer-events-none absolute z-20"
              style={{
                left: 'max(12px, calc(env(safe-area-inset-left) + 8px))',
                top: 'max(12px, calc(env(safe-area-inset-top) + 8px))',
              }}
            >
              <PacketCounter value={progress.packets} pulse={pulse} />
              <div className="mt-2 w-[150px] sm:w-[240px]">
                <div className="flex items-center justify-between text-xs text-white/90 outlined">
                  <span>{progress.levelName}</span>
                  {!inFair && !inGreen && <span>{progress.pct}%</span>}
                </div>
                {!inFair && !inGreen ? (
                  <div className="mt-0.5 h-3 overflow-hidden rounded-full border-[3px] border-[#1d1458] bg-black/35">
                    <div className="h-full rounded-full bg-gradient-to-r from-[#1d4be8] to-[#19d6a0] transition-[width] duration-300" style={{ width: `${progress.pct}%` }} />
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] text-[#ffe14a] outlined">
                    {inGreen ? 'глобальная локация — скоро здесь первый большой уровень' : progress.empty ? 'площадь опустела… где все?' : 'лавки закрыты — скоро открытие'}
                  </div>
                )}
              </div>
              {objective && (
                <div className="mt-2 w-[180px] rounded-2xl border-[3px] border-[#1d1458] bg-[#2b2090]/85 px-3 py-1.5 shadow-lg sm:w-[290px]" key={`o${objective.title}`}>
                  <div className="text-[10px] tracking-[0.22em] text-[#ffe14a]">ЗАДАНИЕ</div>
                  <div className="text-[13px] leading-tight sm:text-base">{objective.title}</div>
                  {objective.count && (
                    <div className="mt-1 flex items-center gap-1.5">
                      {Array.from({ length: objective.count.of }).map((_, i) => (
                        <span key={i} className={`flex h-5 w-5 items-center justify-center rounded-full border-2 text-[11px] ${i < objective.count!.n ? 'border-white bg-[#9b3fe0] text-white' : 'border-white/40 bg-black/25 text-white/40'}`}>
                          {i < objective.count!.n ? '✓' : '●'}
                        </span>
                      ))}
                      <span className="ml-1 text-xs text-white/80">
                        {objective.count.n} / {objective.count.of}
                      </span>
                    </div>
                  )}
                  <div className="mt-0.5 hidden text-[10px] leading-tight text-white/70 sm:block sm:text-[11px]">{objective.hint}</div>
                </div>
              )}
              {quest && (
                <div className="mt-2 w-[168px] rounded-2xl border-[3px] border-[#1d1458] bg-[#2b2090]/85 px-3 py-1.5 shadow-lg sm:w-[270px]" key={`q${quest.stage}`}>
                  <div className="text-[10px] tracking-[0.22em] text-[#ffe14a]">ЗАДАНИЕ ФИЛИНА</div>
                  <div className="text-[13px] leading-tight sm:text-base">{quest.title}</div>
                  {quest.stage === 1 && (
                    <div className="mt-1 flex items-center gap-2">
                      {quest.keys.map((got, i) => (
                        <span key={i} className="flex items-center" title={got ? 'Ключ найден' : 'Ключ ещё не найден'}>
                          <KeyIcon got={got} />
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={`mt-0.5 text-[10px] leading-tight text-white/70 sm:text-[11px] ${quest.stage === 1 ? 'hidden sm:block' : ''}`}>{quest.hint}</div>
                </div>
              )}
            </div>
          )}

          {hearts && !cutscene && (
            <div
              className="pointer-events-none absolute left-1/2 z-20 flex gap-1.5 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/75 px-3 py-1 shadow-lg"
              style={{ top: 'max(12px, calc(env(safe-area-inset-top) + 8px))', transform: 'translateX(-50%)' }}
            >
              {Array.from({ length: hearts.max }).map((_, i) => (
                <Heart key={i} full={i < hearts.hp} shake={heartShake > 0 && i === hearts.hp} />
              ))}
            </div>
          )}

          {!touch && !dialog && !cutscene && !worldOpen && (
            <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-2xl bg-black/35 px-4 py-2 text-[13px] leading-relaxed text-white/90 md:block">
              {pad ? (
                <>
                  <b className={key}>Левый стик</b> — бег &nbsp;·&nbsp; <b className={key}>{padStyle === 'ps' ? 'R2' : 'RT'} / {padStyle === 'ps' ? 'L3' : 'LS'}</b> — спринт &nbsp;·&nbsp;{' '}
                  <b className={key}>{L.a}</b> — прыжок (жми подряд — двойной прыжок с сальто!)
                  <br />
                  <b className={key}>{L.b}</b> — удар: на земле вращение, в прыжке — удар вниз (оба разбивают ящики!) &nbsp;·&nbsp; <b className={key}>{L.x}</b> — говорить / включить &nbsp;·&nbsp;{' '}
                  <b className={key}>Правый стик</b> / <b className={key}>LB RB</b> — камера
                  <br />
                  <b className={key}>{L.start}</b> — выйти в главное меню
                </>
              ) : (
                <>
                  <b className={key}>WASD</b> / стрелки — бег &nbsp;·&nbsp; <b className={key}>Shift</b> — спринт (держи) &nbsp;·&nbsp; <b className={key}>Пробел</b> — прыжок (жми подряд — двойной прыжок с сальто!)
                  <br />
                  <b className={key}>X</b> / <b className={key}>C</b> — удар: на земле вращение, в прыжке — удар вниз (оба разбивают ящики!) &nbsp;·&nbsp; <b className={key}>E</b> — говорить / включить &nbsp;·&nbsp;{' '}
                  <b className={key}>Мышь</b> / <b className={key}>Q R</b> — камера (без нажатия) &nbsp;·&nbsp; <b className={key}>M</b> — звук
                  <br />
                  <b className={key}>Esc</b> — выйти в главное меню
                  {!locked && <> &nbsp;·&nbsp; кликни по игре — курсор захватится, и камера будет крутиться мышью</>}
                </>
              )}
            </div>
          )}

          {touch && portrait && !rotateHintOff && !dialog && !cutscene && (
            <button
              onClick={() => setRotateHintOff(true)}
              className="anim-pop absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/90 px-4 py-1.5 text-sm shadow-lg"
              style={{ top: 'calc(max(12px, env(safe-area-inset-top)) + 110px)', transform: 'translateX(-50%)' }}
            >
              <span className="text-lg">↻</span> Поверни телефон — так удобнее ✕
            </button>
          )}

          {toast && (
            <div
              key={`toast-${toast.id}`}
              className="anim-toast pointer-events-none absolute left-1/2 top-20 z-20 w-[min(92vw,640px)] -translate-x-1/2 rounded-3xl border-4 border-[#1d1458] bg-[#2b2090]/90 px-4 py-2 text-center text-base shadow-xl sm:top-6 sm:px-5 sm:py-3 sm:text-xl"
              style={{ transform: 'translateX(-50%)' }}
            >
              {toast.msg}
            </div>
          )}

          {card && (
            <div key={`card-${card.id}`} className="anim-card pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center px-4 text-center" style={{ top: cutscene ? '16%' : '24%' }}>
              <div className="game-font mb-1 text-xs tracking-[0.3em] text-white/90 outlined sm:text-base">УРОВЕНЬ</div>
              <div className="title-main leading-none" style={{ fontSize: 'clamp(30px, min(10vw, 12vh), 84px)' }}>
                {card.title.toUpperCase()}
              </div>
              <div className="game-font mt-2 text-base text-[#9ff3ff] outlined sm:text-2xl">{card.sub}</div>
            </div>
          )}

          {!dialog && !cutscene && !worldOpen && <MarkerLayer store={markerStore} />}

          {prompt && !dialog && !touch && !worldOpen && (
            <button
              onClick={() => gameRef.current?.interact()}
              className="anim-pop absolute bottom-[22%] left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full border-4 border-[#1d1458] bg-white px-5 py-2 text-lg text-[#2b2090] shadow-xl hover:scale-105 sm:text-xl"
              style={{ transform: 'translateX(-50%)' }}
            >
              <span className="rounded-lg bg-[#2b2090] px-2.5 py-0.5 text-base text-white">{pad ? L.x : 'E'}</span>
              {prompt.kind === 'use' ? `💻 ${prompt.text}` : `Поговорить: ${prompt.text}`}
            </button>
          )}
          {prompt && !dialog && touch && !worldOpen && (
            <div
              className="anim-pop pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-full border-4 border-[#1d1458] bg-white px-4 py-1 text-sm text-[#2b2090] shadow-xl"
              style={{ transform: 'translateX(-50%)', bottom: 'max(14px, calc(env(safe-area-inset-bottom) + 10px))' }}
            >
              {prompt.kind === 'use' ? '💻' : '💬'} {prompt.text}
            </div>
          )}

          <DialogView store={dialogStore} cutscene={cutscene} touch={touch} pad={pad} L={L} onAdvance={() => gameRef.current?.interact()} />

          {touch && game && !dialog && !cutscene && !worldOpen && <TouchControls game={game} prompt={prompt} />}

          {/* ---------- окно «Выбор мира» (компьютер на ярмарке) ---------- */}
          {worldOpen && (
            <WorldSelect
              navRef={worldNavRef}
              touch={touch}
              pad={pad}
              L={L}
              onClose={() => gameRef.current?.closeWorldSelect()}
              onPick={(id: WorldId) => gameRef.current?.chooseWorld(id)}
            />
          )}
        </>
      )}

      {/* ---------- кино-полосы и «пропустить» ---------- */}
      <CutsceneOverlay active={started && cutscene} onSkip={() => gameRef.current?.skipCutscene()} mode={inputMode} style={padStyle} />

      {/* ---------- красная вспышка при ударе током ---------- */}
      {hitFlash > 0 && (
        <div
          key={`hit-${hitFlash}`}
          className="anim-hit pointer-events-none absolute inset-0 z-[35]"
          style={{ background: 'radial-gradient(circle at 50% 50%, rgba(255,40,40,0) 35%, rgba(255,30,30,0.75) 100%)' }}
        />
      )}

      {/* ---------- затемнение при телепорте ---------- */}
      <div
        className="pointer-events-none absolute inset-0 z-40"
        style={{
          opacity: fade.alpha,
          transition: `opacity ${fade.ms}ms ease-in-out`,
          background: 'radial-gradient(circle at 50% 55%, #ffffff 0%, #b8f6ff 30%, #59e0ff 65%, #1d4be8 100%)',
        }}
      />
      {/* ---------- чёрный занавес: начало и пропуск катсцены ---------- */}
      <div
        className="pointer-events-none absolute inset-0 z-[45] bg-black"
        style={{ opacity: curtain.alpha, transition: `opacity ${curtain.ms}ms ease-in-out` }}
      />
    </div>
  )
}
