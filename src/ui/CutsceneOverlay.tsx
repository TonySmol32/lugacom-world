import type { InputMode, PadStyle } from '../game/input'

/** Высота чёрных полос «кино» */
export const BAR = 'clamp(34px, 9vh, 84px)'

export function CutsceneOverlay({ active, onSkip, mode, style }: { active: boolean; onSkip: () => void; mode: InputMode; style: PadStyle }) {
  const label = mode === 'touch' ? 'Пропустить' : mode === 'gamepad' ? `Пропустить · ${style === 'ps' ? '○' : 'B'}` : 'Пропустить · Esc'
  return (
    <>
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-[25] bg-black transition-transform duration-700 ease-out"
        style={{ height: BAR, transform: active ? 'translateY(0)' : 'translateY(-101%)' }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[25] bg-black transition-transform duration-700 ease-out"
        style={{ height: BAR, transform: active ? 'translateY(0)' : 'translateY(101%)' }}
      />
      {active && (
        <button
          onClick={onSkip}
          className="game-font anim-pop absolute z-[26] flex items-center gap-2 rounded-full border-[3px] border-white/70 bg-black/55 px-4 text-sm text-white shadow-lg backdrop-blur-sm transition hover:bg-white/20 active:scale-95 sm:text-base"
          style={{
            bottom: `calc(${BAR} * 0.5 - 17px)`,
            right: 'max(14px, calc(env(safe-area-inset-right) + 8px))',
            height: 34,
          }}
          aria-label="Пропустить катсцену"
        >
          {label}
          <span aria-hidden>▶▶</span>
        </button>
      )}
    </>
  )
}
