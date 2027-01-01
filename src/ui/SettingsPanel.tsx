import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { Settings } from '../game/settings'
import type { InputMode, PadStyle } from '../game/input'
import type { FullscreenApi } from './fullscreen'
import type { NavDir } from './nav'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  fs: FullscreenApi
  inputMode: InputMode
  padStyle: PadStyle
  /** есть что стирать (сохранение или забег) */
  hasProgress: boolean
  packets: number
  onWipe: () => void
  onBack: () => void
  /** сюда панель кладёт обработчик команд геймпада / клавиатуры */
  navRef: MutableRefObject<((d: NavDir) => void) | null>
}

type RowId = 'music' | 'sfx' | 'sens' | 'vibe' | 'fs' | 'wipe' | 'back'

const pct = (v: number) => `${Math.round(v * 100)}%`

function Slider({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  const p = ((value - min) / (max - min)) * 100
  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      step={0.05}
      value={value}
      aria-label={label}
      tabIndex={-1}
      style={{ ['--p' as string]: `${p}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

function Switch({ on }: { on: boolean }) {
  return (
    <span
      className={`relative inline-block h-8 w-14 shrink-0 rounded-full border-4 border-[#1d1458] transition-colors ${on ? 'bg-[#19d68a]' : 'bg-white/20'}`}
      aria-hidden
    >
      <span className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border-[3px] border-[#1d1458] bg-white transition-all ${on ? 'left-[26px]' : 'left-[2px]'}`} />
    </span>
  )
}

function Row({
  active,
  onHover,
  onClick,
  title,
  hint,
  stack,
  children,
}: {
  active: boolean
  onHover: () => void
  onClick?: () => void
  title: string
  hint?: string
  /** на узком экране ползунок уходит под подпись */
  stack?: boolean
  children: ReactNode
}) {
  return (
    <div
      onMouseEnter={onHover}
      onClick={onClick}
      className={`flex gap-x-4 gap-y-1 rounded-2xl border-4 px-4 py-2 transition ${stack ? 'flex-col sm:flex-row sm:items-center sm:justify-between' : 'items-center justify-between'} ${
        active ? 'border-[#ffd93b] bg-white/12' : 'border-transparent bg-white/5'
      } ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div className="min-w-0 shrink">
        <div className="text-base sm:text-lg">{title}</div>
        {hint && <div className="text-xs font-extrabold text-white/55">{hint}</div>}
      </div>
      <div className={`flex items-center justify-end gap-3 ${stack ? 'w-full sm:w-[52%] sm:max-w-[300px]' : 'w-[52%] max-w-[300px]'}`}>{children}</div>
    </div>
  )
}

function ControlsHelp({ mode, style }: { mode: InputMode; style: PadStyle }) {
  const k = 'rounded-lg bg-white/15 px-2 py-0.5 text-[#ffd93b]'
  const A = style === 'ps' ? '✕' : 'A'
  const B = style === 'ps' ? '○' : 'B'
  const X = style === 'ps' ? '□' : 'X'
  const rows: [ReactNode, string][] =
    mode === 'gamepad'
      ? [
          [<span className={k}>Левый стик</span>, 'бег'],
          [<span className={k}>{style === 'ps' ? 'R2 / L3' : 'RT / LS'}</span>, 'спринт (держи)'],
          [<span className={k}>{A}</span>, 'прыжок (два раза — сальто)'],
          [<span className={k}>{B}</span>, 'удар вниз в прыжке'],
          [<span className={k}>{X}</span>, 'говорить / включить'],
          [<span className={k}>Правый стик</span>, 'камера'],
          [<span className={k}>{style === 'ps' ? 'Options' : 'Start'}</span>, 'главное меню'],
        ]
      : mode === 'touch'
        ? [
            [<span className={k}>Джойстик</span>, 'бег (слева)'],
            [<span className={k}>СПРИНТ</span>, 'касание — вкл/выкл, удержание — бег'],
            [<span className={k}>ПРЫЖОК</span>, 'два раза подряд — сальто'],
            [<span className={k}>УДАР</span>, 'удар вниз в прыжке'],
            [<span className={k}>💬</span>, 'говорить / включить'],
            [<span className={k}>Свободный палец</span>, 'камера'],
          ]
        : [
            [<span className={k}>WASD</span>, 'бег'],
            [<span className={k}>Shift</span>, 'спринт (держи)'],
            [<span className={k}>Пробел</span>, 'прыжок (два раза — сальто)'],
            [<span className={k}>X · C</span>, 'удар вниз в прыжке'],
            [<span className={k}>E</span>, 'говорить / включить'],
            [<span className={k}>Мышь · Q R</span>, 'камера'],
            [<span className={k}>M · Esc</span>, 'звук · главное меню'],
          ]
  return (
    <div className="rounded-2xl bg-white/5 px-4 py-3">
      <div className="mb-1.5 text-xs tracking-[0.25em] text-white/60">УПРАВЛЕНИЕ</div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {rows.map(([key, text], i) => (
          <div key={i} className="flex items-center gap-2">
            {key}
            <span className="text-white/80">{text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SettingsPanel({ settings, onChange, fs, inputMode, padStyle, hasProgress, packets, onWipe, onBack, navRef }: Props) {
  const rows: RowId[] = ['music', 'sfx', 'sens', 'vibe', ...(fs.supported ? (['fs'] as RowId[]) : []), 'wipe', 'back']
  const [focus, setFocus] = useState(0)
  const [armed, setArmed] = useState(false)
  const armTimer = useRef<number | null>(null)
  const cur = rows[Math.min(focus, rows.length - 1)]

  useEffect(
    () => () => {
      if (armTimer.current) window.clearTimeout(armTimer.current)
    },
    [],
  )

  const disarm = () => {
    setArmed(false)
    if (armTimer.current) window.clearTimeout(armTimer.current)
  }
  const wipe = () => {
    if (!hasProgress) return
    if (!armed) {
      setArmed(true)
      if (armTimer.current) window.clearTimeout(armTimer.current)
      armTimer.current = window.setTimeout(() => setArmed(false), 4000)
      return
    }
    disarm()
    onWipe()
  }
  const step = (id: RowId, dir: number) => {
    if (id === 'music') onChange({ music: Math.min(1, Math.max(0, Math.round((settings.music + dir * 0.1) * 100) / 100)) })
    else if (id === 'sfx') onChange({ sfx: Math.min(1, Math.max(0, Math.round((settings.sfx + dir * 0.1) * 100) / 100)) })
    else if (id === 'sens') onChange({ camSens: Math.min(1.5, Math.max(0.5, Math.round((settings.camSens + dir * 0.1) * 100) / 100)) })
    else if (id === 'vibe') onChange({ vibration: dir > 0 })
    else if (id === 'fs') {
      if ((dir > 0) !== fs.active) fs.toggle()
    }
  }

  navRef.current = (d) => {
    if (d === 'up') {
      disarm()
      setFocus((f) => Math.max(0, f - 1))
    } else if (d === 'down') {
      disarm()
      setFocus((f) => Math.min(rows.length - 1, f + 1))
    } else if (d === 'left') step(cur, -1)
    else if (d === 'right') step(cur, 1)
    else if (d === 'back') onBack()
    else if (d === 'confirm') {
      if (cur === 'vibe') onChange({ vibration: !settings.vibration })
      else if (cur === 'fs') fs.toggle()
      else if (cur === 'wipe') wipe()
      else if (cur === 'back') onBack()
    }
  }

  const at = (id: RowId) => cur === id
  const hover = (id: RowId) => () => {
    const i = rows.indexOf(id)
    if (i >= 0 && i !== focus) {
      disarm()
      setFocus(i)
    }
  }
  const valCls = 'w-14 shrink-0 text-right text-base tabular-nums text-[#ffd93b]'

  return (
    <div className="anim-pop pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0c0838]/60 p-2 backdrop-blur-sm sm:p-4">
      <div
        className="relative flex max-h-[96vh] w-[min(96vw,680px)] flex-col overflow-hidden rounded-[28px] border-[5px] border-white bg-[#120c46]/95 shadow-2xl"
        role="dialog"
        aria-label="Настройки"
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
          <h2 className="title-main text-4xl leading-none sm:text-5xl">НАСТРОЙКИ</h2>
          <button
            onClick={onBack}
            className="flex h-10 w-10 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#2b2090] text-lg shadow-[0_4px_0_#1d1458] hover:brightness-125 active:translate-y-0.5"
            aria-label="Закрыть"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-2 overflow-y-auto overscroll-contain px-4 pb-4 pt-1" style={{ touchAction: 'pan-y' }}>
          <div className="px-1 pt-1 text-xs tracking-[0.25em] text-white/60">ЗВУК</div>
          <Row stack active={at('music')} onHover={hover('music')} title="♪ Громкость музыки" hint="фоновый саундтрек">
            <Slider value={settings.music} min={0} max={1} onChange={(v) => onChange({ music: v })} label="Громкость музыки" />
            <span className={valCls}>{pct(settings.music)}</span>
          </Row>
          <Row stack active={at('sfx')} onHover={hover('sfx')} title="🔊 Громкость эффектов" hint="звуковые эффекты: прыжки, ящики, шаги">
            <Slider value={settings.sfx} min={0} max={1} onChange={(v) => onChange({ sfx: v })} label="Громкость эффектов" />
            <span className={valCls}>{pct(settings.sfx)}</span>
          </Row>
          <div className="px-1 pt-1 text-xs tracking-[0.25em] text-white/60">ИГРА</div>
          <Row stack active={at('sens')} onHover={hover('sens')} title="Чувствительность камеры">
            <Slider value={settings.camSens} min={0.5} max={1.5} onChange={(v) => onChange({ camSens: v })} label="Чувствительность камеры" />
            <span className={valCls}>{pct(settings.camSens)}</span>
          </Row>
          <Row
            active={at('vibe')}
            onHover={hover('vibe')}
            onClick={() => onChange({ vibration: !settings.vibration })}
            title="Вибрация"
            hint="геймпад и телефон"
          >
            <Switch on={settings.vibration} />
          </Row>
          {fs.supported && (
            <Row active={at('fs')} onHover={hover('fs')} onClick={fs.toggle} title="Полный экран">
              <Switch on={fs.active} />
            </Row>
          )}

          <ControlsHelp mode={inputMode} style={padStyle} />

          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
            <button
              onClick={wipe}
              onMouseEnter={hover('wipe')}
              disabled={!hasProgress}
              className={`game-font flex-1 rounded-full border-4 px-4 py-2 text-sm shadow-[0_5px_0_#1d1458] transition active:translate-y-1 sm:text-base ${
                !hasProgress
                  ? 'cursor-not-allowed border-[#1d1458] bg-white/10 text-white/40'
                  : armed
                    ? 'border-[#1d1458] bg-gradient-to-b from-[#ff8a7a] to-[#e0453a] text-white'
                    : 'border-[#1d1458] bg-[#2b2090] text-white hover:brightness-125'
              } ${at('wipe') ? 'ring-4 ring-[#ffd93b]' : ''}`}
            >
              {!hasProgress ? 'НЕТ СОХРАНЕНИЯ' : armed ? `ТОЧНО? УДАЛИТЬ ПРОГРЕСС (${packets.toLocaleString('ru-RU')} ПАКЕТОВ)` : 'УДАЛИТЬ СОХРАНЕНИЕ'}
            </button>
            <button
              onClick={onBack}
              onMouseEnter={hover('back')}
              className={`game-font rounded-full border-4 border-[#1d1458] bg-gradient-to-b from-[#7dff9a] to-[#1fc95a] px-8 py-2 text-base text-[#0d3a1c] shadow-[0_5px_0_#157a3a] transition hover:brightness-110 active:translate-y-1 sm:text-lg ${
                at('back') ? 'ring-4 ring-[#ffd93b]' : ''
              }`}
            >
              ГОТОВО
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
