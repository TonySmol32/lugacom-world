import { useEffect, useRef, useState } from 'react'

/** Иконка пакета данных — кубик с «битами» */
export function PacketIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="pk-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9fbff" />
          <stop offset="1" stopColor="#7be9ff" />
        </linearGradient>
        <linearGradient id="pk-l" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3cc8f5" />
          <stop offset="1" stopColor="#1d7fe0" />
        </linearGradient>
        <linearGradient id="pk-r" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1fa6e8" />
          <stop offset="1" stopColor="#1650c4" />
        </linearGradient>
      </defs>
      <g strokeLinejoin="round" stroke="#12307a" strokeWidth="1.8">
        <path d="M16 3 28 9.5 16 16 4 9.5Z" fill="url(#pk-top)" />
        <path d="M4 9.5 16 16v13L4 22.5Z" fill="url(#pk-l)" />
        <path d="M28 9.5 16 16v13l12-6.5Z" fill="url(#pk-r)" />
      </g>
      <g fill="#ffffff" opacity="0.95">
        <rect x="7" y="14.5" width="2.2" height="2.2" rx="0.5" />
        <rect x="10.6" y="17.8" width="2.2" height="2.2" rx="0.5" />
        <rect x="19.5" y="19.5" width="2.2" height="2.2" rx="0.5" opacity="0.7" />
        <rect x="23" y="16.5" width="2.2" height="2.2" rx="0.5" opacity="0.7" />
      </g>
    </svg>
  )
}

/** Число «считает» к новому значению, а не меняется скачком */
function useCountUp(value: number) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = performance.now()
    const a = from.current
    if (a === value) return
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 380)
      const e = 1 - Math.pow(1 - k, 3)
      const v = Math.round(a + (value - a) * e)
      from.current = v
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return shown
}

/** Счётчик пакетов данных: иконка и общее количество — просто числом */
export function PacketCounter({ value, pulse }: { value: number; pulse: number }) {
  const shown = useCountUp(value)
  return (
    <div
      key={pulse}
      className={`flex w-fit items-center gap-2 rounded-full border-4 border-[#1d1458] bg-[#2b2090]/85 py-1 pl-2 pr-4 shadow-lg sm:gap-2.5 sm:py-1.5 sm:pl-2.5 sm:pr-5 ${pulse ? 'anim-bump' : ''}`}
      title="Пакеты данных"
      aria-label={`Пакетов данных: ${value}`}
    >
      <PacketIcon className="h-7 w-7 drop-shadow sm:h-9 sm:w-9" />
      <span className="min-w-[1.2ch] text-2xl tabular-nums leading-none outlined sm:text-3xl">{shown.toLocaleString('ru-RU')}</span>
    </div>
  )
}
