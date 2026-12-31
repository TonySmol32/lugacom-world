import * as THREE from 'three'
import { box, clamp, mat, mesh, rng, smooth } from './materials'
import { PacketField, glowTexture } from './packets'
import { FONT, hash, woodSignTexture, type Collider, type CrateHit, type World } from './level'
import { OccluderFader } from './camFade'
import { buildQuest } from './fairQuest'
import { awningTexture, candyTexture, css, keyCrateTexture, patternTexture } from './fairTex'
import {
  ARCH_Z,
  CRATES,
  DECK,
  DECK_Y,
  STAIRS,
  STAIR_RISE,
  FAIR_R,
  FAIR_SPAWN,
  KIOSKS,
  KIOSK_R,
  LAMP_R,
  SHOPS,
  TREE_R,
  fairHeight,
  fairWalkable,
  localToWorld,
  nearQuest,
  polar,
  rad,
  type KioskDef,
  type ShopDef,
} from './fairLayout'

// =====================================================================
//  «Ярмарка Интернет» — деревенская площадь в мире интернета. Это хаб.
// =====================================================================

type Upd = (t: number, dt: number, focus: THREE.Vector3) => void

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** плитка / брусчатка с лёгким разбросом оттенков */
function tileTexture(c1: string, c2: string, mortar: string, n: number, seed: number, brick = false) {
  return tex(
    256,
    256,
    (g) => {
      const r = rng(seed)
      const A = new THREE.Color(c1)
      const B = new THREE.Color(c2)
      const cell = 256 / n
      g.fillStyle = mortar
      g.fillRect(0, 0, 256, 256)
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const off = brick && y % 2 ? cell / 2 : 0
          g.fillStyle = A.clone().lerp(B, r()).getStyle()
          for (const dx of off ? [off, off - 256] : [0]) {
            const px = x * cell + dx + 2
            const py = y * cell + 2
            g.fillRect(px, py, cell - 4, cell - 4)
            g.fillStyle = 'rgba(255,255,255,0.16)'
            g.fillRect(px, py, cell - 4, 2)
            g.fillStyle = A.clone().lerp(B, r()).getStyle()
          }
        }
      }
    },
    true,
  )
}

function emblemTexture() {
  return tex(512, 512, (g) => {
    const cx = 256
    g.fillStyle = '#ffd84a'
    g.beginPath()
    g.arc(cx, cx, 256, 0, Math.PI * 2)
    g.fill()
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? '#ff5fa8' : '#59e0ff'
      g.beginPath()
      g.moveTo(cx, cx)
      g.arc(cx, cx, 238, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#1d3fd6'
    g.beginPath()
    g.arc(cx, cx, 176, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#ffffff'
    g.lineWidth = 22
    g.lineCap = 'round'
    for (const r of [60, 110, 160]) {
      g.beginPath()
      g.arc(cx, cx + 70, r, Math.PI * 1.22, Math.PI * 1.78)
      g.stroke()
    }
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(cx, cx + 70, 20, 0, Math.PI * 2)
    g.fill()
  })
}

function crateTexture() {
  return tex(256, 256, (g) => {
    g.fillStyle = '#c28d54'
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 43) {
      g.fillStyle = 'rgba(70,40,15,0.35)'
      g.fillRect(0, y, 256, 3)
    }
    g.strokeStyle = '#6b4423'
    g.lineWidth = 26
    g.strokeRect(13, 13, 230, 230)
    g.lineWidth = 16
    g.beginPath()
    g.moveTo(20, 20)
    g.lineTo(236, 236)
    g.moveTo(236, 20)
    g.lineTo(20, 236)
    g.stroke()
    g.fillStyle = '#1b2a6b'
    g.fillRect(78, 98, 100, 60)
    g.strokeStyle = '#59e0ff'
    g.lineWidth = 5
    g.strokeRect(78, 98, 100, 60)
    g.fillStyle = '#9ff3ff'
    g.font = '800 22px monospace'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('1011', 128, 118)
    g.fillText('0100', 128, 142)
    g.fillStyle = '#d8d8e0'
    for (const [x, y] of [[26, 26], [230, 26], [26, 230], [230, 230]]) {
      g.beginPath()
      g.arc(x, y, 7, 0, Math.PI * 2)
      g.fill()
    }
  })
}

function noticeTexture(lines: string[], w: number, h: number, bg: string, fg: string, border: string) {
  return tex(w, h, (g) => {
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    g.strokeStyle = border
    g.lineWidth = 10
    g.strokeRect(10, 10, w - 20, h - 20)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const lh = (h - 40) / lines.length
    lines.forEach((ln, i) => {
      let fs = i === 0 ? lh * 0.72 : lh * 0.56
      g.font = `900 ${fs}px ${FONT}`
      const mw = g.measureText(ln).width
      if (mw > w - 60) {
        fs = (fs * (w - 60)) / mw
        g.font = `900 ${fs}px ${FONT}`
      }
      g.fillStyle = i === 0 ? '#ffe14a' : fg
      g.fillText(ln, w / 2, 20 + lh * (i + 0.5) + 2)
    })
  })
}

// ---------------------------------------------------------------- киоск
function buildKiosk(k: KioskDef): THREE.Group {
  const g = new THREE.Group()
  const WOOD = 0x7a4a2c
  const patMat = (rx: number, ry: number) => {
    const t = patternTexture(k.pattern, k.c1, k.c2)
    t.repeat.set(rx, ry)
    return new THREE.MeshLambertMaterial({ map: t })
  }
  const shade = (c: number, f: number) => new THREE.Color(c).multiplyScalar(f).getHex()
  const solid = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    b.position.set(x, y, z)
    b.castShadow = b.receiveShadow = true
    g.add(b)
    return b
  }

  // платформа с яркой каймой
  box(3.6, 0.16, 2.8, 0x9a6a44, 0, 0.08, 0, g)
  box(3.72, 0.1, 0.12, k.c1, 0, 0.13, 1.42, g, { plain: true })
  for (const sx of [-1, 1]) box(0.12, 0.1, 2.8, k.c1, sx * 1.83, 0.13, 0, g, { plain: true })
  // расписные стенки
  solid(3.3, 2.5, 0.14, patMat(3, 2.5), 0, 1.41, -1.2)
  for (const sx of [-1, 1]) solid(0.12, 2.5, 2.3, patMat(2.2, 2.5), sx * 1.6, 1.41, -0.05)
  // верхний пояс стенок в цвет навеса
  box(3.4, 0.14, 0.2, k.c1, 0, 2.62, -1.2, g, { plain: true })
  for (const sx of [-1, 1]) box(0.2, 0.14, 2.4, k.c2, sx * 1.6, 2.62, -0.05, g, { plain: true })
  // столбы-«леденцы»
  const candy = candyTexture(k.c1, k.c2)
  candy.repeat.set(1, 3)
  const candyMat = new THREE.MeshLambertMaterial({ map: candy })
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 10), candyMat)
    post.position.set(sx * 1.7, 1.5, 1.38)
    post.castShadow = true
    g.add(post)
    mesh(new THREE.SphereGeometry(0.17, 10, 8), 0xffd84a, sx * 1.7, 2.98, 1.38, g, { emissive: 0xffc400, ei: 0.45, plain: true })
  }
  // прилавок: цветной низ, расписная вставка, светлая столешница
  box(3.3, 0.95, 0.62, k.c1, 0, 0.62, 0.9, g, { plain: true })
  const front = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.6), patMat(5, 1))
  front.position.set(0, 0.6, 1.215)
  g.add(front)
  box(3.4, 0.12, 0.7, k.c2, 0, 0.18, 0.9, g, { plain: true })
  box(3.5, 0.09, 0.84, 0xf6e6bd, 0, 1.12, 0.9, g)
  box(3.52, 0.08, 0.1, k.c2, 0, 1.08, 1.33, g, { plain: true })

  // бочкообразный полосатый навес
  const R = 1.85
  const L = 3.2
  const archGeo = new THREE.CylinderGeometry(R, R, L, 28, 1, true, Math.PI / 2, Math.PI)
  archGeo.rotateX(Math.PI / 2)
  const aw = awningTexture(k.c1, k.c2)
  aw.repeat.set(4, 1)
  const awning = new THREE.Mesh(archGeo, new THREE.MeshLambertMaterial({ map: aw, side: THREE.DoubleSide }))
  awning.scale.y = 0.5
  awning.position.set(0, 2.72, 0.35)
  awning.castShadow = awning.receiveShadow = true
  g.add(awning)
  // фестоны по переднему краю + огоньки
  const zf = 0.35 + L / 2
  const bulbCols = [0xfff2a0, 0xff7ab8, 0x9fffd8, 0xffffff]
  for (let j = 0; j < 8; j++) {
    const t0 = Math.PI / 2 + (Math.PI * j) / 8
    const t1 = Math.PI / 2 + (Math.PI * (j + 1)) / 8
    const tm = (t0 + t1) / 2
    const x0 = R * Math.sin(t0)
    const x1 = R * Math.sin(t1)
    const rad = (Math.abs(x0 - x1) / 2) * 0.97
    const sc = new THREE.Mesh(new THREE.CircleGeometry(rad, 12, Math.PI, Math.PI), new THREE.MeshLambertMaterial({ color: j % 2 ? k.c2 : k.c1, side: THREE.DoubleSide }))
    const cx = R * Math.sin(tm)
    const cy = 2.72 - 0.5 * R * Math.cos(tm)
    sc.position.set(cx, cy - 0.03, zf)
    g.add(sc)
    mesh(new THREE.SphereGeometry(0.055, 6, 5), bulbCols[j % bulbCols.length], cx, cy - rad - 0.05, zf + 0.02, g, { emissive: bulbCols[j % bulbCols.length], ei: 1.2, plain: true }).castShadow = false
  }
  // флагшток с вымпелом на макушке
  box(0.05, 1.15, 0.05, 0xf4efe0, 0, 4.15, 0.35, g, { plain: true })
  mesh(new THREE.SphereGeometry(0.1, 8, 6), 0xffd84a, 0, 4.76, 0.35, g, { emissive: 0xffc400, ei: 0.6, plain: true })
  const pennant = new THREE.Mesh(new THREE.CircleGeometry(0.34, 3), new THREE.MeshLambertMaterial({ color: k.c1, side: THREE.DoubleSide }))
  pennant.rotation.set(0, Math.PI / 2, 0)
  pennant.position.set(0, 4.5, 0.35)
  g.add(pennant)
  const pennant2 = new THREE.Mesh(new THREE.CircleGeometry(0.22, 3), new THREE.MeshLambertMaterial({ color: k.c2, side: THREE.DoubleSide }))
  pennant2.rotation.set(0, Math.PI / 2, 0)
  pennant2.position.set(0, 4.22, 0.35)
  g.add(pennant2)
  // вывеска на яркой доске
  for (const sx of [-1, 1]) box(0.1, 1.6, 0.1, WOOD, sx * 1.2, 3.25, -1.0, g)
  box(2.95, 0.8, 0.1, k.c2, 0, 4.18, -1.0, g, { plain: true })
  const signMat = new THREE.MeshBasicMaterial({ map: woodSignTexture(k.sign, 512, 102, 70, '#ffe9a8', css(shade(k.c1, 0.62))) })
  const sg = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.55), signMat)
  sg.position.set(0, 4.18, -0.94)
  g.add(sg)
  // та же надпись с обратной стороны — киоски стоят лицом к центру, а с внешней стороны кольца тоже ходят
  const sgBack = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.55), signMat)
  sgBack.position.set(0, 4.18, -1.06)
  sgBack.rotation.y = Math.PI
  g.add(sgBack)
  for (const sx of [-1, 1]) mesh(new THREE.SphereGeometry(0.09, 8, 6), 0xffd84a, sx * 1.55, 4.18, -0.94, g, { emissive: 0xffc400, ei: 0.7, plain: true }).castShadow = false

  // товары на прилавке
  k.goods.forEach((c, i) => {
    const x = -1.15 + i * 0.77
    if (i % 2) mesh(new THREE.SphereGeometry(0.2, 8, 6), c, x, 1.37, 0.9, g, { emissive: c, ei: 0.2 })
    else box(0.36, 0.36, 0.36, c, x, 1.34, 0.9, g, { emissive: c, ei: 0.15 })
  })
  // табличка «скоро»
  const note = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.4), new THREE.MeshBasicMaterial({ map: woodSignTexture('СКОРО!', 320, 120, 62, '#ffffff', '#b3262e') }))
  note.position.set(0, 0.62, 1.225)
  g.add(note)
  return g
}

// ---------------------------------------------------------------- магазин
const W = 9
const D = 6.4
const H = 4.5
const BASE = 0.35

function buildShop(d: ShopDef): THREE.Group {
  const g = new THREE.Group()
  const WOOD = 0x7a4a2c
  const roofDark = new THREE.Color(d.roof).multiplyScalar(0.7).getHex()
  box(W + 0.7, BASE, D + 0.7, 0xa9adc4, 0, BASE / 2, 0, g)
  box(W, H, D, d.wall, 0, BASE + H / 2, 0, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.4, H + 0.05, 0.4, WOOD, (sx * W) / 2, BASE + H / 2, (sz * D) / 2, g)
  // крыша
  const pitch = 0.5
  const half = D / 2 + 0.9
  const slopeLen = half / Math.cos(pitch)
  const rise = half * Math.tan(pitch)
  const eaveY = BASE + H + 0.05
  for (const sz of [-1, 1]) {
    const sl = box(W + 1.2, 0.3, slopeLen, d.roof, 0, eaveY + rise / 2, (sz * half) / 2, g)
    sl.rotation.x = sz * pitch
  }
  box(W + 1.3, 0.24, 0.6, roofDark, 0, eaveY + rise + 0.08, 0, g)
  const tri = new THREE.Shape()
  tri.moveTo(-D / 2, 0)
  tri.lineTo(D / 2, 0)
  tri.lineTo(0, (D / 2) * Math.tan(pitch))
  tri.closePath()
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }), mat(d.wall, { flat: true }))
    m.rotation.y = Math.PI / 2
    m.position.set(sx > 0 ? W / 2 - 0.3 : -W / 2, BASE + H, 0)
    m.castShadow = m.receiveShadow = true
    g.add(m)
  }
  box(0.8, 1.8, 0.8, 0x8d8aa8, 2.6, eaveY + 1.9, -1.2, g)
  box(1.0, 0.18, 1.0, 0x6f6c88, 2.6, eaveY + 2.85, -1.2, g)

  const fz = D / 2
  // вывеска
  box(6.9, 1.1, 0.16, 0x4a2a14, 0, BASE + H - 0.62, fz + 0.1, g)
  const sg = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 0.98), new THREE.MeshBasicMaterial({ map: woodSignTexture(d.name, 1100, 164, 104, '#ffe9a8') }))
  sg.position.set(0, BASE + H - 0.62, fz + 0.19)
  g.add(sg)
  for (const sx of [-1, 1]) box(0.22, 0.22, 0.12, 0xffd84a, sx * 3.25, BASE + H - 0.62, fz + 0.2, g, { emissive: 0xffc400, ei: 0.5 })
  // дверь и табличка «ЗАКРЫТО»
  box(1.9, 2.65, 0.18, 0x5b3520, 0, BASE + 1.32, fz + 0.09, g)
  box(1.5, 2.35, 0.2, 0x9a5c32, 0, BASE + 1.28, fz + 0.1, g)
  box(0.14, 0.14, 0.14, 0xffd84a, 0.5, BASE + 1.2, fz + 0.24, g, { emissive: 0xffc400, ei: 0.4 })
  const closed = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.62), new THREE.MeshBasicMaterial({ map: woodSignTexture('ЗАКРЫТО', 420, 218, 84, '#ffffff', '#b3262e') }))
  closed.position.set(0, BASE + 1.75, fz + 0.23)
  closed.rotation.z = 0.05
  g.add(closed)
  // окна с полуопущенными жалюзи
  for (const sx of [-1, 1]) {
    const x = sx * 3.1
    const wy = BASE + 1.65
    box(2.1, 1.7, 0.16, WOOD, x, wy, fz + 0.08, g)
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshBasicMaterial({ color: 0x6f9fc4 }))
    glass.position.set(x, wy, fz + 0.17)
    g.add(glass)
    for (let i = 0; i < 4; i++) box(1.78, 0.13, 0.08, 0xf4efe0, x, wy + 0.5 - i * 0.18, fz + 0.2, g)
    box(2.3, 0.3, 0.5, d.accent, x, BASE + 0.72, fz + 0.38, g)
    const cols = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d]
    for (let k = 0; k < 6; k++) {
      const fl = mesh(new THREE.OctahedronGeometry(0.15, 0), cols[k % cols.length], x - 0.85 + k * 0.34, BASE + 0.98, fz + 0.4, g, { emissive: cols[k % cols.length], ei: 0.2 })
      fl.castShadow = false
    }
  }
  // полосатый навес над входом
  for (let i = 0; i < 12; i++) {
    const sl = box(0.75, 0.07, 1.65, i % 2 ? 0xffffff : d.accent, -4.12 + i * 0.75, 3.1, fz + 0.8, g)
    sl.rotation.x = 0.23
    box(0.75, 0.2, 0.06, i % 2 ? 0xffffff : d.accent, -4.12 + i * 0.75, 2.78, fz + 1.62, g)
  }
  for (const sx of [-1, 1]) box(0.18, 2.95, 0.18, WOOD, sx * 4.3, 1.5, fz + 1.55, g)
  // коврик
  box(1.6, 0.04, 0.9, d.accent, 0, BASE + 0.02, fz + 1.2, g)

  if (d.id === 'exchange') {
    // золотая отделка и большой вращающийся «пакет данных» над крышей
    box(W + 1.4, 0.16, 0.2, 0xffd84a, 0, eaveY + 0.02, fz + 0.9, g, { emissive: 0xffc400, ei: 0.3 })
    box(0.5, 0.5, 0.5, 0xffd84a, -4.2, BASE + H + 0.3, fz - 0.1, g, { emissive: 0xffc400, ei: 0.4 })
    box(0.5, 0.5, 0.5, 0xffd84a, 4.2, BASE + H + 0.3, fz - 0.1, g, { emissive: 0xffc400, ei: 0.4 })
  }
  return g
}

// ---------------------------------------------------------------- мир
export function buildFair(): World {
  const group = new THREE.Group()
  const colliders: Collider[] = []
  const camBlockers: World['camBlockers'] = []
  const updaters: Upd[] = []
  const rand = rng(2024)
  /** прозрачные преграды: здания и деревья между камерой и героем */
  const fader = new OccluderFader()

  const addCyl = (x: number, z: number, r: number) => colliders.push({ type: 'cyl', x, z, r, top: 1000, solid: true })

  // ---------------- рельеф ----------------
  {
    const SIZE = 280
    const N = 140
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, N, N)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const uv = geo.attributes.uv
    const colors = new Float32Array(pos.count * 3)
    const gA = new THREE.Color(0x3fb455)
    const gB = new THREE.Color(0x96ea62)
    const lawn = new THREE.Color(0x7be25a)
    const dark = new THREE.Color(0x1f8a52)
    const teal = new THREE.Color(0x2fc7a4)
    const rock = new THREE.Color(0x8d7a66)
    const c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const h = fairHeight(x, z)
      pos.setY(i, h)
      uv.setXY(i, uv.getX(i) * N * 0.5, uv.getY(i) * N * 0.5)
      const r = Math.hypot(x, z)
      const n = hash(Math.round(x * 0.8), Math.round(z * 0.8))
      c.copy(gA).lerp(gB, 0.25 + n * 0.5)
      c.lerp(teal, (Math.sin(x * 0.12 + 1) * Math.sin(z * 0.1) * 0.5 + 0.5) * 0.22)
      c.lerp(lawn, (1 - smooth(34, 50, r)) * 0.5)
      c.lerp(dark, smooth(52, 90, r) * 0.55)
      if (h > 9) c.lerp(rock, smooth(9, 16, h) * 0.45)
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    const m = new THREE.Mesh(geo, mat(0xffffff, { vertexColors: true, flat: true }))
    m.receiveShadow = true
    group.add(m)
  }

  // ---------------- брусчатка, аллеи, сцена ----------------
  const decalMat = (map: THREE.Texture) =>
    new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  {
    const cob = tileTexture('#dccfb6', '#bfae92', '#8e8270', 8, 11)
    cob.repeat.set(22, 22)
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(35, 72).rotateX(-Math.PI / 2), decalMat(cob))
    plaza.position.y = 0.02
    plaza.receiveShadow = true
    group.add(plaza)
    const curb = new THREE.Mesh(
      new THREE.RingGeometry(35, 35.7, 72).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0xa9adc4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    )
    curb.position.y = 0.03
    group.add(curb)

    const brickTex = tileTexture('#e9b887', '#cf8f5f', '#9b6a46', 6, 21, true)
    brickTex.colorSpace = THREE.SRGBColorSpace
    const avenue = (ang: number, r0: number, r1: number) => {
      const len = r1 - r0
      const geo = new THREE.PlaneGeometry(5.2, len).rotateX(-Math.PI / 2)
      const uv = geo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5.2 * 0.5, uv.getY(i) * len * 0.5)
      const m = new THREE.Mesh(geo, decalMat(brickTex))
      const mid = polar(ang, (r0 + r1) / 2)
      m.position.set(mid.x, 0.035, mid.z)
      m.rotation.y = Math.PI - rad(ang)
      m.receiveShadow = true
      group.add(m)
    }
    for (const s of SHOPS) avenue(s.ang, 3.4, 27.4)
    avenue(180, 3.4, 38.4)

    // сцена в центре
    const stage = mesh(new THREE.CylinderGeometry(3.8, 4.0, 0.36, 32), 0xb8bdd6, 0, 0.18, 0, group, { flat: true })
    stage.castShadow = false
    const emb = new THREE.Mesh(
      new THREE.CircleGeometry(3.55, 40).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: emblemTexture(), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    )
    emb.position.y = 0.375
    group.add(emb)
    colliders.push({ type: 'cyl', x: 0, z: 0, r: 4.0, top: 0.36, solid: false })
  }

  // ---------------- небо ----------------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x3f7dff) },
        mid: { value: new THREE.Color(0x9fdcff) },
        bot: { value: new THREE.Color(0xf2e4ff) },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
        void main(){ float h = clamp(vP.y,-0.3,1.0);
          vec3 c = mix(bot, mid, smoothstep(0.0,0.3,h));
          c = mix(c, top, smoothstep(0.25,0.95,h));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -10
  group.add(sky)
  {
    const sun = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshBasicMaterial({ color: 0xfff6c2, fog: false, depthWrite: false }))
    sun.position.set(-150, 210, -500)
    sun.lookAt(0, 0, 0)
    group.add(sun)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a8, fog: false, transparent: true, opacity: 0.6, depthWrite: false }))
    halo.scale.set(260, 260, 1)
    halo.position.copy(sun.position)
    group.add(halo)
    const clouds: THREE.Group[] = []
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xaab6e8, emissiveIntensity: 0.55, flatShading: true })
    for (let i = 0; i < 22; i++) {
      const cg = new THREE.Group()
      const n = 4 + Math.floor(rand() * 3)
      for (let k = 0; k < n; k++) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(5 + rand() * 5, 0), cloudMat)
        m.position.set(k * 7 - n * 3.5, rand() * 3, rand() * 4)
        m.scale.y = 0.6
        cg.add(m)
      }
      cg.position.set((rand() - 0.5) * 460, 60 + rand() * 30, (rand() - 0.5) * 460)
      cg.scale.setScalar(1.2 + rand())
      group.add(cg)
      clouds.push(cg)
    }
    updaters.push((_t, dt) => {
      for (const c of clouds) {
        c.position.x += dt * 1.2
        if (c.position.x > 240) c.position.x = -240
      }
    })
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + rand() * 0.2
      const dist = 190 + rand() * 70
      const h = 45 + rand() * 55
      const m = mesh(new THREE.ConeGeometry(30 + rand() * 22, h, 5), i % 3 === 0 ? 0xa88cf0 : 0x7fb4f0, Math.sin(a) * dist, h / 2 - 6, -Math.cos(a) * dist, group, { flat: true, plain: true })
      m.castShadow = false
      m.receiveShadow = false
    }
  }

  // ---------------- центральный столб с гирляндами ----------------
  const poleTop = new THREE.Vector3(0, 9.2, 0)
  {
    mesh(new THREE.CylinderGeometry(0.24, 0.34, 9, 10), 0xf4efe0, 0, 4.7, 0, group, { flat: true })
    for (let i = 0; i < 4; i++) box(0.5, 0.3, 0.5, i % 2 ? 0x59e0ff : 0xff5fa8, 0, 0.6 + i * 1.1, 0, group, { plain: true })
    const top = new THREE.Group()
    top.position.set(0, 9.9, 0)
    group.add(top)
    top.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })))
    const arcs: THREE.Mesh[] = []
    ;[0.55, 0.9, 1.25].forEach((r, i) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.08, 6, 24, 1.6),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0x19d6a0 : 0x59e0ff, transparent: true, toneMapped: false }),
      )
      m.rotation.z = Math.PI / 2 - 0.8
      m.position.y = 0.1
      top.add(m)
      arcs.push(m)
    })
    updaters.push((t) => {
      top.rotation.y = t * 0.9
      arcs.forEach((m, i) => ((m.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 4 - i * 0.9)) ** 2))
    })
    addCyl(0, 0, 0.5)
  }

  // ---------------- киоски ----------------
  for (const k of KIOSKS) {
    const g = buildKiosk(k)
    g.position.set(k.x, 0, k.z)
    g.rotation.y = k.rot
    group.add(g)
    colliders.push({ type: 'box', x: k.x, z: k.z, hw: 1.85, hd: 1.45, rot: k.rot, top: 1000, solid: true })
    fader.add(g, { kind: 'box', x: k.x, z: k.z, hw: 1.9, hd: 1.5, rot: k.rot, bottom: 0, top: 5.0 })
  }

  // ---------------- магазины ----------------
  for (const s of SHOPS) {
    const g = buildShop(s)
    g.position.set(s.x, 0, s.z)
    g.rotation.y = s.rot
    group.add(g)
    colliders.push({ type: 'box', x: s.x, z: s.z, hw: W / 2 + 0.35, hd: D / 2 + 0.35, rot: s.rot, top: 1000, solid: true })
    fader.add(g, { kind: 'box', x: s.x, z: s.z, hw: W / 2 + 0.6, hd: D / 2 + 0.5, rot: s.rot, bottom: 0, top: 8.3 })
    if (s.id === 'exchange') {
      // вращающийся пакет данных над обменником
      const cube = new THREE.Group()
      cube.position.set(s.x, 10.6, s.z)
      const core = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), new THREE.MeshBasicMaterial({ color: 0x8ff0ff, toneMapped: false }))
      const shell = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 1.9, 1.9),
        new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, toneMapped: false }),
      )
      cube.add(core, shell)
      group.add(cube)
      updaters.push((t) => {
        cube.rotation.set(0.5, t * 1.1, 0.3)
        cube.position.y = 10.6 + Math.sin(t * 2) * 0.25
      })
    }
  }

  // ---------------- фонари и гирлянды ----------------
  const flagList: { x: number; y: number; z: number; ry: number; col: number }[] = []
  const flagCols = [0xff5fa8, 0xffd84a, 0x59e0ff, 0x7dffb0, 0xb48cff, 0xff8a3d]
  const bunting = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const len = a.distanceTo(b)
    const n = Math.max(6, Math.round(len / 0.7))
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= n; i++) {
      const u = i / n
      pts.push(new THREE.Vector3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - Math.sin(u * Math.PI) * sag, a.z + (b.z - a.z) * u))
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2a1a50 })))
    const ry = Math.atan2(-(b.z - a.z), b.x - a.x)
    for (let i = 1; i < n; i++) flagList.push({ x: pts[i].x, y: pts[i].y - 0.22, z: pts[i].z, ry, col: flagCols[Math.abs(i + Math.floor(a.x * 3)) % flagCols.length] })
  }
  const lampTops: THREE.Vector3[] = []
  for (let k = 0; k < 8; k++) {
    const ang = 22.5 + k * 45
    const p = polar(ang, LAMP_R)
    const lampG = new THREE.Group()
    group.add(lampG)
    box(0.18, 7.2, 0.18, 0x2f2a55, p.x, 3.6, p.z, lampG)
    box(0.6, 0.12, 0.6, 0x2f2a55, p.x, 7.3, p.z, lampG)
    box(0.46, 0.5, 0.46, 0xfff0a0, p.x, 7.6, p.z, lampG, { emissive: 0xffe070, ei: 1.1, plain: true })
    box(0.7, 0.1, 0.7, 0x2f2a55, p.x, 7.95, p.z, lampG)
    fader.add(lampG, { kind: 'cyl', x: p.x, z: p.z, r: 0.2, bottom: 0, top: 8.1 }, 0.25)
    addCyl(p.x, p.z, 0.25)
    lampTops.push(new THREE.Vector3(p.x, 7.9, p.z))
    // гирлянда от столба к киоску
    const kp = polar(ang, KIOSK_R + 0.8) // к лицевой стороне вывески (она сзади, у внешнего края киоска)
    bunting(poleTop.clone(), new THREE.Vector3(kp.x, 3.9, kp.z), 0.9)
  }
  for (let k = 0; k < 8; k++) bunting(lampTops[k], lampTops[(k + 1) % 8], 1.3)
  {
    const geo = new THREE.CircleGeometry(0.24, 3)
    geo.rotateZ(Math.PI)
    const fl = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), flagList.length)
    const o = new THREE.Object3D()
    const cc = new THREE.Color()
    flagList.forEach((f, i) => {
      o.position.set(f.x, f.y, f.z)
      o.rotation.set(0, f.ry, 0)
      o.scale.set(0.85, 1.0, 1)
      o.updateMatrix()
      fl.setMatrixAt(i, o.matrix)
      fl.setColorAt(i, cc.setHex(f.col))
    })
    fl.frustumCulled = false
    group.add(fl)
  }

  // ---------------- арка у входа ----------------
  {
    const archG = new THREE.Group()
    group.add(archG)
    for (const sx of [-1, 1]) {
      box(0.6, 6.4, 0.6, 0x7a4a2c, sx * 5.4, 3.2, ARCH_Z, archG)
      box(0.9, 0.3, 0.9, 0xffd84a, sx * 5.4, 6.5, ARCH_Z, archG, { emissive: 0xffc400, ei: 0.4 })
      addCyl(sx * 5.4, ARCH_Z, 0.45)
    }
    box(11.6, 0.5, 0.5, 0x7a4a2c, 0, 6.2, ARCH_Z, archG)
    const bannerF = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 2.5),
      new THREE.MeshBasicMaterial({ map: noticeTexture(['ЯРМАРКА ИНТЕРНЕТ', 'Добро пожаловать на праздник!'], 960, 250, '#1d3fd6', '#ffffff', '#ffd84a') }),
    )
    bannerF.position.set(0, 4.75, ARCH_Z + 0.3)
    archG.add(bannerF)
    const bannerB = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 2.5),
      new THREE.MeshBasicMaterial({ map: noticeTexture(['ДО ВСТРЕЧИ!', 'Возвращайся на ярмарку'], 960, 250, '#19b894', '#ffffff', '#ffd84a') }),
    )
    bannerB.position.set(0, 4.75, ARCH_Z - 0.3)
    bannerB.rotation.y = Math.PI
    archG.add(bannerB)
    fader.add(archG, { kind: 'box', x: 0, z: ARCH_Z, hw: 6.1, hd: 0.55, bottom: 0, top: 7.2 })
  }

  // ---------------- площадка прибытия ----------------
  {
    const pad = new THREE.Group()
    pad.position.set(FAIR_SPAWN.x, 0.06, FAIR_SPAWN.z)
    group.add(pad)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    pad.add(new THREE.Mesh(new THREE.RingGeometry(1.6, 2.0, 40).rotateX(-Math.PI / 2), ringMat))
    pad.add(
      new THREE.Mesh(
        new THREE.CircleGeometry(1.6, 36).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      ),
    )
    const NB = 18
    const bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.11, 0.11), new THREE.MeshBasicMaterial({ color: 0xbffcff, toneMapped: false }), NB)
    bits.frustumCulled = false
    pad.add(bits)
    const bo = new THREE.Object3D()
    updaters.push((t) => {
      ringMat.opacity = 0.55 + 0.25 * Math.sin(t * 3)
      for (let i = 0; i < NB; i++) {
        const u = (t * 0.45 + i * 0.37) % 1
        const a = t * 1.2 + i * 2.1
        bo.position.set(Math.cos(a) * 1.5, u * 3.4, Math.sin(a) * 1.5)
        bo.rotation.set(t + i, t, 0)
        bo.scale.setScalar(Math.sin(u * Math.PI))
        bo.updateMatrix()
        bits.setMatrixAt(i, bo.matrix)
      }
      bits.instanceMatrix.needsUpdate = true
    })
  }

  // ---------------- указатели ----------------
  const notice = (lines: string[], x: number, z: number, rotY: number, bg = '#2b2090', border = '#ffd84a') => {
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    g.rotation.y = rotY
    for (const sx of [-1, 1]) box(0.18, 2.5, 0.18, 0x7a4a2c, sx * 1.3, 1.25, -0.2, g)
    box(3.5, 1.5, 0.14, 0x4a2a14, 0, 2.2, 0, g)
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.3), new THREE.MeshBasicMaterial({ map: noticeTexture(lines, 660, 260, bg, '#ffffff', border) }))
    pl.position.set(0, 2.2, 0.085)
    g.add(pl)
    group.add(g)
    fader.add(g, { kind: 'box', x, z, hw: 1.8, hd: 0.3, rot: rotY, bottom: 0, top: 3.1 }, 0.3)
    for (const sx of [-1, 1]) {
      const q = localToWorld(x, z, rotY, sx * 1.3, -0.2)
      addCyl(q.x, q.z, 0.24)
    }
  }
  notice(['ЯЩИКИ С ДАННЫМИ', 'Прыгни и ударь сверху!'], -7.6, 30.4, 0.15, '#7a3d10', '#ffd84a')
  notice(['ОБЪЯВЛЕНИЕ', 'Ярмарка скоро откроется!'], 7.2, 31.2, -0.15)

  // ---------------- квест Филина: домик, лестница, ключи ----------------
  const quest = buildQuest({ group, colliders, updaters, fader })
  let questStage = 0

  // ---------------- ящики ----------------
  interface CrateRec {
    idx: number
    mesh: THREE.Mesh
    col: Collider
    x: number
    z: number
    top: number
    alive: boolean
    loot: number
    above: number
    key: boolean
  }
  const crates: CrateRec[] = []
  {
    const cm = new THREE.MeshLambertMaterial({ map: crateTexture() })
    const ckm = new THREE.MeshLambertMaterial({ map: keyCrateTexture(), emissive: 0x3a2a00, emissiveIntensity: 0.35 })
    const cg = new THREE.BoxGeometry(1.3, 1.3, 1.3)
    const addCrate = (x: number, z: number, base: number, rot: number, loot: number, key = false) => {
      const m = new THREE.Mesh(cg, key ? ckm : cm)
      m.position.set(x, base + 0.65, z)
      m.rotation.y = rot
      m.castShadow = m.receiveShadow = true
      group.add(m)
      const idx = crates.length
      const col: Collider = { type: 'box', x, z, hw: 0.68, hd: 0.68, rot, top: base + 1.3, bottom: base, solid: true, crate: idx }
      colliders.push(col)
      crates.push({ idx, mesh: m, col, x, z, top: base + 1.3, alive: true, loot, above: -1, key })
      return idx
    }
    for (const c of CRATES) {
      const lower = addCrate(c.x, c.z, 0, c.rot, 5)
      if (c.stack) {
        const upper = addCrate(c.x, c.z, 1.3, c.rot + 0.2, c.key ? 0 : 6, !!c.key)
        crates[lower].above = upper
      }
    }
  }
  const crateAt = (c: Collider | null) => (c && c.crate !== undefined ? crates[c.crate] : null)
  let packetsRef: PacketField | null = null
  const breakCrate = (c: (typeof crates)[number], out: CrateHit[]) => {
    if (!c.alive) return
    c.alive = false
    c.mesh.visible = false
    const i = colliders.indexOf(c.col)
    if (i >= 0) colliders.splice(i, 1)
    if (c.key) {
      quest.crateBroken(c.x, c.top, c.z)
      out.push({ x: c.x, y: c.top - 0.65, z: c.z, n: 0, key: true })
    } else {
      packetsRef?.spawn(c.x, c.top - 0.5, c.z, c.loot)
      out.push({ x: c.x, y: c.top - 0.65, z: c.z, n: c.loot })
    }
    if (c.above >= 0) breakCrate(crates[c.above], out)
  }
  const smashCrates = (p: THREE.Vector3, hit: Collider | null): CrateHit[] => {
    const out: CrateHit[] = []
    const direct = crateAt(hit)
    for (const c of crates) {
      if (!c.alive) continue
      const near = Math.hypot(p.x - c.x, p.z - c.z) < 1.5 && Math.abs(p.y - c.top) < 0.45
      if (c !== direct && !near) continue
      if (c.key && questStage < 1) {
        // ящик с ключом откроется только после разговора с Филином
        if (!out.some((h) => h.locked)) out.push({ x: c.x, y: c.top, z: c.z, n: 0, locked: true })
        continue
      }
      breakCrate(c, out)
    }
    return out
  }
  const resetCrates = () => {
    for (const c of crates) {
      c.alive = true
      c.mesh.visible = true
      if (!colliders.includes(c.col)) colliders.push(c.col)
    }
  }
  const syncQuest = (stage: number, mask: number) => {
    questStage = stage
    quest.sync(stage, mask)
    // ключ из ящика уже подобран — ящик остаётся разбитым
    const kc = crates.find((c) => c.key)
    if (kc && (mask & 4) !== 0 && kc.alive) {
      kc.alive = false
      kc.mesh.visible = false
      const i = colliders.indexOf(kc.col)
      if (i >= 0) colliders.splice(i, 1)
    }
  }

  // ---------------- деревья ----------------
  const treeSpots: { x: number; z: number; y: number; sc: number; col: number; lights: boolean; fade: boolean }[] = []
  const canopyCols = [0x2fb36b, 0x39d27d, 0x1f9e8a, 0x3dbf5a, 0x7a52d6, 0xe05ab0, 0x28b8c8]
  const nearCrate = (x: number, z: number, m: number) => CRATES.some((c) => Math.hypot(c.x - x, c.z - z) < m)
  const addTree = (x: number, z: number, sc: number, collide: boolean, lights = false) => {
    if (nearCrate(x, z, 3.2) || nearQuest(x, z, 1.2)) return
    const col = canopyCols[rand() < 0.62 ? Math.floor(rand() * 4) : 4 + Math.floor(rand() * 3)]
    // деревья рядом с площадью и у домика Филина — отдельные объекты: они становятся прозрачными, когда загораживают героя
    const fade = collide || Math.hypot(x, z) < 60 || Math.hypot(x - DECK.x, z - DECK.z) < 36
    treeSpots.push({ x, z, y: fairHeight(x, z), sc, col, lights, fade })
    if (collide) addCyl(x, z, 0.6 * sc)
  }
  for (let k = 0; k < 8; k++) {
    const p = polar(22.5 + k * 45, TREE_R)
    addTree(p.x, p.z, 1.35, true, true)
  }
  for (let k = 0; k < 8; k++) {
    const a = 22.5 + k * 45
    const r1 = polar(a, 30)
    addTree(r1.x, r1.z, 1.1 + rand() * 0.3, true)
    if (k !== 3 && k !== 4) {
      const r2 = polar(a + (rand() - 0.5) * 14, 37)
      addTree(r2.x, r2.z, 1.2 + rand() * 0.4, true)
    }
  }
  for (const s of SHOPS) {
    for (const sg of [-1, 1]) {
      const p = polar(s.ang + sg * 17, 39)
      addTree(p.x, p.z, 1.1 + rand() * 0.5, true)
    }
    const p = polar(s.ang, 40)
    addTree(p.x, p.z, 1.3 + rand() * 0.5, true)
  }
  for (let i = 0; i < 300; i++) {
    const a = rand() * 360
    const r = 47.5 + Math.pow(rand(), 0.7) * 52
    const p = polar(a, r)
    addTree(p.x, p.z, 1.3 + rand() * 1.1, false)
  }
  {
    const inst = treeSpots.filter((t) => !t.fade)
    const fadeT = treeSpots.filter((t) => t.fade)
    const n = inst.length
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.7, 1, 7), mat(0x7a4a2c), n)
    const blobs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat(0xffffff, { flat: true, emissive: 0x335544, ei: 0.35 }), n * 3)
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    const lightCols = [0xff5fa8, 0xffe14a, 0x59e0ff, 0x7dffb0, 0xffffff]
    const partsOf = (sc: number): [number, number, number, number, number][] => [
      [0, 0.8 * sc, 0, 2.2 * sc, 1.8 * sc],
      [0.4 * sc, 2.2 * sc, -0.2 * sc, 1.4 * sc, 1.2 * sc],
      [-1.3 * sc, 0.5 * sc, 0.5 * sc, 1.3 * sc, 1.0 * sc],
    ]
    inst.forEach((t, i) => {
      const th = 2.8 * t.sc
      o.rotation.set(0, 0, 0)
      o.position.set(t.x, t.y + th / 2 - 0.3, t.z)
      o.scale.set(t.sc, th, t.sc)
      o.updateMatrix()
      trunks.setMatrixAt(i, o.matrix)
      const base = t.y + th + 0.2
      partsOf(t.sc).forEach((p, k) => {
        o.position.set(t.x + p[0], base + p[1], t.z + p[2])
        o.scale.set(p[3], p[4], p[3])
        o.rotation.set(0, rand() * 3, 0)
        o.updateMatrix()
        blobs.setMatrixAt(i * 3 + k, o.matrix)
        blobs.setColorAt(i * 3 + k, tc.setHex(t.col).offsetHSL(0, 0, (rand() - 0.5) * 0.06))
      })
    })
    trunks.castShadow = blobs.castShadow = true
    group.add(trunks, blobs)

    // «живые» деревья: каждое — своя группа, чтобы плавно становиться прозрачным
    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.7, 1, 7)
    const blobGeo = new THREE.IcosahedronGeometry(1, 0)
    const bulbGeo = new THREE.SphereGeometry(0.13, 6, 5)
    const bulbMats = lightCols.map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }))
    for (const t of fadeT) {
      const tg = new THREE.Group()
      const th = 2.8 * t.sc
      const trunk = new THREE.Mesh(trunkGeo, mat(0x7a4a2c))
      trunk.position.set(t.x, t.y + th / 2 - 0.3, t.z)
      trunk.scale.set(t.sc, th, t.sc)
      trunk.castShadow = trunk.receiveShadow = true
      tg.add(trunk)
      const base = t.y + th + 0.2
      partsOf(t.sc).forEach((p) => {
        const col = tc.setHex(t.col).offsetHSL(0, 0, (rand() - 0.5) * 0.06).getHex()
        const b = new THREE.Mesh(blobGeo, mat(col, { flat: true, emissive: 0x335544, ei: 0.35 }))
        b.position.set(t.x + p[0], base + p[1], t.z + p[2])
        b.scale.set(p[3], p[4], p[3])
        b.rotation.y = rand() * 3
        b.castShadow = true
        tg.add(b)
      })
      if (t.lights) {
        for (let k = 0; k < 16; k++) {
          const a = rand() * Math.PI * 2
          const e = 0.2 + rand() * 0.9
          const bulb = new THREE.Mesh(bulbGeo, bulbMats[k % bulbMats.length])
          bulb.position.set(t.x + Math.cos(a) * 2.3 * t.sc * Math.cos(e), base + 0.8 * t.sc + Math.sin(e) * 1.9 * t.sc, t.z + Math.sin(a) * 2.3 * t.sc * Math.cos(e))
          tg.add(bulb)
        }
      }
      group.add(tg)
      fader.add(tg, { kind: 'cyl', x: t.x, z: t.z, r: 2.2 * t.sc, bottom: t.y - 0.4, top: t.y + 5.9 * t.sc + 0.4 }, 0.14)
    }
  }

  // ---------------- забор, живая изгородь ----------------
  {
    const R = FAIR_R + 0.9
    const n = 100
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 1.3, 0.22), mat(0xf4efe0), n)
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.13, 1), mat(0xf4efe0), n * 2)
    const o = new THREE.Object3D()
    let np = 0
    let nr = 0
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const b = ((i + 1) / n) * Math.PI * 2
      const x = Math.sin(a) * R
      const z = -Math.cos(a) * R
      const y = fairHeight(x, z)
      // проём в заборе у тропы к домику Филина (север)
      const gap = (px: number, pz: number) => pz < 0 && Math.abs(px) < 3.6
      const x2 = Math.sin(b) * R
      const z2 = -Math.cos(b) * R
      if (!gap(x, z)) {
        o.position.set(x, y + 0.6, z)
        o.rotation.set(0, 0, 0)
        o.scale.set(1, 1, 1)
        o.updateMatrix()
        posts.setMatrixAt(np++, o.matrix)
      }
      if (gap(x, z) || gap(x2, z2)) continue
      const len = Math.hypot(x2 - x, z2 - z)
      ;[0.4, 0.9].forEach((yy) => {
        o.position.set((x + x2) / 2, y + yy, (z + z2) / 2)
        o.rotation.set(0, Math.atan2(x2 - x, z2 - z), 0)
        o.scale.set(1, 1, len)
        o.updateMatrix()
        rails.setMatrixAt(nr++, o.matrix)
      })
    }
    posts.count = np
    rails.count = nr
    posts.castShadow = true
    rails.castShadow = true
    group.add(posts, rails)

    // кусты изгороди — отдельные объекты: если камера за забором, они тоже становятся прозрачными
    const hn = 90
    const hedgeGeo = new THREE.IcosahedronGeometry(1, 0)
    const hedgeCols = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a]
    for (let i = 0; i < hn; i++) {
      const a = (i / hn) * Math.PI * 2
      const r = R + 1.3 + rand() * 0.7
      const x = Math.sin(a) * r
      const z = -Math.cos(a) * r
      const sc = 0.9 + rand() * 0.6
      const col = hedgeCols[Math.floor(rand() * 4)]
      const rotY = rand() * 3
      // проём в изгороди — там проходит тропа к домику Филина
      if (z < 0 && Math.abs(x) < 4.6) continue
      const gy = fairHeight(x, z)
      const m = new THREE.Mesh(hedgeGeo, mat(col, { flat: true }))
      m.position.set(x, gy + sc * 0.45, z)
      m.scale.set(sc * 1.6, sc, sc * 1.6)
      m.rotation.y = rotY
      m.castShadow = true
      group.add(m)
      fader.add(m, { kind: 'cyl', x, z, r: sc * 1.6, bottom: gy - 0.3, top: gy + sc * 1.5 }, 0.18)
    }
  }

  // ---------------- скамейки ----------------
  for (const k of [0, 2, 4, 6]) {
    const ang = 22.5 + k * 45 + 10
    const p = polar(ang, TREE_R - 0.5)
    const rot = -rad(ang)
    const g = new THREE.Group()
    g.position.set(p.x, 0, p.z)
    g.rotation.y = rot
    box(2.2, 0.12, 0.6, 0x9a6a44, 0, 0.5, 0, g)
    box(2.2, 0.5, 0.1, 0x9a6a44, 0, 0.85, -0.28, g)
    for (const sx of [-1, 1]) box(0.12, 0.5, 0.55, 0x3a3560, sx * 0.95, 0.25, 0, g)
    group.add(g)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 1.15, hd: 0.35, rot, top: 1000, solid: true })
  }

  // ---------------- воздушные шарики ----------------
  {
    const balloons: { g: THREE.Group; ph: number }[] = []
    const bcols = [0xff5fa8, 0xffd84a, 0x59e0ff, 0x7dffb0, 0xb48cff, 0xff8a3d, 0xff3d6e]
    const addBalloon = (x: number, y: number, z: number, len: number) => {
      const g = new THREE.Group()
      g.position.set(x, y, z)
      const col = bcols[Math.floor(rand() * bcols.length)]
      const string = box(0.025, len, 0.025, 0xe8e8f0, 0, len / 2, 0, g, { plain: true })
      string.castShadow = false
      const b = mesh(new THREE.SphereGeometry(0.46, 10, 8), col, 0, len + 0.5, 0, g, { emissive: col, ei: 0.3, plain: true })
      b.scale.y = 1.2
      b.castShadow = false
      mesh(new THREE.ConeGeometry(0.08, 0.14, 5), col, 0, len - 0.1, 0, g, { plain: true }).castShadow = false
      group.add(g)
      balloons.push({ g, ph: rand() * 6 })
    }
    for (const k of KIOSKS) {
      for (const sx of [-1.65, 1.65]) {
        const lx = sx
        const lz = 1.15
        addBalloon(k.x + lx * Math.cos(k.rot) + lz * Math.sin(k.rot), 2.9, k.z - lx * Math.sin(k.rot) + lz * Math.cos(k.rot), 1.8 + rand() * 1.2)
      }
    }
    for (const p of lampTops) addBalloon(p.x, p.y + 0.1, p.z, 2 + rand() * 1.5)
    for (const sx of [-1, 1]) addBalloon(sx * 5.4, 6.6, ARCH_Z, 2.4)
    for (const s of SHOPS) for (const sx of [-1, 1]) {
      const p = { lx: sx * 4.3, lz: D / 2 + 1.55 }
      addBalloon(s.x + p.lx * Math.cos(s.rot) + p.lz * Math.sin(s.rot), 3.2, s.z - p.lx * Math.sin(s.rot) + p.lz * Math.cos(s.rot), 2 + rand())
    }
    updaters.push((t) => {
      for (const b of balloons) {
        b.g.rotation.z = Math.sin(t * 1.3 + b.ph) * 0.09
        b.g.rotation.x = Math.cos(t * 1.1 + b.ph) * 0.07
      }
    })
  }

  // ---------------- цветы вне площади ----------------
  {
    const FN = 320
    const heads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ emissive: 0x222222 }), FN)
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), mat(0x2e8a3a, { plain: true }), FN)
    const petals = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    let nf = 0
    for (let i = 0; i < 2000 && nf < FN; i++) {
      const a = rand() * 360
      const r = 35.8 + rand() * 9
      const p = polar(a, r)
      if (nearQuest(p.x, p.z, -2)) continue
      if (colliders.some((c) => c.solid && (c.type === 'cyl' ? Math.hypot(p.x - c.x, p.z - c.z) < c.r! + 0.8 : Math.hypot(p.x - c.x, p.z - c.z) < 5.5))) continue
      const gy = fairHeight(p.x, p.z)
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
      o.position.set(p.x, gy + 0.2, p.z)
      o.updateMatrix()
      stems.setMatrixAt(nf, o.matrix)
      o.position.set(p.x, gy + 0.43, p.z)
      o.rotation.set(rand(), rand(), 0)
      o.scale.setScalar(0.8 + rand() * 0.6)
      o.updateMatrix()
      heads.setMatrixAt(nf, o.matrix)
      heads.setColorAt(nf, tc.setHex(petals[Math.floor(rand() * petals.length)]))
      nf++
    }
    heads.count = nf
    stems.count = nf
    group.add(stems, heads)
  }

  // ---------------- летающие 0 и 1 ----------------
  {
    const digitTex = ['0', '1'].map((d) => {
      const c = document.createElement('canvas')
      c.width = c.height = 64
      const g = c.getContext('2d')!
      g.font = '900 56px monospace'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.shadowColor = '#6dffe6'
      g.shadowBlur = 10
      g.fillStyle = '#d6fff6'
      g.fillText(d, 32, 34)
      return new THREE.CanvasTexture(c)
    })
    const digits: { s: THREE.Sprite; sp: number; ph: number }[] = []
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: digitTex[i % 2], transparent: true, opacity: 0.6, depthWrite: false }))
      s.scale.setScalar(0.35 + rand() * 0.3)
      const p = polar(rand() * 360, Math.sqrt(rand()) * 46)
      s.position.set(p.x, rand() * 11, p.z)
      group.add(s)
      digits.push({ s, sp: 0.5 + rand() * 0.9, ph: rand() * 6 })
    }
    updaters.push((t, dt) => {
      for (const d of digits) {
        d.s.position.y += dt * d.sp
        d.s.position.x += Math.sin(t + d.ph) * dt * 0.3
        if (d.s.position.y > 11) d.s.position.y = 0.5
        ;(d.s.material as THREE.SpriteMaterial).opacity = 0.6 * Math.min(1, d.s.position.y / 1.5) * Math.min(1, (11 - d.s.position.y) / 3)
      }
    })
  }

  // ---------------- пакеты данных ----------------
  const blocked = (x: number, z: number, m: number) => {
    for (const c of colliders) {
      if (!c.solid) continue
      if (c.type === 'cyl') {
        if (Math.hypot(x - c.x, z - c.z) < c.r! + m) return true
      } else {
        const dx = x - c.x
        const dz = z - c.z
        const cs = c.rot ? Math.cos(c.rot) : 1
        const sn = c.rot ? Math.sin(c.rot) : 0
        const lx = dx * cs - dz * sn
        const lz = dx * sn + dz * cs
        if (Math.abs(lx) < c.hw! + m && Math.abs(lz) < c.hd! + m) return true
      }
    }
    return false
  }
  const pts: THREE.Vector3[] = []
  const addPkt = (x: number, z: number, dy = 1.1) => {
    if (blocked(x, z, 0.9) || Math.hypot(x, z) > FAIR_R - 1) return
    pts.push(new THREE.Vector3(x, fairHeight(x, z) + dy, z))
  }
  // кольцо вокруг сцены
  for (let i = 0; i < 12; i++) {
    const p = polar(i * 30 + 15, 6.4)
    addPkt(p.x, p.z)
  }
  // вдоль аллей
  for (const a of [0, 45, 90, 135, 225, 270, 315]) {
    for (let r = 14; r <= 25; r += 2.75) {
      const side = (Math.round(r / 2.75) % 2 ? 1 : -1) * 0.9
      const p = polar(a, r)
      const q = polar(a + 90, side)
      addPkt(p.x + q.x, p.z + q.z)
    }
  }
  // южная аллея — дорожка от точки прибытия
  for (let z = 37; z >= 10; z -= 1.9) addPkt(Math.sin(z * 0.5) * 1.3, z)
  // вокруг деревьев
  for (let k = 0; k < 8; k++) {
    const t = polar(22.5 + k * 45, TREE_R)
    for (let i = 0; i < 4; i++) addPkt(t.x + Math.cos(i * 1.57 + k) * 2.6, t.z + Math.sin(i * 1.57 + k) * 2.6)
  }
  // за магазинами
  for (let i = 0; i < 28; i++) {
    const p = polar(i * (360 / 28) + 6, 39.5)
    addPkt(p.x, p.z)
  }
  // над скамейками — повод попрыгать
  for (const k of [0, 2, 4, 6]) {
    const p = polar(22.5 + k * 45 + 10, TREE_R - 0.5)
    addPkt(p.x, p.z, 2.6)
  }
  // над ящиками
  for (const c of CRATES) if (c.stack) addPkt(c.x, c.z - 2.4, 1.2)
  // вдоль лестницы к домику и на площадке — «хлебные крошки» к Филину
  for (let i = 2; i <= STAIRS.n; i += 3) pts.push(new THREE.Vector3(0, i * STAIR_RISE + 1.1, STAIRS.z0 - (i - 0.5) * STAIRS.run))
  for (const [px, pz] of [[-3.2, DECK.z + 3], [3.2, DECK.z + 3], [-5.8, DECK.z - 3], [5.8, DECK.z - 3]]) pts.push(new THREE.Vector3(px, DECK_Y + 1.1, pz))
  const packets = new PacketField(pts, 72, fairHeight)
  packetsRef = packets
  group.add(packets.group)
  updaters.push((t, dt) => packets.update(t, dt))

  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    for (const u of updaters) u(t, dt, focus)
  }
  const clampPlayer = (p: THREE.Vector3, v: THREE.Vector3) => {
    const w = fairWalkable(p.x, p.z)
    if (!w.moved) return
    const dx = p.x - w.x
    const dz = p.z - w.z
    const d = Math.hypot(dx, dz)
    p.x = w.x
    p.z = w.z
    if (d > 1e-6) {
      const nx = dx / d
      const nz = dz / d
      const vn = v.x * nx + v.z * nz
      if (vn > 0) {
        v.x -= vn * nx
        v.z -= vn * nz
      }
    }
  }

  return {
    id: 'fair',
    name: 'Ярмарка Интернет',
    group,
    sky,
    colliders,
    update,
    terrain: fairHeight,
    clampPlayer,
    waterY: -999,
    deathY: -60,
    freeCam: true,
    fog: { color: 0xf0e4ff, near: 75, far: 340 },
    camBlockers,
    spawnPoint: () => ({ x: FAIR_SPAWN.x, z: FAIR_SPAWN.z, facing: FAIR_SPAWN.facing }),
    computerPos: new THREE.Vector3(),
    setComputerOn: () => {},
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: () => {},
    resetCheckpoints: () => {},
    smashCrates,
    fader,
    quest: { ...quest, sync: syncQuest },
    onEnter: () => {
      packets.reset()
      resetCrates()
      quest.reset()
      fader.reset()
    },
  }
}

export { clamp }
