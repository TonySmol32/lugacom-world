import { useEffect, useState } from 'react'

export const isTouchDevice = () =>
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

export async function exitFullscreen() {
  const d = document as FsDoc
  try {
    if (fsActive()) {
      await (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.())
      ;(screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.()
    }
  } catch {
    /* ignore */
  }
}

async function toggleFullscreen() {
  try {
    if (fsActive()) {
      await exitFullscreen()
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

export interface FullscreenApi {
  active: boolean
  supported: boolean
  toggle: () => void
}

export function useFullscreen(): FullscreenApi {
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
