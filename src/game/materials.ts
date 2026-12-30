import * as THREE from 'three'

let noise: THREE.CanvasTexture | null = null

/** Мелкий «пиксельный» шум — даёт вокселям фактуру как на референсе */
export function noiseTexture(): THREE.CanvasTexture {
  if (noise) return noise
  const s = 24
  const c = document.createElement('canvas')
  c.width = c.height = s
  const g = c.getContext('2d')!
  const img = g.createImageData(s, s)
  for (let i = 0; i < s * s; i++) {
    const v = 218 + Math.floor(Math.random() * 38)
    img.data[i * 4] = v
    img.data[i * 4 + 1] = v
    img.data[i * 4 + 2] = v
    img.data[i * 4 + 3] = 255
  }
  g.putImageData(img, 0, 0)
  noise = new THREE.CanvasTexture(c)
  noise.magFilter = THREE.NearestFilter
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping
  noise.colorSpace = THREE.SRGBColorSpace
  return noise
}

const cache = new Map<string, THREE.MeshLambertMaterial>()

export interface MatOpts {
  emissive?: number
  ei?: number
  flat?: boolean
  plain?: boolean
  vertexColors?: boolean
  transparent?: boolean
  opacity?: number
  side?: THREE.Side
}

export function mat(color: number, o: MatOpts = {}): THREE.MeshLambertMaterial {
  const key = `${color}|${o.emissive ?? ''}|${o.ei ?? ''}|${o.flat ?? ''}|${o.plain ?? ''}|${o.vertexColors ?? ''}|${o.transparent ?? ''}|${o.opacity ?? ''}|${o.side ?? ''}`
  const hit = cache.get(key)
  if (hit) return hit
  const m = new THREE.MeshLambertMaterial({
    color,
    map: o.plain ? null : noiseTexture(),
    flatShading: o.flat ?? false,
    vertexColors: o.vertexColors ?? false,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.ei ?? 1,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide,
  })
  cache.set(key, m)
  return m
}

export function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  parent?: THREE.Object3D,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o))
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  if (parent) parent.add(m)
  return m
}

export function mesh(
  geo: THREE.BufferGeometry,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  parent?: THREE.Object3D,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat(color, o))
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  if (parent) parent.add(m)
  return m
}

export function makeTextSprite(
  text: string,
  opts: { color?: string; bg?: string; size?: number; border?: string } = {},
): THREE.Sprite {
  const size = opts.size ?? 44
  const font = `900 ${size}px Nunito, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  g.font = font
  const tw = Math.ceil(g.measureText(text).width)
  const padX = opts.bg ? 28 : 12
  const padY = opts.bg ? 14 : 8
  c.width = tw + padX * 2
  c.height = size + padY * 2
  const g2 = c.getContext('2d')!
  g2.font = font
  g2.textAlign = 'center'
  g2.textBaseline = 'middle'
  if (opts.bg) {
    g2.fillStyle = opts.bg
    const r = c.height / 2
    g2.beginPath()
    g2.moveTo(r, 0)
    g2.lineTo(c.width - r, 0)
    g2.arc(c.width - r, r, r, -Math.PI / 2, Math.PI / 2)
    g2.lineTo(r, c.height)
    g2.arc(r, r, r, Math.PI / 2, -Math.PI / 2)
    g2.fill()
    if (opts.border) {
      g2.lineWidth = 4
      g2.strokeStyle = opts.border
      g2.stroke()
    }
  } else {
    g2.lineWidth = 8
    g2.strokeStyle = 'rgba(0,0,0,0.55)'
    g2.lineJoin = 'round'
    g2.strokeText(text, c.width / 2, c.height / 2 + 2)
  }
  g2.fillStyle = opts.color ?? '#fff'
  g2.fillText(text, c.width / 2, c.height / 2 + 2)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }),
  )
  const hUnits = 0.5
  sp.scale.set((c.width / c.height) * hUnits, hUnits, 1)
  sp.userData.aspect = c.width / c.height
  return sp
}

export function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v))
}
export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export function lerpAngle(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
