import * as THREE from 'three'
import { Q } from './quality'
import type { KioskPattern } from './fairLayout'

export const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0')

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = Q.aniso
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Праздничная роспись киоска: полосы / клетка / горошек / зигзаг в двух цветах */
export function patternTexture(kind: KioskPattern, a: number, b: number) {
  const A = css(a)
  const B = css(b)
  return canvasTex(128, 128, (g) => {
    g.fillStyle = B
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = A
    if (kind === 'stripes') {
      for (let i = 0; i < 4; i++) g.fillRect(i * 32, 0, 16, 128)
    } else if (kind === 'checks') {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2 === 0) g.fillRect(x * 32, y * 32, 32, 32)
    } else if (kind === 'dots') {
      g.fillStyle = A
      g.fillRect(0, 0, 128, 128)
      g.fillStyle = B
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          g.beginPath()
          g.arc(x * 32 + 16 + (y % 2 ? 16 : 0), y * 32 + 16, 9, 0, Math.PI * 2)
          g.fill()
        }
    } else {
      g.fillStyle = A
      g.fillRect(0, 0, 128, 128)
      g.fillStyle = B
      for (let row = 0; row < 4; row++) {
        g.beginPath()
        const y0 = row * 32 + 4
        g.moveTo(0, y0 + 24)
        for (let x = 0; x <= 128; x += 32) {
          g.lineTo(x + 16, y0)
          g.lineTo(x + 32, y0 + 24)
        }
        g.lineTo(128, y0 + 32)
        g.lineTo(0, y0 + 32)
        g.closePath()
        g.fill()
      }
    }
    g.strokeStyle = 'rgba(0,0,0,0.12)'
    g.lineWidth = 3
    g.strokeRect(0, 0, 128, 128)
  })
}

/** Полоски навеса: чередование двух цветов вдоль окружности (повторяется по u) */
export function awningTexture(a: number, b: number) {
  return canvasTex(64, 8, (g) => {
    g.fillStyle = css(a)
    g.fillRect(0, 0, 32, 8)
    g.fillStyle = css(b)
    g.fillRect(32, 0, 32, 8)
  })
}

/** «Леденцовые» наклонные полосы для столба */
export function candyTexture(a: number, b: number) {
  return canvasTex(64, 64, (g) => {
    g.fillStyle = css(b)
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = css(a)
    for (let i = -1; i < 3; i++) {
      g.beginPath()
      g.moveTo(0, i * 32)
      g.lineTo(64, i * 32 + 32 + 0)
      g.lineTo(64, i * 32 + 48)
      g.lineTo(0, i * 32 + 16)
      g.closePath()
      g.fill()
    }
  })
}

/** Ящик с нарисованным золотым ключом */
export function keyCrateTexture() {
  return canvasTex(
    256,
    256,
    (g) => {
      g.fillStyle = '#c28d54'
      g.fillRect(0, 0, 256, 256)
      for (let y = 0; y < 256; y += 43) {
        g.fillStyle = 'rgba(70,40,15,0.35)'
        g.fillRect(0, y, 256, 3)
      }
      g.strokeStyle = '#6b4423'
      g.lineWidth = 26
      g.strokeRect(13, 13, 230, 230)
      // табличка
      g.fillStyle = '#2b2090'
      g.beginPath()
      g.roundRect(50, 50, 156, 156, 22)
      g.fill()
      g.strokeStyle = '#ffd84a'
      g.lineWidth = 8
      g.stroke()
      // ключ
      g.save()
      g.translate(128, 128)
      g.rotate(-Math.PI / 4)
      g.fillStyle = '#ffd84a'
      g.strokeStyle = '#a56a00'
      g.lineWidth = 5
      g.beginPath()
      g.arc(-42, 0, 26, 0, Math.PI * 2)
      g.arc(-42, 0, 11, 0, Math.PI * 2, true)
      g.fill('evenodd')
      g.stroke()
      g.fillRect(-18, -8, 78, 16)
      g.strokeRect(-18, -8, 78, 16)
      g.fillRect(36, 8, 12, 22)
      g.strokeRect(36, 8, 12, 22)
      g.fillRect(54, 8, 10, 16)
      g.strokeRect(54, 8, 10, 16)
      g.restore()
      g.fillStyle = '#d8d8e0'
      for (const [x, y] of [[26, 26], [230, 26], [26, 230], [230, 230]]) {
        g.beginPath()
        g.arc(x, y, 7, 0, Math.PI * 2)
        g.fill()
      }
    },
    false,
  )
}

/** Вертикальный световой столб: ярко внизу, растворяется вверх */
export function beamTexture() {
  return canvasTex(
    8,
    128,
    (g) => {
      const grd = g.createLinearGradient(0, 128, 0, 0)
      grd.addColorStop(0, 'rgba(255,255,255,0.95)')
      grd.addColorStop(0.35, 'rgba(255,255,255,0.45)')
      grd.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grd
      g.fillRect(0, 0, 8, 128)
    },
    false,
  )
}
