import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { Settings } from '../game/settings'
import type { InputMode, PadStyle } from '../game/input'
import type { FullscreenApi } from './fullscreen'
import { KEY_TO_NAV, type NavDir } from './nav'
import { PacketIcon } from './PacketCounter'
import { SettingsPanel } from './SettingsPanel'
import { HeroesPanel } from './HeroesPanel'

export interface MainMenuProps {
  /** ландшафт: колонка слева, персонаж справа; портрет: заголовок сверху, кнопки снизу */
  side: boolean
  canContinue: boolean
  /** куда ведёт «Продолжить» */
  continueName: string
  packets: number
  /** есть что стирать */
  hasProgress: boolean
  settings: Settings
  onSettings: (patch: Partial<Settings>) => void
  onNewGame: () => void
  onContinue: () => void
  onWipe: () => void
  /** игрок вышел из игры / вернулся из прощального экрана */
  onBye: (open: boolean) => void
  inputMode: InputMode
  padStyle: PadStyle
  fs: FullscreenApi
  /** сюда меню кладёт обработчик команд геймпада */
  navRef: MutableRefObject<((d: NavDir) => void) | null>
}

type ItemId = 'new' | 'continue' | 'heroes' | 'settings' | 'exit'

const ICONS: Record<ItemId, ReactNode> = {
  new: (
    <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="currentColor" aria-hidden>
      <path d="M7 4.5v15l12.5-7.5z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  ),
  continue: (
    <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 5v14" />
      <path d="M10 5l9 7-9 7z" fill="currentColor" />
    </svg>
  ),
  heroes: (
    <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="currentColor" aria-hidden>
      <ellipse cx="5.6" cy="10.4" rx="2.1" ry="2.7" />
      <ellipse cx="10" cy="6" rx="2.1" ry="2.7" />
      <ellipse cx="14" cy="6" rx="2.1" ry="2.7" />
      <ellipse cx="18.4" cy="10.4" rx="2.1" ry="2.7" />
      <path d="M12 11.2c-3.2 0-6.2 3.3-6.2 5.9 0 1.9 1.7 2.9 3.5 2.4 1-.3 1.8-.6 2.7-.6s1.7.3 2.7.6c1.8.5 3.5-.5 3.5-2.4 0-2.6-3-5.9-6.2-5.9z" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" />
    </svg>
  ),
  exit: (
    <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 4H5v16h5" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </svg>
  ),
}

const TONES: Record<ItemId, string> = {
  new: 'from-[#7dff9a] to-[#1fc95a] text-[#0d3a1c] shadow-[0_6px_0_#157a3a]',
  continue: 'from-[#ffe97a] to-[#ffb020] text-[#5a2e00] shadow-[0_6px_0_#b36b00]',
  heroes: 'from-[#ffb8f2] to-[#c65ae6] text-[#3a0a4a] shadow-[0_6px_0_#8a2a9e]',
  settings: 'from-[#8fc2ff] to-[#3f7bf0] text-[#0c1f66] shadow-[0_6px_0_#234bb0]',
  exit: 'from-[#ff9ab0] to-[#e0453a] text-[#4a0d18] shadow-[0_6px_0_#a02024]',
}

interface Item {
  id: ItemId
  label: string
  sub?: string
  disabled?: boolean
}

function Confirm({
  title,
  text,
  no,
  yes,
  sel,
  onSel,
  onNo,
  onYes,
}: {
  title: string
  text: string
  no: string
  yes: string
  sel: number
  onSel: (i: number) => void
  onNo: () => void
  onYes: () => void
}) {
  return (
    <div className="anim-pop pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0c0838]/65 p-4 backdrop-blur-sm" onClick={onNo}>
      <div
        className="w-[min(92vw,460px)] rounded-[28px] border-[5px] border-white bg-[#120c46]/95 px-6 pb-5 pt-5 text-center shadow-2xl"
        role="alertdialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="title-main text-3xl leading-tight sm:text-4xl">{title}</div>
        <p className="mt-2 text-base font-extrabold leading-snug text-white/85 sm:text-lg">{text}</p>
        <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row">
          <button
            onClick={onNo}
            onMouseEnter={() => onSel(0)}
            className={`game-font flex-1 rounded-full border-4 border-[#1d1458] bg-[#2b2090] px-5 py-2 text-lg shadow-[0_5px_0_#1d1458] transition hover:brightness-125 active:translate-y-1 ${sel === 0 ? 'ring-4 ring-[#ffd93b]' : ''}`}
          >
            {no}
          </button>
          <button
            onClick={onYes}
            onMouseEnter={() => onSel(1)}
            className={`game-font flex-1 rounded-full border-4 border-[#1d1458] bg-gradient-to-b from-[#ff9ab0] to-[#e0453a] px-5 py-2 text-lg text-white shadow-[0_5px_0_#a02024] transition hover:brightness-110 active:translate-y-1 ${sel === 1 ? 'ring-4 ring-[#ffd93b]' : ''}`}
          >
            {yes}
          </button>
        </div>
      </div>
    </div>
  )
}

export function MainMenu(p: MainMenuProps) {
  const side = p.side
  const [view, setView] = useState<'main' | 'settings' | 'heroes'>('main')
  const [sel, setSel] = useState(p.canContinue ? 1 : 0)
  const [confirm, setConfirm] = useState<null | 'new' | 'exit'>(null)
  const [csel, setCsel] = useState(0)
  const [bye, setBye] = useState(false)
  const settingsNav = useRef<((d: NavDir) => void) | null>(null)
  const heroesNav = useRef<((d: NavDir) => void) | null>(null)
  // сохранение определяется чуть позже первого кадра меню; после удаления сохранения «Продолжить» гаснет
  const canCont = p.canContinue
  useEffect(() => {
    setSel((s) => (canCont ? 1 : s === 1 ? 0 : s))
  }, [canCont])
  const touch = p.inputMode === 'touch'
  const pad = p.inputMode === 'gamepad'

  const items: Item[] = [
    { id: 'new', label: 'НОВАЯ ИГРА' },
    {
      id: 'continue',
      label: 'ПРОДОЛЖИТЬ',
      sub: p.canContinue ? `${p.continueName}` : 'пока нет сохранения',
      disabled: !p.canContinue,
    },
    { id: 'heroes', label: 'ГЕРОИ', sub: 'все звери этого мира' },
    { id: 'settings', label: 'НАСТРОЙКИ' },
    { id: 'exit', label: 'ВЫХОД' },
  ]

  const openBye = () => {
    setConfirm(null)
    p.onBye(true)
    // во вкладке, открытой пользователем, закрыть окно скриптом нельзя — тогда остаётся прощальный экран
    try {
      if (window.opener) window.close()
    } catch {
      /* ignore */
    }
    setBye(true)
  }
  const closeBye = () => {
    setBye(false)
    p.onBye(false)
  }

  const activate = (id: ItemId) => {
    if (id === 'new') {
      if (p.canContinue) {
        setCsel(0)
        setConfirm('new')
      } else p.onNewGame()
    } else if (id === 'continue') {
      if (p.canContinue) p.onContinue()
    } else if (id === 'heroes') setView('heroes')
    else if (id === 'settings') setView('settings')
    else {
      setCsel(0)
      setConfirm('exit')
    }
  }

  const act = useRef<(d: NavDir) => void>(() => {})
  act.current = (d) => {
    if (bye) {
      if (d === 'confirm' || d === 'back') closeBye()
      return
    }
    if (confirm) {
      if (d === 'back') setConfirm(null)
      else if (d === 'left' || d === 'right' || d === 'up' || d === 'down') setCsel((c) => 1 - c)
      else if (d === 'confirm') {
        if (csel === 0) setConfirm(null)
        else if (confirm === 'new') {
          setConfirm(null)
          p.onNewGame()
        } else openBye()
      }
      return
    }
    if (view === 'settings') {
      settingsNav.current?.(d)
      return
    }
    if (view === 'heroes') {
      heroesNav.current?.(d)
      return
    }
    if (d === 'up' || d === 'down') {
      const dir = d === 'up' ? -1 : 1
      let i = sel
      for (let n = 0; n < items.length; n++) {
        i = (i + dir + items.length) % items.length
        if (!items[i].disabled) break
      }
      setSel(i)
    } else if (d === 'confirm') activate(items[sel].id)
  }
  p.navRef.current = (d) => act.current(d)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const d = KEY_TO_NAV[e.code]
      if (!d) return
      if (e.repeat && (d === 'confirm' || d === 'back')) return
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      act.current(d)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const hint = touch ? '' : pad ? '↑ ↓ — выбор  ·  ✕ / A — подтвердить' : '↑ ↓ — выбор  ·  Enter / Пробел — подтвердить'

  return (
    <>
    <div className="pointer-events-none absolute inset-0 z-10">
      {/* затемнение под текстом, чтобы читалось на любом фоне */}
      <div
        className="absolute inset-0"
        style={{
          background: side
            ? 'radial-gradient(120% 90% at 0% 55%, rgba(18,12,70,0.78) 0%, rgba(18,12,70,0.45) 38%, rgba(18,12,70,0) 70%), linear-gradient(180deg, rgba(18,12,70,0.35) 0%, rgba(18,12,70,0) 28%, rgba(18,12,70,0) 72%, rgba(18,12,70,0.45) 100%)'
            : 'linear-gradient(180deg, rgba(18,12,70,0.55) 0%, rgba(18,12,70,0) 30%, rgba(18,12,70,0) 52%, rgba(18,12,70,0.7) 100%)',
        }}
      />

      <div
        className={`relative flex h-full w-full flex-col ${side ? 'items-start justify-center' : 'items-center justify-between'}`}
        style={{
          gap: 'clamp(8px, 2vh, 20px)',
          paddingTop: 'max(10px, env(safe-area-inset-top))',
          paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
          paddingLeft: side ? 'max(5vw, calc(env(safe-area-inset-left) + 16px))' : 20,
          paddingRight: side ? 0 : 20,
          width: '100%',
        }}
      >
        <header className={side ? 'text-left' : 'text-center'} style={{ marginTop: side ? 0 : 'calc(env(safe-area-inset-top) + 40px)' }}>
          <div className="game-font text-[10px] tracking-[0.3em] text-white/90 outlined sm:text-sm">3D ПЛАТФОРМЕР</div>
          <h1 className="title-main leading-[0.95]" style={{ fontSize: side ? 'clamp(44px, min(11vw, 17vh), 118px)' : 'clamp(44px, 15.5vw, 104px)' }}>
            ЛУГАКОМ
          </h1>
          <div className="game-font mt-1 text-[#9ff3ff] outlined" style={{ fontSize: 'clamp(14px, 3vh, 24px)' }}>
            {p.canContinue ? 'Ярмарка Интернет' : 'Волшебный лес Интернета'}
          </div>
        </header>

        <div className={`flex flex-col ${side ? 'items-start' : 'items-center'}`} style={{ gap: 'clamp(6px, 1.4vh, 12px)', width: side ? 'min(46vw, 430px)' : 'min(90vw, 430px)' }}>
          <nav className="pointer-events-auto flex w-full flex-col" style={{ gap: 'clamp(8px, 1.7vh, 14px)' }} aria-label="Главное меню">
            {items.map((it, i) => {
              const on = sel === i && !it.disabled
              return (
                <button
                  key={it.id}
                  tabIndex={-1}
                  disabled={it.disabled}
                  onClick={() => activate(it.id)}
                  onMouseEnter={() => !it.disabled && setSel(i)}
                  className={`game-font group relative flex w-full items-center gap-3 rounded-full border-[4px] border-[#1d1458] pl-5 pr-4 text-left transition-all duration-150 active:translate-y-1 active:shadow-none ${
                    it.disabled
                      ? 'cursor-not-allowed bg-[#3a3470] text-white/45 shadow-[0_6px_0_#1d1458]'
                      : `bg-gradient-to-b ${TONES[it.id]} ${on ? 'z-10 scale-[1.045] brightness-110 ring-4 ring-white' : 'opacity-95'}`
                  }`}
                  style={{ minHeight: 'clamp(42px, 8.4vh, 66px)', fontSize: 'clamp(17px, 3.5vh, 27px)' }}
                >
                  <span className={`flex shrink-0 items-center ${on ? 'anim-wiggle' : ''}`}>{ICONS[it.id]}</span>
                  <span className="flex min-w-0 flex-1 flex-col leading-none">
                    <span>{it.label}</span>
                    {it.sub && (
                      <span className="mt-1 truncate text-[0.52em] font-extrabold opacity-80" style={{ letterSpacing: '0.02em' }}>
                        {it.sub}
                      </span>
                    )}
                  </span>
                  {it.id === 'continue' && !it.disabled && (
                    <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#1d1458]/85 py-0.5 pl-1.5 pr-3 text-[0.8em] text-white">
                      <PacketIcon className="h-[1.3em] w-[1.3em]" />
                      <span className="tabular-nums">{p.packets.toLocaleString('ru-RU')}</span>
                    </span>
                  )}
                  {on && !touch && side && (
                    <span className="anim-nudge pointer-events-none absolute -left-9 top-1/2 -translate-y-1/2 text-3xl text-[#ffd93b] outlined" aria-hidden>
                      ▶
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {hint && side && <div className="game-font text-left text-xs text-white/80 outlined">{hint}</div>}
        </div>
      </div>

    </div>

      {/* окна поверх всего (в том числе поверх угловых кнопок) */}
      {view === 'settings' && (
        <SettingsPanel
          settings={p.settings}
          onChange={p.onSettings}
          fs={p.fs}
          inputMode={p.inputMode}
          padStyle={p.padStyle}
          hasProgress={p.hasProgress}
          packets={p.packets}
          onWipe={p.onWipe}
          onBack={() => setView('main')}
          navRef={settingsNav}
        />
      )}

      {view === 'heroes' && <HeroesPanel onBack={() => setView('main')} navRef={heroesNav} />}

      {confirm === 'new' && (
        <Confirm
          title="Начать заново?"
          text={`Текущий прогресс (пакетов: ${p.packets.toLocaleString('ru-RU')}) будет удалён, и история начнётся с самого начала.`}
          no="ОТМЕНА"
          yes="НАЧАТЬ ЗАНОВО"
          sel={csel}
          onSel={setCsel}
          onNo={() => setConfirm(null)}
          onYes={() => {
            setConfirm(null)
            p.onNewGame()
          }}
        />
      )}
      {confirm === 'exit' && (
        <Confirm
          title="Выйти из игры?"
          text={p.canContinue ? 'Прогресс сохранён — Лугаком подождёт тебя.' : 'Заходи ещё — Лугаком будет рад новой игре.'}
          no="ОСТАТЬСЯ"
          yes="ВЫЙТИ"
          sel={csel}
          onSel={setCsel}
          onNo={() => setConfirm(null)}
          onYes={openBye}
        />
      )}

      {bye && (
        <div
          className="anim-pop pointer-events-auto absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 px-6 text-center"
          style={{ background: 'radial-gradient(circle at 50% 40%, #3b2aa8 0%, #1b1650 60%, #0c0838 100%)' }}
        >
          <h2 className="title-main leading-none" style={{ fontSize: 'clamp(34px, min(10vw, 14vh), 92px)' }}>
            ДО ВСТРЕЧИ!
          </h2>
          <p className="game-font max-w-[28ch] text-lg text-[#9ff3ff] outlined sm:text-2xl">
            {p.canContinue ? 'Лугаком будет ждать тебя — продолжишь с того же места' : 'Заглядывай ещё — Лугаком будет рад!'}
          </p>
          <div className="flex items-center gap-2 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 py-1 pl-2 pr-4 text-xl shadow-lg sm:text-2xl">
            <PacketIcon className="h-8 w-8" />
            <span className="tabular-nums outlined">{p.packets.toLocaleString('ru-RU')}</span>
          </div>
          <p className="text-sm font-extrabold text-white/60">Теперь эту вкладку можно закрыть</p>
          <button
            onClick={closeBye}
            className="game-font mt-2 rounded-full border-[5px] border-[#1d1458] bg-gradient-to-b from-[#7dff9a] to-[#1fc95a] px-10 py-2 text-2xl text-[#0d3a1c] shadow-[0_7px_0_#157a3a] transition hover:brightness-110 active:translate-y-1"
          >
            В ГЛАВНОЕ МЕНЮ
          </button>
        </div>
      )}
    </>
  )
}
