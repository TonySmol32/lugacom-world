import { useCallback, useEffect, useRef, useState } from 'react'
import { Game, type DialogState, type ProgressState, type PromptState } from './game/Game'
import type { InputMode, PadStyle } from './game/input'

const isTouchDevice = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window)

/* ---------------------------------------------------------------- полный экран */
type FsDoc = Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => Promise<void> | void
}
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

const fsActive = () => {
  const d = document as FsDoc
  return !!(d.fullscreenElement || d.webkitFullscreenElement)
}
const fsSupported = () => {
  const d = document as FsDoc
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled)
}
async function toggleFullscreen() {
  const d = document as FsDoc
  try {
    if (fsActive()) {
      await (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.())
      ;(screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.()
    } else {
      const el = document.documentElement as FsEl
      await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.())
      if (isTouchDevice()) {
        try {
          await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')
        } catch {
          /* не везде поддерживается */
        }
      }
    }
  } catch {
    /* пользователь отклонил или не поддерживается */
  }
}

function useFullscreen() {
  const [active, setActive] = useState(fsActive)
  const [supported] = useState(fsSupported)
  useEffect(() => {
    const h = () => setActive(fsActive())
    document.addEventListener('fullscreenchange', h)
    document.addEventListener('webkitfullscreenchange', h)
    return () => {
      document.removeEventListener('fullscreenchange', h)
      document.removeEventListener('webkitfullscreenchange', h)
    }
  }, [])
  return { active, supported, toggle: toggleFullscreen }
}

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
          className="pointer-events-none absolute rounded-full border-4 border-white/60 bg-white/15 backdrop-blur-[2px]"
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
        e.currentTarget.setPointerCapture(e.pointerId)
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
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [progress, setProgress] = useState<ProgressState>({ bits: 0, total: 0, pct: 0, packets: 0, level: 'forest', levelName: 'Лес Интернета' })
  const [toast, setToast] = useState<{ msg: string; id: number } | null>(null)
  const [fade, setFade] = useState({ alpha: 0, ms: 0 })
  const [card, setCard] = useState<{ title: string; sub: string; id: number } | null>(null)
  const [muted, setMuted] = useState(false)
  const [inputMode, setInputMode] = useState<InputMode>(() => (isTouchDevice() ? 'touch' : 'keyboard'))
  const [padStyle, setPadStyle] = useState<PadStyle>('xbox')
  const [vibe, setVibe] = useState(true)
  const [confirmNew, setConfirmNew] = useState(false)
  const touch = inputMode === 'touch'
  const pad = inputMode === 'gamepad'
  const L = padStyle === 'ps' ? { a: '✕', b: '○', x: '□', start: 'Options' } : { a: 'A', b: 'B', x: 'X', start: 'Start' }
  const playRef = useRef<() => void>(() => {})
  const [pulse, setPulse] = useState(0)
  const [locked, setLocked] = useState(false)
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth)
  const [rotateHintOff, setRotateHintOff] = useState(false)
  const fs = useFullscreen()
  const toastTimer = useRef<number | null>(null)
  const cardTimer = useRef<number | null>(null)
  const confirmTimer = useRef<number | null>(null)
  const lastPackets = useRef(-1)

  useEffect(() => {
    if (!mountRef.current) return
    const g = new Game(mountRef.current, {
      onDialog: setDialog,
      onPrompt: setPrompt,
      onProgress: (p) => {
        setProgress(p)
        if (lastPackets.current >= 0 && p.packets > lastPackets.current) setPulse((x) => x + 1)
        lastPackets.current = p.packets
      },
      onFade: (alpha, ms) => setFade({ alpha, ms }),
      onLevelTitle: (title, sub) => {
        setCard({ title, sub, id: Date.now() })
        if (cardTimer.current) window.clearTimeout(cardTimer.current)
        cardTimer.current = window.setTimeout(() => setCard(null), 3600)
      },
      onLock: setLocked,
      onExit: () => {
        setStarted(false)
        setDialog(null)
        setPrompt(null)
        setToast(null)
        setCard(null)
        setConfirmNew(false)
      },
      onInputMode: (m, st) => {
        setInputMode(m)
        setPadStyle(st)
      },
      onPlayRequest: () => playRef.current(),
      onToast: (msg, ms = 3000) => {
        setToast({ msg, id: Date.now() })
        if (toastTimer.current) window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => setToast(null), ms)
      },
    })
    gameRef.current = g
    setGame(g)
    return () => {
      g.dispose()
      gameRef.current = null
      setGame(null)
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (cardTimer.current) window.clearTimeout(cardTimer.current)
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    }
  }, [])

  // поворот экрана
  useEffect(() => {
    const r = () => setPortrait(window.innerHeight > window.innerWidth)
    window.addEventListener('resize', r)
    window.addEventListener('orientationchange', r)
    return () => {
      window.removeEventListener('resize', r)
      window.removeEventListener('orientationchange', r)
    }
  }, [])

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

  /** «ИГРАТЬ» / «ПРОДОЛЖИТЬ»: на первом запуске — обучение, дальше — Ярмарка */
  const play = useCallback(() => {
    gameRef.current?.start()
    setStarted(true)
  }, [])
  playRef.current = play

  const startNew = () => {
    if (gameRef.current?.hasSave && !confirmNew) {
      setConfirmNew(true)
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
      confirmTimer.current = window.setTimeout(() => setConfirmNew(false), 4000)
      return
    }
    setConfirmNew(false)
    gameRef.current?.newGame()
    setStarted(true)
  }

  useEffect(() => {
    if (started) return
    const h = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault()
        play()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [started, play])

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

  const toggleVibe = () => {
    setVibe((v) => {
      gameRef.current?.setVibration(!v)
      return !v
    })
  }

  const hasSave = !!game?.hasSave
  const inFair = progress.level === 'fair'
  const hudBtn =
    'game-font flex h-11 w-11 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 text-xl text-white shadow-lg hover:brightness-125 active:scale-90'
  const key = 'text-[#ffd93b]'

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
          <button onClick={toggleVibe} className={hudBtn} title={vibe ? 'Вибрация: вкл' : 'Вибрация: выкл'} aria-label="Вибрация">
            <VibeIcon off={!vibe} />
          </button>
        )}
        {started && (
          <button onClick={() => gameRef.current?.exitToMenu()} className={hudBtn} title="В главное меню (Esc)" aria-label="В главное меню">
            <HomeIcon />
          </button>
        )}
      </div>

      {/* ---------- ТИТУЛ ---------- */}
      {!started && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-between py-[4vh]">
          <div className="text-center">
            <div className="game-font mb-1 text-xs tracking-[0.3em] text-white/90 outlined sm:text-lg">3D ПЛАТФОРМЕР</div>
            <h1 className="title-main leading-none" style={{ fontSize: 'min(17vw, 22vh, 9rem)' }}>
              ЛУГАКОМ
            </h1>
            <div className="game-font mt-1 text-lg text-[#9ff3ff] outlined sm:mt-2 sm:text-3xl">{hasSave ? 'Ярмарка Интернет' : 'Волшебный лес Интернета'}</div>
            {hasSave && (
              <div className="mx-auto mt-2 flex w-fit items-center gap-2 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 px-4 py-0.5 text-lg shadow-lg sm:text-2xl">
                <span className="text-[#59e0ff]">◆</span>
                <span className="outlined">× {game?.packetsTotal ?? 0}</span>
              </div>
            )}
          </div>
          <div className="pointer-events-auto flex flex-col items-center gap-3">
            <button
              onClick={play}
              className="anim-pulse game-font rounded-full border-[5px] border-[#1d1458] bg-gradient-to-b from-[#7dff9a] to-[#1fc95a] px-12 py-2 text-3xl text-[#0d3a1c] shadow-[0_8px_0_#157a3a,0_14px_24px_rgba(0,0,0,0.35)] transition hover:brightness-110 active:translate-y-1 sm:px-14 sm:py-3 sm:text-4xl"
            >
              {hasSave ? 'ПРОДОЛЖИТЬ' : 'ИГРАТЬ'}
            </button>
            {hasSave && (
              <button
                onClick={startNew}
                className={`game-font rounded-full border-4 border-[#1d1458] px-6 py-1 text-base shadow-[0_5px_0_#1d1458] transition hover:brightness-125 active:translate-y-1 sm:text-lg ${
                  confirmNew ? 'bg-gradient-to-b from-[#ff8a7a] to-[#e0453a] text-white' : 'bg-[#2b2090] text-white'
                }`}
              >
                {confirmNew ? 'ТОЧНО? ПРОГРЕСС БУДЕТ СБРОШЕН' : 'НОВАЯ ИГРА'}
              </button>
            )}
            <div className="game-font px-4 text-center text-sm text-white/90 outlined sm:text-base">
              {touch
                ? hasSave
                  ? 'коснись «ПРОДОЛЖИТЬ»'
                  : 'коснись «ИГРАТЬ»'
                : pad
                  ? `нажми ${L.a} или ${L.start} на геймпаде`
                  : 'нажми Enter или Пробел (или A на геймпаде) · мышью можно крутить камеру без нажатия'}
            </div>
          </div>
        </div>
      )}

      {/* ---------- HUD ---------- */}
      {started && (
        <>
          <div
            className="pointer-events-none absolute z-20"
            style={{
              left: 'max(12px, calc(env(safe-area-inset-left) + 8px))',
              top: 'max(12px, calc(env(safe-area-inset-top) + 8px))',
            }}
          >
            <div
              key={pulse}
              className={`flex w-fit items-center gap-2 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 px-3 py-1 shadow-lg sm:px-4 sm:py-1.5 ${pulse ? 'anim-bump' : ''}`}
              title="Пакеты данных"
            >
              <span className="text-2xl leading-none text-[#59e0ff] drop-shadow sm:text-3xl">◆</span>
              <span className="text-xl outlined sm:text-2xl">× {progress.packets}</span>
            </div>
            <div className="mt-2 w-[150px] sm:w-[240px]">
              <div className="flex items-center justify-between text-xs text-white/90 outlined">
                <span>{progress.levelName}</span>
                {!inFair && <span>{progress.pct}%</span>}
              </div>
              {!inFair ? (
                <div className="mt-0.5 h-3 overflow-hidden rounded-full border-[3px] border-[#1d1458] bg-black/35">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#1d4be8] to-[#19d6a0] transition-[width] duration-300" style={{ width: `${progress.pct}%` }} />
                </div>
              ) : (
                <div className="mt-0.5 text-[11px] text-[#ffe14a] outlined">лавки закрыты — скоро открытие</div>
              )}
            </div>
          </div>

          {!touch && !dialog && (
            <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-2xl bg-black/35 px-4 py-2 text-[13px] leading-relaxed text-white/90 backdrop-blur-sm md:block">
              {pad ? (
                <>
                  <b className={key}>Левый стик</b> — бег &nbsp;·&nbsp; <b className={key}>{L.a}</b> — прыжок (жми подряд — двойной прыжок с сальто!)
                  <br />
                  <b className={key}>{L.b}</b> — удар вниз в прыжке (разбивает ящики!) &nbsp;·&nbsp; <b className={key}>{L.x}</b> — говорить / включить &nbsp;·&nbsp;{' '}
                  <b className={key}>Правый стик</b> / <b className={key}>LB RB</b> — камера
                  <br />
                  <b className={key}>{L.start}</b> — выйти в главное меню
                </>
              ) : (
                <>
                  <b className={key}>WASD</b> / стрелки — бег &nbsp;·&nbsp; <b className={key}>Пробел</b> — прыжок (жми подряд — двойной прыжок с сальто!)
                  <br />
                  <b className={key}>Shift</b> — удар вниз в прыжке (разбивает ящики!) &nbsp;·&nbsp; <b className={key}>E</b> — говорить / включить &nbsp;·&nbsp;{' '}
                  <b className={key}>Мышь</b> / <b className={key}>Q R</b> — камера (без нажатия) &nbsp;·&nbsp; <b className={key}>M</b> — звук
                  <br />
                  <b className={key}>Esc</b> — выйти в главное меню
                  {!locked && <> &nbsp;·&nbsp; кликни по игре — курсор захватится, и камера будет крутиться мышью</>}
                </>
              )}
            </div>
          )}

          {touch && portrait && !rotateHintOff && !dialog && (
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
            <div key={`card-${card.id}`} className="anim-card pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center px-4 text-center" style={{ top: '24%' }}>
              <div className="game-font mb-1 text-xs tracking-[0.3em] text-white/90 outlined sm:text-base">УРОВЕНЬ</div>
              <div className="title-main leading-none" style={{ fontSize: 'clamp(30px, min(10vw, 12vh), 84px)' }}>
                {card.title.toUpperCase()}
              </div>
              <div className="game-font mt-2 text-base text-[#9ff3ff] outlined sm:text-2xl">{card.sub}</div>
            </div>
          )}

          {prompt && !dialog && !touch && (
            <button
              onClick={() => gameRef.current?.interact()}
              className="anim-pop absolute bottom-[22%] left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full border-4 border-[#1d1458] bg-white px-5 py-2 text-lg text-[#2b2090] shadow-xl hover:scale-105 sm:text-xl"
              style={{ transform: 'translateX(-50%)' }}
            >
              <span className="rounded-lg bg-[#2b2090] px-2.5 py-0.5 text-base text-white">{pad ? L.x : 'E'}</span>
              {prompt.kind === 'use' ? `💻 ${prompt.text}` : `Поговорить: ${prompt.text}`}
            </button>
          )}
          {prompt && !dialog && touch && (
            <div
              className="anim-pop pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-full border-4 border-[#1d1458] bg-white px-4 py-1 text-sm text-[#2b2090] shadow-xl"
              style={{ transform: 'translateX(-50%)', bottom: 'max(14px, calc(env(safe-area-inset-bottom) + 10px))' }}
            >
              {prompt.kind === 'use' ? '💻' : '💬'} {prompt.text}
            </div>
          )}

          {dialog && (
            <div
              className="anim-pop absolute left-1/2 z-20 w-[min(94vw,820px)] -translate-x-1/2 cursor-pointer"
              style={{ transform: 'translateX(-50%)', bottom: 'max(10px, calc(env(safe-area-inset-bottom) + 6px))' }}
              onClick={() => gameRef.current?.interact()}
            >
              <div
                className="relative z-10 mb-[-14px] ml-6 inline-block rounded-full border-4 border-white px-4 py-0.5 text-[#1d1458] shadow-lg"
                style={{ background: dialog.color, fontSize: 'clamp(14px, min(4.2vw, 4.4vh), 22px)' }}
              >
                {dialog.species} {dialog.name}
              </div>
              <div className="relative rounded-[28px] border-[5px] border-white bg-[#120c46]/90 px-5 pb-4 pt-6 shadow-2xl backdrop-blur-sm">
                <p className="min-h-[3.6em] font-extrabold leading-snug text-white" style={{ fontSize: 'clamp(15px, min(4.4vw, 4.8vh), 26px)' }}>
                  {dialog.shown}
                  <span className="invisible">{dialog.full.slice(dialog.shown.length)}</span>
                </p>
                <div className="mt-1 flex items-center justify-between text-sm text-white/60">
                  <span>
                    {dialog.page} / {dialog.pages}
                  </span>
                  <span className={`text-[#ffd93b] ${dialog.done ? 'anim-blink' : 'opacity-40'}`}>
                    {touch ? 'коснись' : pad ? `${L.a} / ${L.x}` : 'E / Пробел'} ▼
                  </span>
                </div>
              </div>
            </div>
          )}

          {touch && game && !dialog && <TouchControls game={game} prompt={prompt} />}
        </>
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
    </div>
  )
}
