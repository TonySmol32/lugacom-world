import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { WORLDS, isWorldUnlocked, type WorldId, type WorldInfo } from '../game/worlds'
import { KEY_TO_NAV, type NavDir } from './nav'

// =====================================================================
//  Окно «Выбор мира» — открывается на компьютере в начале карты (ярмарка),
//  когда Филин уже рассказал про мегавирус. Сейчас открыта только «Зелёная сеть»,
//  остальные миры серые, с замком: нужны новые пароли, а их Филин сделает за ключи.
// =====================================================================

export interface WorldSelectProps {
  onPick: (id: WorldId) => void
  onClose: () => void
  /** сюда окно кладёт обработчик команд геймпада */
  navRef: MutableRefObject<((d: NavDir) => void) | null>
  touch: boolean
  pad: boolean
  /** подписи кнопок геймпада */
  L: { a: string; b: string; x: string }
}

const S = { stroke: 'currentColor', strokeWidth: 3.4, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const

/** Иконки миров: один стиль — светлые контуры на цветной плитке */
const ICONS: Record<WorldId, ReactNode> = {
  // дерево данных: крона-схема с узлами
  greennet: (
    <g {...S}>
      <circle cx="32" cy="24" r="16" fill="currentColor" fillOpacity="0.22" />
      <path d="M32 40v16M24 56h16" />
      <path d="M32 40V28M32 32l-8-8M32 32l8-8M32 28l0-8" />
      <circle cx="24" cy="24" r="2.6" fill="currentColor" />
      <circle cx="40" cy="24" r="2.6" fill="currentColor" />
      <circle cx="32" cy="18" r="2.6" fill="currentColor" />
    </g>
  ),
  // острова и волны Wi-Fi
  wifi: (
    <g {...S}>
      <path d="M12 26a28 28 0 0 1 40 0" />
      <path d="M19 33a18 18 0 0 1 26 0" />
      <path d="M26 40a8 8 0 0 1 12 0" />
      <circle cx="32" cy="45" r="2.6" fill="currentColor" />
      <ellipse cx="15" cy="56" rx="11" ry="4" fill="currentColor" fillOpacity="0.3" />
      <ellipse cx="49" cy="54" rx="10" ry="3.6" fill="currentColor" fillOpacity="0.3" />
      <path d="M49 54V47M49 47l-4-2M49 47l4-2" />
    </g>
  ),
  // сервер-стойка и снежинка
  ice: (
    <g {...S}>
      <rect x="10" y="10" width="26" height="44" rx="4" fill="currentColor" fillOpacity="0.2" />
      <path d="M16 20h14M16 30h14M16 40h14" />
      <circle cx="31" cy="47" r="1.6" fill="currentColor" />
      <path d="M48 16v22M38.5 21.5l19 11M38.5 32.5l19-11" />
      <path d="M45 13l3 3 3-3M45 41l3-3 3 3" />
    </g>
  ),
  // шестерёнка и пиксели
  pixel: (
    <g {...S}>
      <circle cx="26" cy="36" r="11" />
      <circle cx="26" cy="36" r="17" strokeWidth="6" strokeDasharray="5.3 7.1" />
      <circle cx="26" cy="36" r="4" fill="currentColor" />
      <rect x="44" y="10" width="8" height="8" fill="currentColor" />
      <rect x="52" y="18" width="6" height="6" fill="currentColor" fillOpacity="0.7" />
      <rect x="40" y="20" width="5" height="5" fill="currentColor" fillOpacity="0.5" />
      <rect x="46" y="28" width="5" height="5" fill="currentColor" fillOpacity="0.9" />
    </g>
  ),
  // солнце, бархан и кактус
  desert: (
    <g {...S}>
      <circle cx="44" cy="20" r="8" fill="currentColor" fillOpacity="0.35" />
      <path d="M4 52c10-12 20-12 28-2s18 6 28-8v18H4z" fill="currentColor" fillOpacity="0.3" />
      <path d="M22 50V30M22 42h-6v-6M22 38h6v-6" />
    </g>
  ),
  // городской горизонт с окнами
  neon: (
    <g {...S}>
      <path d="M6 56V34h10V56M16 56V20h14V56M30 56V28h10V56M40 56V38h10V56M50 56V30h8V56M4 56h56" fill="currentColor" fillOpacity="0.2" />
      <path d="M20 27h6M20 35h6M20 43h6M33 35h4M33 43h4" strokeWidth="2.6" />
      <path d="M46 10l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="currentColor" strokeWidth="2.2" />
    </g>
  ),
  // рыба, пузыри и волны
  deep: (
    <g {...S}>
      <ellipse cx="28" cy="28" rx="15" ry="9" fill="currentColor" fillOpacity="0.25" />
      <path d="M43 28l10-8v16z" fill="currentColor" fillOpacity="0.25" />
      <circle cx="21" cy="26" r="1.8" fill="currentColor" />
      <circle cx="50" cy="12" r="2.6" />
      <circle cx="44" cy="8" r="1.8" />
      <path d="M4 44c5-5 9-5 14 0s9 5 14 0 9-5 14 0 9 5 14 0M4 54c5-5 9-5 14 0s9 5 14 0 9-5 14 0 9 5 14 0" />
    </g>
  ),
  // старый монитор с «404»
  forgotten: (
    <g {...S}>
      <rect x="8" y="10" width="48" height="34" rx="6" fill="currentColor" fillOpacity="0.2" />
      <path d="M22 52h20M32 44v8" />
      <path d="M36 14l-6 9 6 5-5 9" strokeWidth="2.6" />
      <text x="20" y="34" fontSize="11" fontWeight="900" fill="currentColor" stroke="none" fontFamily="monospace">404</text>
    </g>
  ),
}

function LockIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2.5" fill="currentColor" fillOpacity="0.25" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="16" r="1.4" fill="currentColor" />
    </svg>
  )
}

function WorldTile({ w, open, selected, shake, onHover, onPick }: { w: WorldInfo; open: boolean; selected: boolean; shake: boolean; onHover: () => void; onPick: () => void }) {
  return (
    <button
      type="button"
      onPointerMove={(e) => e.pointerType === 'mouse' && onHover()}
      onClick={onPick}
      aria-disabled={!open}
      aria-label={open ? w.name : `${w.name} — закрыто`}
      className={`relative flex flex-col items-center rounded-[22px] border-[4px] px-2 pb-2 pt-2 text-center transition-transform duration-150 ${shake ? 'anim-shake' : ''} ${
        selected ? 'z-10 scale-[1.05] border-[#ffd93b] shadow-[0_0_0_3px_#1d1458,0_10px_26px_rgba(0,0,0,0.55)]' : 'border-white/70 shadow-lg'
      } ${open ? 'bg-[#1a1270]' : 'bg-[#2a2c45]'}`}
      style={{ touchAction: 'manipulation' }}
    >
      {/* иконка */}
      <div
        className="relative flex w-full items-center justify-center overflow-hidden rounded-[14px] border-[3px] border-[#1d1458]"
        style={{
          height: 'clamp(46px, 13.5vh, 104px)',
          background: open ? `linear-gradient(150deg, ${w.color}, ${w.color2})` : 'linear-gradient(150deg, #7b7f95, #b9bccb)',
          color: open ? '#ffffff' : '#e7e8f0',
        }}
      >
        <svg viewBox="0 0 64 64" className="h-[82%] max-w-full" style={{ filter: open ? 'drop-shadow(0 2px 0 rgba(0,0,0,0.25))' : 'grayscale(1) opacity(0.75)' }} aria-hidden>
          {ICONS[w.id]}
        </svg>
        {!open && (
          <span className="absolute right-1 top-1 flex h-[clamp(20px,4.6vh,30px)] w-[clamp(20px,4.6vh,30px)] items-center justify-center rounded-full border-[3px] border-[#1d1458] bg-[#3a3d5c] text-white">
            <LockIcon className="h-[70%] w-[70%]" />
          </span>
        )}
      </div>
      {/* название */}
      <div className={`mt-1.5 leading-tight ${open ? 'text-white' : 'text-white/55'}`} style={{ fontSize: 'clamp(11px, min(2.9vw, 2.9vh), 17px)' }}>
        {w.name}
      </div>
      <div
        className={`mt-1 rounded-full px-2 py-px ${open ? 'bg-[#19d6a0] text-[#062b22]' : 'bg-black/30 text-white/50'}`}
        style={{ fontSize: 'clamp(9px, min(2.3vw, 2.3vh), 13px)' }}
      >
        {open ? '● ОТКРЫТ' : 'ЗАКРЫТ'}
      </div>
    </button>
  )
}

export function WorldSelect(p: WorldSelectProps) {
  const [sel, setSel] = useState(0)
  const [shakeId, setShakeId] = useState<WorldId | null>(null)
  const [note, setNote] = useState('')
  const [cols, setCols] = useState(() => (window.innerWidth >= 640 ? 4 : 2))
  const shakeTimer = useRef<number | null>(null)

  useEffect(() => {
    const f = () => setCols(window.innerWidth >= 640 ? 4 : 2)
    window.addEventListener('resize', f)
    return () => {
      window.removeEventListener('resize', f)
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current)
    }
  }, [])

  const pick = (i: number) => {
    const w = WORLDS[i]
    if (!isWorldUnlocked(w.id)) {
      // закрытый мир: качаем плитку и объясняем, что делать
      setSel(i)
      setShakeId(w.id)
      setNote(`«${w.name}» закрыт: Филин забыл пароль. Собирай ключи 🗝️ — и он сделает новые пароли для входа в новые миры.`)
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current)
      shakeTimer.current = window.setTimeout(() => setShakeId(null), 500)
      return
    }
    p.onPick(w.id)
  }

  const act = useRef<(d: NavDir) => void>(() => {})
  act.current = (d) => {
    const n = WORLDS.length
    if (d === 'back') p.onClose()
    else if (d === 'confirm') pick(sel)
    else {
      setNote('')
      if (d === 'left') setSel((i) => (i + n - 1) % n)
      else if (d === 'right') setSel((i) => (i + 1) % n)
      else if (d === 'up') setSel((i) => (i - cols >= 0 ? i - cols : i))
      else if (d === 'down') setSel((i) => (i + cols < n ? i + cols : i))
    }
  }
  p.navRef.current = (d) => act.current(d)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const d: NavDir | undefined = KEY_TO_NAV[e.code] ?? (e.code === 'KeyE' || e.code === 'KeyF' ? 'confirm' : undefined)
      if (!d) return
      if (e.repeat && (d === 'confirm' || d === 'back')) return
      e.preventDefault()
      e.stopPropagation()
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      act.current(d)
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [])

  const cur = WORLDS[sel]
  const curOpen = isWorldUnlocked(cur.id)
  const hint = p.touch ? 'Коснись мира' : p.pad ? `Стрелки — выбор  ·  ${p.L.a} — войти  ·  ${p.L.b} — назад` : '← ↑ ↓ → — выбор  ·  Enter / E — войти  ·  Esc — закрыть'

  return (
    <div className="anim-pop absolute inset-0 z-[32] flex items-center justify-center p-2 sm:p-4" style={{ background: 'radial-gradient(circle at 50% 45%, rgba(29,20,110,0.78), rgba(8,5,34,0.93))', touchAction: 'manipulation' }} role="dialog" aria-label="Выбор мира">
      <div className="relative flex max-h-full w-[min(98vw,960px)] flex-col rounded-[30px] border-[5px] border-white bg-[#120c46]/95 px-3 pb-3 pt-4 shadow-2xl sm:px-5">
        {/* шапка */}
        <div className="-mt-9 mb-1 flex items-center justify-center">
          <div className="flex items-center gap-2 rounded-full border-4 border-white bg-[#2b2090] px-4 py-0.5 text-[#ffd93b] shadow-lg" style={{ fontSize: 'clamp(15px, min(4.2vw, 4.4vh), 26px)' }}>
            <svg viewBox="0 0 24 24" className="h-[1.1em] w-[1.1em]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M8 20h8M12 16v4" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            ВЫБОР МИРА
          </div>
        </div>
        <button
          type="button"
          onClick={p.onClose}
          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#ff5f7a] text-lg text-white shadow-lg hover:brightness-110 active:scale-90"
          aria-label="Закрыть"
          title="Закрыть (Esc)"
        >
          ✕
        </button>
        <p className="mb-2 text-center text-white/75" style={{ fontSize: 'clamp(11px, min(2.9vw, 2.9vh), 16px)' }}>
          Компьютер Филина: выбери, куда отправиться на поиски следов вирусов
        </p>

        {/* плитки миров */}
        <div className="grid min-h-0 flex-1 gap-2 overflow-y-auto overflow-x-hidden p-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {WORLDS.map((w, i) => (
            <WorldTile key={w.id} w={w} open={isWorldUnlocked(w.id)} selected={i === sel} shake={shakeId === w.id} onHover={() => setSel((c) => (c === i ? c : i))} onPick={() => pick(i)} />
          ))}
        </div>

        {/* подпись выбранного мира */}
        <div className="mt-2 flex items-center gap-3 rounded-2xl border-[3px] border-[#1d1458] bg-[#2b2090]/85 px-3 py-1.5">
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[#ffd93b]" style={{ fontSize: 'clamp(13px, min(3.4vw, 3.6vh), 20px)' }}>
              {cur.name}
            </div>
            <div className="text-white/80" style={{ fontSize: 'clamp(10px, min(2.6vw, 2.7vh), 14px)' }}>
              {note || (curOpen ? `${cur.blurb}. Нажми «Войти» — компьютер перенесёт тебя туда.` : 'Закрыто: нужен новый пароль. Собери ключи — и Филин его сделает.')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => pick(sel)}
            className={`game-font shrink-0 rounded-full border-4 border-[#1d1458] px-4 py-1 shadow-lg active:scale-95 ${curOpen ? 'anim-pulse bg-[#ffd93b] text-[#2b2090] hover:brightness-110' : 'bg-[#5a5d78] text-white/70'}`}
            style={{ fontSize: 'clamp(13px, min(3.4vw, 3.6vh), 20px)' }}
          >
            {curOpen ? '▶ ВОЙТИ' : '🔒 ЗАКРЫТО'}
          </button>
        </div>
        {!p.touch && (
          <div className="mt-1.5 text-center text-white/50" style={{ fontSize: 'clamp(9px, min(2.4vw, 2.4vh), 12px)' }}>
            {hint}
          </div>
        )}
      </div>
    </div>
  )
}
