import * as THREE from 'three'
import { Q } from './quality'

/** Рисует текстуру попиксельно (без сглаживания) + лёгкий шум яркости, как «воксели» на референсе */
export function pixelTexture(
  w: number,
  h: number,
  paint: (x: number, y: number) => number | null,
  jitter = 0.07,
  seed = 1,
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const img = g.createImageData(w, h)
  let s = seed * 9301 + 49297
  const r = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const col = paint(x, y)
      const i = (y * w + x) * 4
      if (col === null) {
        img.data[i + 3] = 0
        continue
      }
      const k = 1 - jitter + r() * jitter * 2
      img.data[i] = Math.min(255, ((col >> 16) & 255) * k)
      img.data[i + 1] = Math.min(255, ((col >> 8) & 255) * k)
      img.data[i + 2] = Math.min(255, (col & 255) * k)
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.magFilter = THREE.NearestFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = Q.aniso
  return t
}

export function pixMat(tex: THREE.Texture, transparent = false): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ map: tex, transparent, alphaTest: transparent ? 0.5 : 0 })
}

export interface TaperOpts {
  top?: number // масштаб ширины (x) наверху
  bottom?: number
  front?: number // масштаб ширины спереди (+z)
  back?: number
  topZ?: number // масштаб глубины наверху
  bottomZ?: number
}

/** Бокс, у которого грани сведены «клином» — даёт гранёную low-poly форму как на арте */
export function taperGeo(w: number, h: number, d: number, o: TaperOpts = {}): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const p = g.attributes.position
  const { top = 1, bottom = 1, front = 1, back = 1, topZ = 1, bottomZ = 1 } = o
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const sy = y > 0 ? top : bottom
    const sz = z > 0 ? front : back
    p.setX(i, x * sy * sz)
    p.setZ(i, z * (y > 0 ? topZ : bottomZ))
  }
  g.computeVertexNormals()
  return g
}

export function pointInPoly(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Повёрнутый эллипс: возвращает true, если точка внутри */
export function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number, ang: number): boolean {
  const dx = x - cx
  const dy = y - cy
  const ca = Math.cos(ang)
  const sa = Math.sin(ang)
  const u = dx * ca + dy * sa
  const v = -dx * sa + dy * ca
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1
}
