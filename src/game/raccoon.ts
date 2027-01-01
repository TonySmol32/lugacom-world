import * as THREE from 'three'
import { box, mat, mesh } from './materials'
import { optimizeRig } from './optimize'
import { inEllipse, pixMat, pixelTexture, pointInPoly, taperGeo } from './pixel'

export interface RaccoonRig {
  root: THREE.Group
  body: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  jaw: THREE.Group
  eyes: THREE.Group[]
  armL: THREE.Group
  armR: THREE.Group
  handL: THREE.Group
  handR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  tail: THREE.Group
  tailSegs: THREE.Group[]
  phase: number
  blinkT: number
  jawOpen: number
  /** 0..1 — насколько хвост «замер» (бег / прыжок) */
  calm: number
}

// ---- палитра по референсу ----
const BR = 0x6b4328 // мех
const BR2 = 0x7d5030
const TAN = 0xd9b684
const CREAM = 0xf2e0b4
const DK = 0x3a2314
const MASK = 0x45281a
const HAND = 0x5a3519
const BLUE = 0x1a3fd6
const BLUE_L = 0x2d55ee
const WHITE = 0xe9e9ea
const GREEN = 0x5f8c2e
const GREEN_D = 0x4a7324
const SHOE = 0x1d48e0
const BLUSH = 0xf4a3a6
const MASK_W = 0x3d2315
const NOSE = 0x1a1210
const MOUTH = 0x5a2a20

// ---------------------------------------------------------------- текстуры
function headFrontTex() {
  // 50x40: мягкая тёмная «маска» вокруг больших глаз, светлые бровки, румянец, светлая мордочка
  return pixelTexture(
    50,
    40,
    (x, y) => {
      const lx = x < 25 ? x : 49 - x // 0..24, 24 — у оси симметрии
      // тонкая тёмная полоска со лба
      if ((lx >= 23 && y < 10) || (lx >= 24 && y < 13)) return 0x4c2d1a
      // маска: чуть скошена вниз к щекам — добрый «щенячий» взгляд
      if (inEllipse(lx, y, 12.5, 20.5, 9.8, 8.6, -0.3)) return MASK_W
      // светлые бровки
      if (inEllipse(lx, y, 12, 9.5, 5.2, 2.1, -0.3)) return CREAM
      // румянец
      if (inEllipse(lx, y, 5.6, 31.5, 3.6, 2.2, 0)) return BLUSH
      // светлая мордочка
      if (inEllipse(lx, y, 24.5, 31, 11, 8.5, 0) || y >= 29) return CREAM
      if (y < 15) return y < 6 ? BR : BR2
      return TAN
    },
    0.04,
    3,
  )
}

function headTopTex() {
  // ряд 0 = затылок, последний ряд = лоб
  return pixelTexture(
    40,
    32,
    (x, y) => {
      if (Math.abs(x - 19.5) < 2 && y >= 6) return DK
      if (y > 26 && Math.abs(x - 19.5) < 3.5) return DK
      return (x + y) % 7 === 0 ? BR2 : BR
    },
    0.07,
    5,
  )
}

function headSideTex(isPx: boolean) {
  return pixelTexture(
    32,
    30,
    (x, y) => {
      const fx = isPx ? x : 31 - x // 0 — у морды
      if (y < 7) return BR
      if (inEllipse(fx, y, 4, 13, 10, 4.2, 0.35)) return MASK
      if (fx < 17 && y >= 19) return CREAM
      if (fx < 22) return TAN
      return y > 20 ? BR2 : BR
    },
    0.07,
    isPx ? 7 : 8,
  )
}

function headBackTex() {
  return pixelTexture(40, 32, (_x, y) => (y >= 23 ? TAN : BR), 0.08, 9)
}

const LOGO_GREEN: [number, number][] = [
  [8, 12], [44, 22], [58, 32], [30, 36], [8, 28], [34, 30],
]
const LOGO_BLUE: [number, number][] = [
  [4, 44], [40, 34], [30, 46], [52, 56], [18, 52],
]

function hoodieFrontTex() {
  // 34x23 пикселя: синие рукава по бокам, белая вставка, логотип Z-стрелка, шнурки
  return pixelTexture(
    34,
    23,
    (x, y) => {
      const panelL = 8 - (y > 14 ? 1 : 0)
      const panelR = 25 + (y > 14 ? 1 : 0)
      if (x < panelL || x > panelR) return BLUE
      // шнурки
      if ((x === 12 || x === 21) && y < 11) return 0x4a6fd0
      if ((x === 12 || x === 21) && y === 11) return 0x2a45a0
      // логотип
      const lx = ((x - 9.5) / 15) * 64
      const ly = ((y - 7) / 14) * 64
      if (pointInPoly(lx, ly, LOGO_GREEN)) return 0x1fd865
      if (pointInPoly(lx, ly, LOGO_BLUE)) return 0x1636d0
      return WHITE
    },
    0.05,
    11,
  )
}

export function createRaccoon(): RaccoonRig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  // ---------- ноги и кроссовки ----------
  const mkLeg = (sx: number) => {
    const g = new THREE.Group()
    g.position.set(sx * 0.19, 0.56, 0)
    box(0.2, 0.36, 0.2, BR, 0, -0.18, 0, g)
    // кроссовок: синий верх, белая носочная часть, подошва и шнуровка
    box(0.3, 0.17, 0.44, SHOE, 0, -0.46, 0.07, g)
    box(0.3, 0.07, 0.3, 0x1636b8, 0, -0.36, -0.02, g) // голенище
    box(0.29, 0.12, 0.17, 0xeee3c4, 0, -0.49, 0.26, g) // носок
    box(0.32, 0.04, 0.24, 0x4f8cf5, 0, -0.43, 0.08, g) // боковая полоска
    box(0.33, 0.05, 0.5, 0xf4f4f4, 0, -0.545, 0.08, g) // подошва
    for (let i = 0; i < 3; i++) box(0.22, 0.02, 0.04, 0x7fb0ff, 0, -0.375 - i * 0.012, 0.02 + i * 0.075, g)
    body.add(g)
    return g
  }
  const legL = mkLeg(1)
  const legR = mkLeg(-1)

  // ---------- шорты карго ----------
  const shortsGeo = taperGeo(0.62, 0.34, 0.44, { bottom: 1.08, bottomZ: 1.05 })
  const shorts = new THREE.Mesh(shortsGeo, mat(GREEN))
  shorts.position.set(0, 0.67, 0)
  shorts.castShadow = true
  body.add(shorts)
  box(0.64, 0.05, 0.46, GREEN_D, 0, 0.83, 0, body) // пояс
  for (const sx of [-1, 1]) {
    box(0.07, 0.19, 0.22, GREEN_D, sx * 0.355, 0.64, 0.02, body) // карман
    box(0.072, 0.07, 0.22, 0x3e6320, sx * 0.357, 0.71, 0.02, body) // клапан
    box(0.02, 0.05, 0.05, 0xd8dccb, sx * 0.4, 0.69, 0.04, body) // пуговица
    box(0.02, 0.13, 0.02, 0xe8e8d8, sx * 0.04, 0.77, 0.235, body) // шнурки
  }
  box(0.02, 0.2, 0.01, 0x3e6320, 0, 0.7, 0.223, body)

  // ---------- торс / худи ----------
  const torso = new THREE.Group()
  torso.position.set(0, 0.82, 0)
  body.add(torso)
  const hoodieFront = pixMat(hoodieFrontTex())
  const blueM = mat(BLUE)
  const torsoMesh = new THREE.Mesh(taperGeo(0.66, 0.54, 0.44, { bottom: 1.04 }), [blueM, blueM, blueM, blueM, hoodieFront, blueM])
  torsoMesh.position.y = 0.27
  torsoMesh.castShadow = true
  torso.add(torsoMesh)
  box(0.7, 0.06, 0.46, 0x1632b0, 0, 0.02, 0, torso) // резинка
  box(0.5, 0.26, 0.22, BLUE_L, 0, 0.47, -0.2, torso) // капюшон
  box(0.38, 0.1, 0.1, BLUE_L, 0, 0.55, -0.12, torso)
  box(0.46, 0.1, 0.32, BLUE_L, 0, 0.5, 0.02, torso) // воротник
  box(0.2, 0.12, 0.2, BR, 0, 0.55, 0.06, torso) // шея

  // ---------- руки ----------
  const hands: THREE.Group[] = []
  const mkArm = (sx: number) => {
    const g = new THREE.Group()
    g.position.set(sx * 0.41, 0.46, 0)
    const sleeve = new THREE.Mesh(taperGeo(0.25, 0.4, 0.25, { bottom: 0.9, bottomZ: 0.9 }), mat(BLUE))
    sleeve.position.y = -0.17
    sleeve.castShadow = true
    g.add(sleeve)
    box(0.24, 0.07, 0.24, BLUE_L, 0, -0.35, 0, g) // манжета
    const hand = new THREE.Group()
    hand.position.set(0, -0.4, 0)
    box(0.2, 0.15, 0.17, HAND, 0, -0.06, 0, hand)
    for (let i = -1; i <= 1; i++) box(0.055, 0.1, 0.06, HAND, i * 0.065, -0.17, 0.02, hand)
    box(0.06, 0.09, 0.07, HAND, sx * 0.12, -0.07, 0.04, hand)
    g.add(hand)
    hands.push(hand)
    torso.add(g)
    return g
  }
  const armL = mkArm(1)
  const armR = mkArm(-1)

  // ---------- голова ----------
  const head = new THREE.Group()
  head.position.set(0, 1.69, 0.02)
  head.scale.setScalar(0.92)
  body.add(head)
  const headMats = [
    pixMat(headSideTex(true)),
    pixMat(headSideTex(false)),
    pixMat(headTopTex()),
    mat(CREAM),
    pixMat(headFrontTex()),
    pixMat(headBackTex()),
  ]
  const cranium = new THREE.Mesh(taperGeo(1.12, 0.78, 0.8, { front: 0.84, bottom: 0.92 }), headMats)
  cranium.castShadow = true
  head.add(cranium)

  const eyes: THREE.Group[] = []
  const EYE = 0x1a0e08
  const shine = { plain: true, emissive: 0xffffff, ei: 0.7 }
  for (const sx of [-1, 1]) {
    // большие блестящие глазки: скруглённые «пиксельные» овалы с двумя бликами
    const eye = new THREE.Group()
    eye.position.set(sx * 0.225, -0.01, 0.4)
    box(0.25, 0.25, 0.03, EYE, 0, 0, 0.012, eye, { plain: true })
    box(0.2, 0.31, 0.03, EYE, 0, 0, 0.012, eye, { plain: true })
    box(0.15, 0.09, 0.03, 0x8a4c22, 0, -0.1, 0.03, eye, { plain: true }) // тёплый отсвет снизу
    box(0.075, 0.075, 0.03, 0xffffff, -0.05, 0.08, 0.052, eye, shine)
    box(0.04, 0.04, 0.03, 0xffffff, 0.055, -0.06, 0.052, eye, shine)
    head.add(eye)
    eyes.push(eye)

    // круглые ушки с розовой серединкой
    const ear = new THREE.Group()
    ear.position.set(sx * 0.4, 0.43, -0.02)
    ear.rotation.z = -sx * 0.4
    const outer = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 10), BR, 0, 0, 0, ear)
    outer.rotation.x = Math.PI / 2
    const rim = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 10), CREAM, 0, 0.012, 0.075, ear)
    rim.rotation.x = Math.PI / 2
    const inner = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 10), 0xe9b0a0, 0, 0, 0.09, ear)
    inner.rotation.x = Math.PI / 2
    head.add(ear)

    // веснушки на мордочке
    box(0.022, 0.022, 0.012, MOUTH, sx * 0.1, -0.1, 0.512, head, { plain: true })
    box(0.022, 0.022, 0.012, MOUTH, sx * 0.125, -0.13, 0.51, head, { plain: true })
  }

  // короткая мордочка: верхняя челюсть, круглый носик, закрытая улыбка
  const snout = new THREE.Mesh(taperGeo(0.38, 0.16, 0.14, { front: 0.9, bottom: 0.95 }), mat(CREAM))
  snout.position.set(0, -0.13, 0.445)
  snout.castShadow = true
  head.add(snout)
  box(0.115, 0.065, 0.07, NOSE, 0, -0.07, 0.51, head, { plain: true })
  box(0.085, 0.09, 0.07, NOSE, 0, -0.07, 0.51, head, { plain: true })
  box(0.028, 0.022, 0.02, 0xffffff, -0.022, -0.047, 0.548, head, shine) // блик на носике
  box(0.016, 0.055, 0.012, MOUTH, 0, -0.15, 0.517, head, { plain: true })
  const smileL = box(0.07, 0.017, 0.012, MOUTH, -0.04, -0.188, 0.518, head, { plain: true })
  smileL.rotation.z = -0.4
  const smileR = box(0.07, 0.017, 0.012, MOUTH, 0.04, -0.188, 0.518, head, { plain: true })
  smileR.rotation.z = 0.4
  box(0.28, 0.025, 0.12, 0xc42a34, 0, -0.208, 0.44, head) // нёбо (видно, когда рот открыт)
  // нижняя челюсть — открывается
  const jaw = new THREE.Group()
  jaw.position.set(0, -0.215, 0.38)
  box(0.3, 0.07, 0.14, CREAM, 0, -0.03, 0.06, jaw)
  box(0.26, 0.02, 0.11, 0xd9363e, 0, 0.012, 0.06, jaw)
  box(0.14, 0.025, 0.08, 0xff7a8a, 0, 0.025, 0.06, jaw)
  head.add(jaw)

  // ---------- хвост ----------
  const tail = new THREE.Group()
  tail.position.set(0, 0.62, -0.24)
  body.add(tail)
  const tailSegs: THREE.Group[] = []
  tail.rotation.x = -1.25
  let parent: THREE.Group = tail
  const cols = [BR, CREAM, DK, CREAM, DK, CREAM, DK]
  const widths = [0.34, 0.42, 0.48, 0.5, 0.48, 0.42, 0.34]
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Group()
    seg.position.y = i === 0 ? 0 : 0.2
    seg.rotation.x = i === 0 ? 0 : 0.19
    const w = widths[i]
    const m = new THREE.Mesh(taperGeo(w, 0.23, w, { top: 0.93, topZ: 0.93 }), mat(cols[i]))
    m.position.y = 0.11
    m.castShadow = true
    seg.add(m)
    parent.add(seg)
    tailSegs.push(seg)
    parent = seg
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true
  })
  optimizeRig(root, [body, torso, head, jaw, ...eyes, armL, armR, hands[0], hands[1], legL, legR, tail, ...tailSegs])
  return {
    root, body, torso, head, jaw, eyes, armL, armR,
    handL: hands[0], handR: hands[1], legL, legR, tail, tailSegs,
    phase: 0, blinkT: 2, jawOpen: 0.05, calm: 0,
  }
}

export interface RaccoonAnim {
  dt: number
  t: number
  speed: number // 0..1
  grounded: boolean
  vy: number
  squash: number
  flip: number
  spin: number
  pounding: boolean
  waving: boolean
  talking: boolean
  cheering?: boolean
  /** повернуть голову влево/вправо (радианы) — «осматривается» */
  look?: number
  /** наклон головы вверх/вниз (радианы, минус — вверх) */
  lookUp?: number
  /** испуг / удивление: руки приподняты, рот открыт */
  alarmed?: boolean
  /** вращение-удар на земле: руки разведены в стороны */
  spinning?: boolean
}

export function animateRaccoon(rig: RaccoonRig, a: RaccoonAnim) {
  const { armL, armR, legL, legR, head, body, torso, tail, tailSegs } = rig
  const k = 1 - Math.exp(-18 * a.dt)
  const lerp = (cur: number, to: number) => cur + (to - cur) * k

  let lx = 0,
    rx = 0,
    alx = 0,
    arx = 0,
    alz = 0.12,
    arz = -0.12
  if (a.cheering) {
    // радость: руки вверх, ноги отбивают чечётку
    const s = Math.sin(a.t * 13)
    lx = a.grounded ? s * 0.35 : -0.5
    rx = a.grounded ? -s * 0.35 : 0.4
    alz = 2.65 + Math.sin(a.t * 13) * 0.3
    arz = -(2.65 + Math.sin(a.t * 13 + 1.6) * 0.3)
    alx = 0.1
    arx = 0.1
  } else if (a.spinning) {
    lx = 0.45
    rx = -0.45
    alz = 1.75
    arz = -1.75
    alx = 0
    arx = 0
  } else if (a.pounding) {
    lx = 0.3
    rx = -0.3
    alz = 0.5
    arz = -0.5
    alx = -0.4
    arx = -0.4
  } else if (!a.grounded) {
    const rising = a.vy > 0
    lx = rising ? -0.9 : -0.4
    rx = rising ? 0.6 : 0.5
    alz = rising ? 2.5 : 1.3
    arz = -alz
    alx = 0
    arx = 0
  } else if (a.speed > 0.05) {
    rig.phase += a.dt * (7 + a.speed * 7)
    const s = Math.sin(rig.phase)
    lx = s * 1.0 * a.speed
    rx = -s * 1.0 * a.speed
    alx = -s * 0.9 * a.speed
    arx = s * 0.9 * a.speed
    alz = 0.14
    arz = -0.14
  } else {
    rig.phase = 0
    const br = Math.sin(a.t * 2.2) * 0.04
    alz = 0.14 + br
    arz = -0.14 - br
  }
  if (a.grounded && a.waving && !a.pounding && !a.cheering) {
    arz = -(2.55 + Math.sin(a.t * 11) * 0.28)
    arx = -0.15
  }
  if (a.talking && a.grounded) {
    alz = 0.5 + Math.sin(a.t * 7) * 0.3
    alx = -0.5
  }
  if (a.alarmed && a.grounded && !a.cheering) {
    alz = 1.5 + Math.sin(a.t * 16) * 0.1
    arz = -alz
    alx = -0.2
    arx = -0.2
  }
  legL.rotation.x = lerp(legL.rotation.x, lx)
  legR.rotation.x = lerp(legR.rotation.x, rx)
  armL.rotation.x = lerp(armL.rotation.x, alx)
  armR.rotation.x = lerp(armR.rotation.x, arx)
  armL.rotation.z = lerp(armL.rotation.z, alz)
  armR.rotation.z = lerp(armR.rotation.z, arz)
  // кисти машут при приветствии / радости
  const handWob = a.cheering ? Math.sin(a.t * 18) * 0.5 : a.waving ? Math.sin(a.t * 11) * 0.35 : 0
  rig.handR.rotation.z = lerp(rig.handR.rotation.z, handWob)
  rig.handL.rotation.z = lerp(rig.handL.rotation.z, a.cheering ? -handWob : 0)

  // покачивание
  const bob = a.grounded && a.speed > 0.05 ? Math.abs(Math.sin(rig.phase)) * 0.06 * a.speed : 0
  const breathe = a.grounded && a.speed <= 0.05 ? Math.sin(a.t * 2.2) * 0.012 : 0
  body.position.y = bob + 0.9 * (1 - Math.cos(a.flip))
  body.position.z = -0.9 * Math.sin(a.flip)
  const sq = a.squash + breathe
  body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq))
  torso.rotation.y = a.grounded ? Math.sin(rig.phase) * 0.14 * a.speed : 0
  torso.rotation.x = a.grounded ? 0.12 * a.speed : -0.08
  head.rotation.y = lerp(head.rotation.y, (a.look ?? 0) + (a.talking ? Math.sin(a.t * 3) * 0.12 : 0))
  head.rotation.x = lerp(
    head.rotation.x,
    (a.lookUp ?? 0) +
      (a.cheering ? -0.25 + Math.sin(a.t * 13) * 0.06 : a.talking ? Math.sin(a.t * 6) * 0.06 : a.grounded ? -0.1 * a.speed : -a.vy * 0.012),
  )
  head.rotation.z = lerp(head.rotation.z, a.cheering ? Math.sin(a.t * 6.5) * 0.18 : a.waving ? Math.sin(a.t * 3) * 0.08 : 0)

  // рот: улыбка по умолчанию, болтает при разговоре, широко открыт при радости
  let jawTarget = 0.05
  if (a.cheering) jawTarget = 0.62 + Math.sin(a.t * 13) * 0.1
  else if (a.talking) jawTarget = 0.2 + Math.abs(Math.sin(a.t * 12)) * 0.4
  else if (a.alarmed) jawTarget = 0.5
  else if (a.spinning) jawTarget = 0.45
  else if (!a.grounded) jawTarget = 0.42
  else if (a.speed > 0.5) jawTarget = 0.1
  rig.jawOpen = lerp(rig.jawOpen, jawTarget)
  rig.jaw.rotation.x = rig.jawOpen

  // моргание
  rig.blinkT -= a.dt
  let lid = 1
  if (rig.blinkT < 0) {
    const u = -rig.blinkT / 0.14
    lid = u < 1 ? 1 - Math.sin(u * Math.PI) * 0.9 : 1
    if (u >= 1) rig.blinkT = 2 + Math.random() * 3
  }
  if (a.cheering) lid = 0.28 + Math.abs(Math.sin(a.t * 3)) * 0.1 // счастливый прищур
  for (const e of rig.eyes) e.scale.y = lid

  // кувырок / вращение
  body.rotation.x = a.flip
  body.rotation.y = a.spin

  // хвост: на бегу и в прыжке держится ровно (не трясётся), мягко виляет только когда стоим / радуемся
  const fast = a.cheering ? 2.5 : 1
  const moving = !a.cheering && (!a.grounded || a.speed > 0.05) ? 1 : 0
  rig.calm += (moving - rig.calm) * (1 - Math.exp(-7 * a.dt))
  const idle = 1 - rig.calm
  const wag = Math.sin(a.t * 3 * fast) * 0.15 * idle * (a.cheering ? 2.4 : 1)
  tail.rotation.z = lerp(tail.rotation.z, wag)
  const pose = -1.25 + (a.grounded ? 0.22 * rig.calm : 0.35) + (a.cheering ? 0.3 : 0)
  tail.rotation.x = lerp(tail.rotation.x, pose)
  for (let i = 1; i < tailSegs.length; i++) {
    tailSegs[i].rotation.z = Math.sin(a.t * 4 * fast - i * 0.6) * 0.08 * idle
  }
}
