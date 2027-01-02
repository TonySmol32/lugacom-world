import * as THREE from 'three'
import { box, clamp, mat, mesh, rng, smooth } from './materials'
import { PacketField, glowTexture, thinPackets } from './packets'
import { FONT, buildComputer, hash, woodSignTexture, type Collider, type CrateHit, type World } from './level'
import { terrainTiles } from './tiles'
import { OccluderFader } from './camFade'
import { buildQuest } from './fairQuest'
import { awningTexture, candyTexture, css, keyCrateTexture, patternTexture } from './fairTex'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  ARCH_Z,
  BENCHES,
  COMPUTER,
  COMPUTER_PAD,
  COTTAGES,
  CRATES,
  DECK,
  DECK_Y,
  DISCS,
  FAIR_R,
  FAIR_SPAWN,
  GROW,
  KIOSKS,
  LAMPS,
  NOTICES,
  PATHS,
  SHOPS,
  STAIRS,
  STAIR_RISE,
  WELL,
  fairHeight,
  fairWalkable,
  isPaved,
  localToWorld,
  nearQuest,
  nearStructure,
  pathGap,
  polar,
  samplePath,
  type CottageDef,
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
// ---------------------------------------------------------------- названия на вывесках
// После похищения палатки и лавки стоят на месте — пропадают только НАЗВАНИЯ на вывесках
// (доска остаётся пустой). Когда звери вернутся, названия вернутся: см. setEmpty(false) в buildFair.
const NAME_SIGNS: { full: THREE.Texture; make: () => THREE.Texture; blank?: THREE.Texture }[] = []
/** пометить материал вывески: его текстуру с названием можно подменить на пустую доску */
function nameSign(m: THREE.Material, full: THREE.Texture, blank: () => THREE.Texture) {
  m.userData.nameSign = NAME_SIGNS.push({ full, make: blank }) - 1
}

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
  const signBg = css(shade(k.c1, 0.62))
  const signTex = woodSignTexture(k.sign, 512, 102, 70, '#ffe9a8', signBg)
  const signMat = new THREE.MeshBasicMaterial({ map: signTex })
  nameSign(signMat, signTex, () => woodSignTexture('', 512, 102, 70, '#ffe9a8', signBg))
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
const BASE = 0.35

function buildShop(d: ShopDef): THREE.Group {
  const W = d.w
  const D = d.d
  const H = d.h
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
  const shopTex = woodSignTexture(d.name, 1100, 164, 104, '#ffe9a8')
  const shopSignMat = new THREE.MeshBasicMaterial({ map: shopTex })
  nameSign(shopSignMat, shopTex, () => woodSignTexture('', 1100, 164, 104, '#ffe9a8'))
  const sg = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 0.98), shopSignMat)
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
    const x = sx * (W / 2 - 1.4)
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
  const an = Math.round(W / 0.75)
  const ax0 = -(an * 0.75) / 2 + 0.375
  for (let i = 0; i < an; i++) {
    const sl = box(0.75, 0.07, 1.65, i % 2 ? 0xffffff : d.accent, ax0 + i * 0.75, 3.1, fz + 0.8, g)
    sl.rotation.x = 0.23
    box(0.75, 0.2, 0.06, i % 2 ? 0xffffff : d.accent, ax0 + i * 0.75, 2.78, fz + 1.62, g)
  }
  for (const sx of [-1, 1]) box(0.18, 2.95, 0.18, WOOD, sx * (W / 2 - 0.2), 1.5, fz + 1.55, g)
  // коврик
  box(1.6, 0.04, 0.9, d.accent, 0, BASE + 0.02, fz + 1.2, g)

  if (d.id === 'exchange') {
    // золотая отделка и большой вращающийся «пакет данных» над крышей
    box(W + 1.4, 0.16, 0.2, 0xffd84a, 0, eaveY + 0.02, fz + 0.9, g, { emissive: 0xffc400, ei: 0.3 })
    box(0.5, 0.5, 0.5, 0xffd84a, -(W / 2 - 0.3), BASE + H + 0.3, fz - 0.1, g, { emissive: 0xffc400, ei: 0.4 })
    box(0.5, 0.5, 0.5, 0xffd84a, W / 2 - 0.3, BASE + H + 0.3, fz - 0.1, g, { emissive: 0xffc400, ei: 0.4 })
  }
  return g
}

// ---------------------------------------------------------------- деревенский домик
function buildCottage(c: CottageDef): THREE.Group {
  const g = new THREE.Group()
  const { w, d } = c
  const H = 3.0
  const WOOD = 0x7a4a2c
  box(w + 0.5, 0.3, d + 0.5, 0xa9adc4, 0, 0.15, 0, g)
  box(w, H, d, c.wall, 0, 0.3 + H / 2, 0, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, H + 0.06, 0.3, WOOD, (sx * w) / 2, 0.3 + H / 2, (sz * d) / 2, g)
  for (const yy of [0.34, H + 0.2]) box(w + 0.16, 0.16, d + 0.16, WOOD, 0, yy, 0, g)
  // крыша
  const pitch = 0.62
  const half = d / 2 + 0.65
  const slopeLen = half / Math.cos(pitch)
  const rise = half * Math.tan(pitch)
  const eaveY = 0.3 + H + 0.05
  for (const sz of [-1, 1]) {
    const sl = box(w + 1.0, 0.26, slopeLen, c.roof, 0, eaveY + rise / 2, (sz * half) / 2, g)
    sl.rotation.x = sz * pitch
  }
  box(w + 1.1, 0.22, 0.5, new THREE.Color(c.roof).multiplyScalar(0.7).getHex(), 0, eaveY + rise + 0.07, 0, g)
  const tri = new THREE.Shape()
  tri.moveTo(-d / 2, 0)
  tri.lineTo(d / 2, 0)
  tri.lineTo(0, (d / 2) * Math.tan(pitch))
  tri.closePath()
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.26, bevelEnabled: false }), mat(c.wall, { flat: true }))
    m.rotation.y = Math.PI / 2
    m.position.set(sx > 0 ? w / 2 - 0.26 : -w / 2, 0.3 + H, 0)
    m.castShadow = m.receiveShadow = true
    g.add(m)
  }
  // дымоход
  box(0.7, 1.5, 0.7, 0xa8503a, w / 2 - 0.9, eaveY + rise * 0.55 + 0.7, -0.4, g)
  box(0.9, 0.16, 0.9, 0x7a3a28, w / 2 - 0.9, eaveY + rise * 0.55 + 1.5, -0.4, g)
  // дверь, окна, цветочные ящики
  const fz = d / 2
  box(1.3, 2.3, 0.14, 0xffffff, 0, 0.3 + 1.15, fz + 0.03, g)
  box(1.05, 2.1, 0.18, c.door, 0, 0.3 + 1.05, fz + 0.06, g)
  box(0.11, 0.11, 0.11, 0xffd84a, 0.33, 0.3 + 1.0, fz + 0.18, g, { emissive: 0xffc400, ei: 0.4 })
  box(1.7, 0.16, 0.7, 0xb8bdd6, 0, 0.38, fz + 0.5, g)
  const fc = [0xff5fa8, 0xffd84a, 0xffffff, 0xff8a2a, 0xb48cff]
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 1.05)
    box(1.05, 1.0, 0.12, 0xffffff, x, 1.95, fz + 0.03, g)
    box(0.82, 0.78, 0.16, 0x9fd8ff, x, 1.95, fz + 0.05, g, { emissive: 0x6fb8e8, ei: 0.35, plain: true })
    box(0.05, 0.8, 0.18, 0xffffff, x, 1.95, fz + 0.07, g)
    box(0.82, 0.05, 0.18, 0xffffff, x, 1.95, fz + 0.07, g)
    box(1.2, 0.26, 0.34, WOOD, x, 1.3, fz + 0.24, g)
    for (let k = 0; k < 4; k++) mesh(new THREE.SphereGeometry(0.11, 6, 5), fc[(k + (sx > 0 ? 1 : 0)) % fc.length], x - 0.45 + k * 0.3, 1.5, fz + 0.26, g, { emissive: fc[k % fc.length], ei: 0.2, plain: true }).castShadow = false
  }
  // палисадник: низкий заборчик и клумбы
  for (const sx of [-1, 1]) {
    const x0 = sx * 1.3
    const x1 = sx * (w / 2 + 0.7)
    const len = Math.abs(x1 - x0)
    box(len, 0.08, 0.08, 0xf4efe0, (x0 + x1) / 2, 0.55, fz + 2.2, g)
    box(len, 0.08, 0.08, 0xf4efe0, (x0 + x1) / 2, 0.3, fz + 2.2, g)
    for (let k = 0; k <= 3; k++) box(0.1, 0.7, 0.1, 0xf4efe0, x0 + ((x1 - x0) * k) / 3, 0.35, fz + 2.2, g)
    box(len - 0.3, 0.2, 1.3, 0x5a3a1c, (x0 + x1) / 2, 0.1, fz + 1.5, g)
    for (let k = 0; k < 5; k++) mesh(new THREE.OctahedronGeometry(0.16, 0), fc[(k + (sx > 0 ? 2 : 0)) % fc.length], x0 + ((x1 - x0) * (k + 0.5)) / 5, 0.38, fz + 1.5 + (k % 2 ? 0.25 : -0.2), g, { emissive: fc[k % fc.length], ei: 0.25 }).castShadow = false
  }
  return g
}

// ---------------------------------------------------------------- колодец
function buildWell(): THREE.Group {
  const g = new THREE.Group()
  mesh(new THREE.CylinderGeometry(1.25, 1.35, 1.0, 14), 0xa9adc4, 0, 0.5, 0, g, { flat: true })
  mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.06, 14), 0x4fa8d8, 0, 0.93, 0, g, { plain: true, emissive: 0x2a6fa0, ei: 0.4 }).castShadow = false
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    box(0.4, 0.22, 0.34, i % 2 ? 0x8d8aa8 : 0xc2c6dc, Math.cos(a) * 1.29, 1.08, Math.sin(a) * 1.29, g).rotation.y = -a
  }
  for (const sx of [-1, 1]) box(0.18, 2.5, 0.18, 0x7a4a2c, sx * 1.15, 2.25, 0, g)
  box(0.14, 0.14, 2.4, 0x6b4423, 0, 2.0, 0, g).rotation.y = Math.PI / 2
  const roofCol = 0xc2552e
  for (const sz of [-1, 1]) {
    const r = box(2.9, 0.16, 1.5, roofCol, 0, 3.05, sz * 0.62, g)
    r.rotation.x = sz * 0.5
  }
  box(3.0, 0.14, 0.2, 0x7a3a28, 0, 3.4, 0, g)
  box(0.04, 0.9, 0.04, 0x2a1a50, 0, 1.55, 0, g, { plain: true })
  mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.26, 8), 0x9a6a44, 0, 1.05, 0, g, { flat: true })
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
      c.lerp(lawn, (1 - smooth(34 + GROW, 50 + GROW, r)) * 0.5)
      c.lerp(dark, smooth(52 + GROW, 90 + GROW, r) * 0.55)
      if (h > 9) c.lerp(rock, smooth(9, 16, h) * 0.45)
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    // рельеф режем на плитки 4×4: то, что не попало в кадр, не рисуется
    group.add(terrainTiles(geo, N, N, 4, 4, mat(0xffffff, { vertexColors: true, flat: true })))
  }

  // ---------------- брусчатка, дорожки, сцена ----------------
  const decalMat = (map: THREE.Texture, k: number) =>
    new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k })
  /** UV по мировым координатам: где куски брусчатки перекрываются, рисунок совпадает */
  const worldUV = (geo: THREE.BufferGeometry, scale: number) => {
    const pp = geo.attributes.position
    const uv = new Float32Array(pp.count * 2)
    for (let i = 0; i < pp.count; i++) {
      uv[i * 2] = pp.getX(i) / scale
      uv[i * 2 + 1] = pp.getZ(i) / scale
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    return geo
  }
  /** «неровный» круг: края площадок слегка гуляют, как у настоящей деревенской мостовой */
  const blobGeo = (cx: number, cz: number, r: number, seed: number, y: number) => {
    const N = 56
    const pos: number[] = [cx, y, cz]
    const idx: number[] = []
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2
      const rr = r * (1 + 0.05 * Math.sin(a * 3 + seed) + 0.035 * Math.sin(a * 5 + seed * 2.3))
      pos.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr)
    }
    for (let i = 0; i < N; i++) idx.push(0, 1 + ((i + 1) % N), 1 + i)
    return flatGeo(pos, idx)
  }
  const flatGeo = (pos: number[], idx: number[]) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    const n = new Float32Array(pos.length)
    for (let i = 1; i < n.length; i += 3) n[i] = 1
    geo.setAttribute('normal', new THREE.BufferAttribute(n, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
    geo.setIndex(idx)
    return geo
  }
  /** лента дорожки вдоль кривой */
  const ribbon = (pts: [number, number][], w: number, y: number, seed: number) => {
    const P = samplePath(pts, 1.2)
    const pos: number[] = []
    const idx: number[] = []
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)]
      const b = P[Math.min(P.length - 1, i + 1)]
      let tx = b[0] - a[0]
      let tz = b[1] - a[1]
      const l = Math.hypot(tx, tz) || 1
      tx /= l
      tz /= l
      const hw = (w / 2) * (1 + 0.05 * Math.sin(i * 0.7 + seed))
      pos.push(P[i][0] - tz * hw, y, P[i][1] + tx * hw, P[i][0] + tz * hw, y, P[i][1] - tx * hw)
      if (i < P.length - 1) {
        const k = i * 2
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
      }
    }
    return flatGeo(pos, idx)
  }
  {
    const cob = tileTexture('#dccfb6', '#bfae92', '#8e8270', 8, 11)
    const plaza = new THREE.Mesh(mergeGeometries(DISCS.map((d, i) => worldUV(blobGeo(d.x, d.z, d.r, i * 1.7, 0.02), 3.2)))!, decalMat(cob, 2))
    plaza.receiveShadow = true
    group.add(plaza)
    const curb = new THREE.Mesh(
      mergeGeometries(DISCS.map((d, i) => blobGeo(d.x, d.z, d.r + 0.7, i * 1.7, 0.012)))!,
      new THREE.MeshLambertMaterial({ color: 0xa9adc4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    )
    curb.receiveShadow = true
    group.add(curb)

    const brickTex = tileTexture('#e9b887', '#cf8f5f', '#9b6a46', 6, 21, true)
    brickTex.colorSpace = THREE.SRGBColorSpace
    const bricks = new THREE.Mesh(mergeGeometries(PATHS.map((q, i) => worldUV(ribbon(q.pts, q.w, 0.035, i * 2.1), 2)))!, decalMat(brickTex, 4))
    bricks.receiveShadow = true
    group.add(bricks)
    const edges = new THREE.Mesh(
      mergeGeometries(PATHS.map((q, i) => ribbon(q.pts, q.w + 0.6, 0.028, i * 2.1)))!,
      new THREE.MeshLambertMaterial({ color: 0xa9adc4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    )
    group.add(edges)

    // сцена в центре
    const stage = mesh(new THREE.CylinderGeometry(3.8, 4.0, 0.36, 32), 0xb8bdd6, 0, 0.18, 0, group, { flat: true })
    stage.castShadow = false
    const emb = new THREE.Mesh(
      new THREE.CircleGeometry(3.55, 40).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: emblemTexture(), polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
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

  // палатки (киоски и лавки) и их шарики. Когда площадь пустеет, они СТОЯТ на месте
  // (и коллайдеры тоже) — меняются только надписи-названия на вывесках
  const tentObjs: THREE.Object3D[] = []

  // ---------------- киоски ----------------
  for (const k of KIOSKS) {
    const g = buildKiosk(k)
    g.position.set(k.x, 0, k.z)
    g.rotation.y = k.rot
    group.add(g)
    const kcol: Collider = { type: 'box', x: k.x, z: k.z, hw: 1.85, hd: 1.45, rot: k.rot, top: 1000, solid: true }
    colliders.push(kcol)
    tentObjs.push(g)
    fader.add(g, { kind: 'box', x: k.x, z: k.z, hw: 1.9, hd: 1.5, rot: k.rot, bottom: 0, top: 5.0 })
  }

  // ---------------- магазины ----------------
  for (const s of SHOPS) {
    const g = buildShop(s)
    g.position.set(s.x, 0, s.z)
    g.rotation.y = s.rot
    group.add(g)
    const scol: Collider = { type: 'box', x: s.x, z: s.z, hw: s.w / 2 + 0.35, hd: s.d / 2 + 0.35, rot: s.rot, top: 1000, solid: true }
    colliders.push(scol)
    tentObjs.push(g)
    fader.add(g, { kind: 'box', x: s.x, z: s.z, hw: s.w / 2 + 0.6, hd: s.d / 2 + 0.5, rot: s.rot, bottom: 0, top: s.h + 3.8 })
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
      tentObjs.push(cube)
      updaters.push((t) => {
        cube.rotation.set(0.5, t * 1.1, 0.3)
        cube.position.y = 10.6 + Math.sin(t * 2) * 0.25
      })
    }
  }

  // ---------------- деревенские домики, колодец, бочки и сено ----------------
  const barrel = (x: number, z: number) => {
    const b = new THREE.Group()
    b.position.set(x, 0, z)
    mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 10), 0x9a6a44, 0, 0.45, 0, b)
    for (const yy of [0.22, 0.68]) mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 10), 0x4a3a5a, 0, yy, 0, b, { plain: true })
    mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 10), 0x6b4423, 0, 0.91, 0, b)
    group.add(b)
    addCyl(x, z, 0.45)
  }
  const hay = (x: number, z: number, rot: number) => {
    const b = new THREE.Group()
    b.position.set(x, 0, z)
    b.rotation.y = rot
    box(1.4, 0.9, 0.95, 0xe2c45a, 0, 0.45, 0, b)
    for (const sx of [-0.4, 0.4]) box(0.07, 0.94, 1.0, 0x9a7a2a, sx, 0.45, 0, b)
    group.add(b)
    colliders.push({ type: 'box', x, z, hw: 0.72, hd: 0.5, rot, top: 1000, solid: true })
  }
  for (const c of COTTAGES) {
    const g = buildCottage(c)
    g.position.set(c.x, 0, c.z)
    g.rotation.y = c.rot
    group.add(g)
    colliders.push({ type: 'box', x: c.x, z: c.z, hw: c.w / 2 + 0.3, hd: c.d / 2 + 0.3, rot: c.rot, top: 1000, solid: true })
    fader.add(g, { kind: 'box', x: c.x, z: c.z, hw: c.w / 2 + 0.6, hd: c.d / 2 + 0.6, rot: c.rot, bottom: 0, top: 7.2 })
    const hp = localToWorld(c.x, c.z, c.rot, c.w / 2 + 1.5, 0.2)
    hay(hp.x, hp.z, c.rot + 0.25)
    const bp = localToWorld(c.x, c.z, c.rot, -(c.w / 2 + 0.9), -0.4)
    barrel(bp.x, bp.z)
  }
  SHOPS.forEach((s, i) => {
    const sx = i % 2 ? 1 : -1
    const b1 = localToWorld(s.x, s.z, s.rot, sx * (s.w / 2 + 0.9), s.d / 2 + 0.2)
    barrel(b1.x, b1.z)
    const b2 = localToWorld(s.x, s.z, s.rot, sx * (s.w / 2 + 0.9), s.d / 2 + 1.1)
    barrel(b2.x, b2.z)
    if (i % 3 === 0) {
      const h = localToWorld(s.x, s.z, s.rot, -sx * (s.w / 2 + 1.3), -0.5)
      hay(h.x, h.z, s.rot + 1.3)
    }
  })
  {
    const g = buildWell()
    g.position.set(WELL.x, 0, WELL.z)
    group.add(g)
    addCyl(WELL.x, WELL.z, 1.45)
    fader.add(g, { kind: 'cyl', x: WELL.x, z: WELL.z, r: 1.5, bottom: 0, top: 3.6 }, 0.3)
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
  for (const [lx, lz] of LAMPS) {
    const p = { x: lx, z: lz }
    const lampG = new THREE.Group()
    group.add(lampG)
    box(0.18, 7.2, 0.18, 0x2f2a55, p.x, 3.6, p.z, lampG)
    box(0.6, 0.12, 0.6, 0x2f2a55, p.x, 7.3, p.z, lampG)
    box(0.46, 0.5, 0.46, 0xfff0a0, p.x, 7.6, p.z, lampG, { emissive: 0xffe070, ei: 1.1, plain: true })
    box(0.7, 0.1, 0.7, 0x2f2a55, p.x, 7.95, p.z, lampG)
    fader.add(lampG, { kind: 'cyl', x: p.x, z: p.z, r: 0.2, bottom: 0, top: 8.1 }, 0.25)
    addCyl(p.x, p.z, 0.25)
    lampTops.push(new THREE.Vector3(p.x, 7.9, p.z))
  }
  // гирлянды: каждый фонарь тянется к двум ближайшим соседям
  const linked = new Set<string>()
  lampTops.forEach((a, i) => {
    lampTops
      .map((b, j) => ({ j, d: a.distanceTo(b) }))
      .filter((o) => o.j !== i && o.d < 20)
      .sort((u, v) => u.d - v.d)
      .slice(0, 2)
      .forEach((o) => {
        const key = i < o.j ? `${i}-${o.j}` : `${o.j}-${i}`
        if (linked.has(key)) return
        linked.add(key)
        bunting(a, lampTops[o.j], 1.1 + o.d * 0.03)
      })
  })
  // от центрального столба — к ближайшим киоскам
  KIOSKS.slice()
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    .slice(0, 5)
    .forEach((k) => {
      const kp = localToWorld(k.x, k.z, k.rot, 0, -1.2)
      bunting(poleTop.clone(), new THREE.Vector3(kp.x, 3.9, kp.z), 0.9)
    })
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

  // ---------------- компьютер-телепорт: сюда мы прибываем из леса и отсюда уходим дальше ----------------
  const comp = buildComputer({ title: 'ЖДЁТ КЛЮЧЕЙ', sign: null, sub: 'ЗАКРЫТО', beam: 0.28 })
  comp.g.position.set(COMPUTER.x, 0, COMPUTER.z)
  comp.g.rotation.y = COMPUTER.rot
  group.add(comp.g)
  {
    const u = localToWorld(COMPUTER.x, COMPUTER.z, COMPUTER.rot, 2.2, 0)
    colliders.push({ type: 'box', x: COMPUTER.x, z: COMPUTER.z, hw: 1.7, hd: 0.85, rot: COMPUTER.rot, top: 1000, solid: true })
    colliders.push({ type: 'box', x: u.x, z: u.z, hw: 0.45, hd: 0.6, rot: COMPUTER.rot, top: 1000, solid: true })
    updaters.push((t, dt, f) => comp.update(t, dt, Math.hypot(f.x - COMPUTER_PAD.x, f.z - COMPUTER_PAD.z) < 45))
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
  for (const n of NOTICES) notice(n.lines, n.x, n.z, n.rot, n.bg, n.border)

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
    /** когда разбит (время мира), -1 — цел */
    brokenAt: number
  }
  let fairT = 0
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
      m.userData.noMerge = true // ящики разбиваются — прячутся по одному
      group.add(m)
      const idx = crates.length
      const col: Collider = { type: 'box', x, z, hw: 0.68, hd: 0.68, rot, top: base + 1.3, bottom: base, solid: true, crate: idx }
      colliders.push(col)
      crates.push({ idx, mesh: m, col, x, z, top: base + 1.3, alive: true, loot, above: -1, key, brokenAt: -1 })
      return idx
    }
    for (const c of CRATES) {
      // из ящиков сыплется вдвое меньше пакетов (было 5 и 6)
      const lower = addCrate(c.x, c.z, 0, c.rot, 3)
      if (c.stack) {
        const upper = addCrate(c.x, c.z, 1.3, c.rot + 0.2, c.key ? 0 : 3, !!c.key)
        crates[lower].above = upper
      }
    }
  }
  const crateAt = (c: Collider | null) => (c && c.crate !== undefined ? crates[c.crate] : null)
  let packetsRef: PacketField | null = null
  const breakCrate = (c: (typeof crates)[number], out: CrateHit[]) => {
    if (!c.alive) return
    c.alive = false
    c.brokenAt = fairT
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
  /** ящик с ключом (или ящик под ним) пока нельзя разбить: квест ещё не начат */
  const crateLocked = (c: (typeof crates)[number]): boolean => {
    if (c.key && questStage < 1) return true
    return c.above >= 0 && crates[c.above].alive && crateLocked(crates[c.above])
  }
  // обычный удар (вращение): ломает ящики вокруг героя. На котором стоишь — не трогаем.
  const spinCrates = (p: THREE.Vector3): CrateHit[] => {
    const out: CrateHit[] = []
    for (const c of crates) {
      if (!c.alive) continue
      const base = c.top - 1.3
      if (p.y > c.top - 0.2 || p.y + 1.7 < base) continue
      if (Math.hypot(p.x - c.x, p.z - c.z) > 2.15) continue
      if (crateLocked(c)) {
        if (!out.some((h) => h.locked)) out.push({ x: c.x, y: c.top, z: c.z, n: 0, locked: true })
        continue
      }
      breakCrate(c, out)
    }
    return out
  }
  const restoreCrate = (c: CrateRec) => {
    c.alive = true
    c.brokenAt = -1
    c.mesh.visible = true
    if (!colliders.includes(c.col)) colliders.push(c.col)
  }
  const resetCrates = () => {
    for (const c of crates) restoreCrate(c)
  }
  // ящики (кроме квестового) собираются заново, когда герой отошёл подальше — запасы пакетов возобновляются
  const CRATE_RESPAWN = 150
  updaters.push((t, _dt, focus) => {
    fairT = t
    for (const c of crates) {
      if (c.alive || c.key || c.brokenAt < 0 || t - c.brokenAt < CRATE_RESPAWN) continue
      if (Math.hypot(focus.x - c.x, focus.z - c.z) < 6) continue
      // верхний ящик стопки возвращается только на нижний
      const below = crates.find((o) => o.above === c.idx)
      if (below && !below.alive) continue
      restoreCrate(c)
    }
  })
  let emptied = false
  const syncQuest = (stage: number, mask: number, cake = false, worlds = false) => {
    questStage = stage
    // после тропы все ключи давно собраны: маяк снова горит над Филином, компьютер «молчит»,
    // пока Филин не расскажет про мегавирус; потом компьютер становится выбором мира
    quest.sync(cake ? 0 : stage, mask)
    comp.setTitle(cake ? (worlds ? 'ВЫБОР МИРА' : 'НЕТ СИГНАЛА') : stage >= 2 ? 'ДОМ ФИЛИНА' : 'ЖДЁТ КЛЮЧЕЙ')
    comp.setSub(cake ? (worlds ? '▶ ВЫБРАТЬ' : 'ПУСТО') : stage >= 2 ? '▶ ВОЙТИ' : 'ЗАКРЫТО')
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
    if (Math.hypot(x, z) < FAIR_R + 1.5 && (nearStructure(x, z, 1.8) || pathGap(x, z) < 1.6)) return
    const col = canopyCols[rand() < 0.62 ? Math.floor(rand() * 4) : 4 + Math.floor(rand() * 3)]
    // деревья рядом с площадью и у домика Филина — отдельные объекты: они становятся прозрачными, когда загораживают героя
    const fade = collide || Math.hypot(x, z) < 60 + GROW || Math.hypot(x - DECK.x, z - DECK.z) < 36
    treeSpots.push({ x, z, y: fairHeight(x, z), sc, col, lights, fade })
    if (collide) addCyl(x, z, 0.6 * sc)
  }
  // деревья на площади стоят вразнобой: не на дорожках и не вплотную к домам
  const placed: { x: number; z: number }[] = []
  const scatter = (count: number, r0: number, r1: number, gap: number, sc0: number, sc1: number, lights: boolean) => {
    for (let n = 0, i = 0; n < count && i < 600; i++) {
      const p = polar(rand() * 360, r0 + rand() * (r1 - r0))
      if (nearQuest(p.x, p.z, 1.6) || nearStructure(p.x, p.z, 2.8) || pathGap(p.x, p.z) < 2.8) continue
      if (placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < gap)) continue
      placed.push(p)
      addTree(p.x, p.z, sc0 + rand() * (sc1 - sc0), true, lights)
      n++
    }
  }
  scatter(12, 9, 44, 11, 1.25, 1.5, true)
  scatter(34, 44, FAIR_R - 1.6, 5.4, 1.1, 1.6, false)
  for (let i = 0; i < 380; i++) {
    const a = rand() * 360
    const r = 47.5 + GROW + Math.pow(rand(), 0.7) * 52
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
  for (const [bx, bz, rot] of BENCHES) {
    const g = new THREE.Group()
    g.position.set(bx, 0, bz)
    g.rotation.y = rot
    box(2.2, 0.12, 0.6, 0x9a6a44, 0, 0.5, 0, g)
    box(2.2, 0.5, 0.1, 0x9a6a44, 0, 0.85, -0.28, g)
    for (const sx of [-1, 1]) box(0.12, 0.5, 0.55, 0x3a3560, sx * 0.95, 0.25, 0, g)
    group.add(g)
    colliders.push({ type: 'box', x: bx, z: bz, hw: 1.15, hd: 0.35, rot, top: 1000, solid: true })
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
    const kb0 = balloons.length
    for (const k of KIOSKS) {
      for (const sx of [-1.65, 1.65]) {
        const lx = sx
        const lz = 1.15
        addBalloon(k.x + lx * Math.cos(k.rot) + lz * Math.sin(k.rot), 2.9, k.z - lx * Math.sin(k.rot) + lz * Math.cos(k.rot), 1.8 + rand() * 1.2)
      }
    }
    for (const b of balloons.slice(kb0)) tentObjs.push(b.g)
    for (const p of lampTops) addBalloon(p.x, p.y + 0.1, p.z, 2 + rand() * 1.5)
    for (const sx of [-1, 1]) addBalloon(sx * 5.4, 6.6, ARCH_Z, 2.4)
    const sb0 = balloons.length
    for (const s of SHOPS) for (const sx of [-1, 1]) {
      const p = { lx: sx * (s.w / 2 - 0.2), lz: s.d / 2 + 1.55 }
      addBalloon(s.x + p.lx * Math.cos(s.rot) + p.lz * Math.sin(s.rot), 3.2, s.z - p.lx * Math.sin(s.rot) + p.lz * Math.cos(s.rot), 2 + rand())
    }
    for (const b of balloons.slice(sb0)) tentObjs.push(b.g)
    updaters.push((t) => {
      for (const b of balloons) {
        b.g.rotation.z = Math.sin(t * 1.3 + b.ph) * 0.09
        b.g.rotation.x = Math.cos(t * 1.1 + b.ph) * 0.07
      }
    })
  }

  // ---------------- цветы вне площади ----------------
  {
    const FN = 480
    const heads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ emissive: 0x222222 }), FN)
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), mat(0x2e8a3a, { plain: true }), FN)
    const petals = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
    const o = new THREE.Object3D()
    const tc = new THREE.Color()
    let nf = 0
    for (let i = 0; i < 7000 && nf < FN; i++) {
      const a = rand() * 360
      const r = 12 + rand() * (FAIR_R - 13)
      const p = polar(a, r)
      if (nearQuest(p.x, p.z, -2) || isPaved(p.x, p.z, 1.0) || nearStructure(p.x, p.z, 1.0)) continue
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
      const p = polar(rand() * 360, Math.sqrt(rand()) * (FAIR_R + 2))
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
  // вдоль дорожек — по обе стороны вперемешку
  for (const q of PATHS) {
    const sp = samplePath(q.pts, 3.6)
    sp.forEach((c, i) => {
      if (i < 1 || Math.hypot(c[0], c[1]) < 8) return
      const a = sp[Math.max(0, i - 1)]
      const b = sp[Math.min(sp.length - 1, i + 1)]
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const side = (i % 2 ? 1 : -1) * 0.9
      addPkt(c[0] - ((b[1] - a[1]) / tl) * side, c[1] + ((b[0] - a[0]) / tl) * side)
    })
  }
  // вокруг деревьев с огоньками
  for (const t of treeSpots) if (t.lights) for (let i = 0; i < 4; i++) addPkt(t.x + Math.cos(i * 1.57 + t.x) * 2.6, t.z + Math.sin(i * 1.57 + t.x) * 2.6)
  // за магазинами и киосками
  for (const s of SHOPS) for (const lx of [-3.5, 0, 3.5]) {
    const q = localToWorld(s.x, s.z, s.rot, lx, -(s.d / 2 + 2.4))
    addPkt(q.x, q.z)
  }
  for (const k of KIOSKS) {
    const q = localToWorld(k.x, k.z, k.rot, 0, -2.7)
    addPkt(q.x, q.z)
  }
  // по краю площади — повод обойти деревню
  for (let i = 0; i < 24; i++) {
    const p = polar(i * 15 + 4, FAIR_R - 3)
    addPkt(p.x, p.z)
  }
  // над скамейками — повод попрыгать
  for (const b of BENCHES) addPkt(b[0], b[1], 2.6)
  // над ящиками
  for (const c of CRATES) if (c.stack) addPkt(c.x, c.z - 2.4, 1.2)
  // вдоль лестницы к домику и на площадке — «хлебные крошки» к Филину
  for (let i = 2; i <= STAIRS.n; i += 3) pts.push(new THREE.Vector3(0, i * STAIR_RISE + 1.1, STAIRS.z0 - (i - 0.5) * STAIRS.run))
  for (const [px, pz] of [[-3.2, DECK.z + 3], [3.2, DECK.z + 3], [-5.8, DECK.z - 3], [5.8, DECK.z - 3]]) pts.push(new THREE.Vector3(px, DECK_Y + 1.1, pz))
  const packets = new PacketField(thinPackets(pts), 36, fairHeight)
  // собранные пакеты возвращаются на свои места (валюта для магазинов должна возобновляться)
  packets.respawnAfter = 75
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
    computerPos: new THREE.Vector3(COMPUTER_PAD.x, 0, COMPUTER_PAD.z),
    setComputerOn: (on: boolean) => comp.setOn(on),
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: () => {},
    resetCheckpoints: () => {},
    smashCrates,
    spinCrates,
    fader,
    quest: { ...quest, sync: syncQuest },
    showPackets: (on: boolean) => {
      packets.group.visible = on
    },
    setEmpty: (on: boolean) => {
      if (on === emptied) return
      emptied = on
      // палатки, лавки, шарики и коллайдеры остаются на месте; пропадают только названия на вывесках.
      // TODO: когда звери вернутся на ярмарку — вызвать setEmpty(false) (названия появятся снова)
      // или по одному «возвращать» названия палаток по мере спасения жителей.
      for (const root of tentObjs) {
        root.traverse((n) => {
          const m = n as THREE.Mesh
          if (!m.isMesh || Array.isArray(m.material)) return
          const mt = m.material as THREE.MeshBasicMaterial
          const id = mt.userData?.nameSign as number | undefined
          if (id === undefined) return
          const sgn = NAME_SIGNS[id]
          mt.map = on ? (sgn.blank ??= sgn.make()) : sgn.full
          mt.needsUpdate = true
        })
      }
    },
    onBounce: (c, power, px, pz) => quest.onBounce(c, power, px, pz),
    onEnter: () => {
      packets.reset()
      resetCrates()
      quest.reset()
      fader.reset()
    },
  }
}

export { clamp }
