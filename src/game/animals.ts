import * as THREE from 'three'
import { box, mesh } from './materials'
import { optimizeRig } from './optimize'

export type Kind = 'fox' | 'owl' | 'frog' | 'rabbit' | 'bear' | 'cat' | 'dog' | 'mouse' | 'hedgehog'

/** Одежда и перекраска: зверушки с одинаковым видом выглядят по-разному */
export interface Outfit {
  /** футболка / свитер */
  shirt?: number
  stripe?: number
  hat?: 'cap' | 'top' | 'chef' | 'sun' | 'party' | 'beret' | 'beanie'
  hatCol?: number
  scarf?: number
  apron?: number
  bow?: number
  glasses?: number
  shades?: boolean
  /** не надевать «фирменную» одежду вида (шарф лиса, шапку медведя и т.д.) */
  noBuiltin?: boolean
  palette?: { body?: number; belly?: number; dark?: number }
}

export interface AnimalRig {
  root: THREE.Group
  body: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  legs: THREE.Group[]
  tail: THREE.Group | null
  kind: Kind
  height: number
}

interface Spec {
  body: number
  belly: number
  dark: number
  head?: number
  scale: number
  headW: number
  headH: number
  headD: number
  torsoW: number
  torsoH: number
  legH: number
  ears: 'point' | 'long' | 'round' | 'tuft' | 'floppy' | 'big' | 'none'
  earCol?: number
  earIn?: number
  tail: 'bushy' | 'ball' | 'long' | 'none'
  tailCol?: number
  tailTip?: number
  eyes: 'normal' | 'big' | 'closed' | 'top'
  muzzle?: { col: number; w: number; h: number; d: number }
  nose?: number
}

const SPECS: Record<Kind, Spec> = {
  fox: {
    body: 0xea7a2b, belly: 0xfff0d8, dark: 0x2c1a12, scale: 1,
    headW: 0.95, headH: 0.72, headD: 0.78, torsoW: 0.6, torsoH: 0.5, legH: 0.4,
    ears: 'point', earCol: 0xea7a2b, earIn: 0x2c1a12, tail: 'bushy', tailCol: 0xea7a2b, tailTip: 0xffffff,
    eyes: 'normal', muzzle: { col: 0xfff0d8, w: 0.42, h: 0.26, d: 0.38 }, nose: 0x111111,
  },
  owl: {
    body: 0x8c6a4b, belly: 0xf1deb8, dark: 0x4a3322, scale: 0.9,
    headW: 1.0, headH: 0.74, headD: 0.78, torsoW: 0.78, torsoH: 0.62, legH: 0.3,
    ears: 'tuft', earCol: 0x6b4d34, tail: 'none', eyes: 'big', nose: 0xf6a21e,
  },
  frog: {
    body: 0x5ccb4a, belly: 0xe8ffd0, dark: 0x2b7a2a, scale: 0.85,
    headW: 1.1, headH: 0.55, headD: 0.8, torsoW: 0.66, torsoH: 0.5, legH: 0.3,
    ears: 'none', tail: 'none', eyes: 'top', nose: 0x2b7a2a,
  },
  rabbit: {
    body: 0xf6f1f1, belly: 0xffe0ea, dark: 0xe9c7d3, scale: 0.85,
    headW: 0.88, headH: 0.7, headD: 0.74, torsoW: 0.56, torsoH: 0.5, legH: 0.36,
    ears: 'long', earCol: 0xf6f1f1, earIn: 0xff9fbd, tail: 'ball', tailCol: 0xffffff,
    eyes: 'normal', muzzle: { col: 0xffe0ea, w: 0.3, h: 0.2, d: 0.2 }, nose: 0xff6f9a,
  },
  bear: {
    body: 0x8a5a3a, belly: 0xd9b88c, dark: 0x4a2c1a, scale: 1.35,
    headW: 1.0, headH: 0.76, headD: 0.8, torsoW: 0.78, torsoH: 0.62, legH: 0.34,
    ears: 'round', earCol: 0x8a5a3a, earIn: 0xd9b88c, tail: 'ball', tailCol: 0x8a5a3a,
    eyes: 'closed', muzzle: { col: 0xd9b88c, w: 0.4, h: 0.26, d: 0.26 }, nose: 0x111111,
  },
  cat: {
    body: 0x8f93ad, belly: 0xe6e8f4, dark: 0x4a4d68, scale: 0.95,
    headW: 0.95, headH: 0.7, headD: 0.74, torsoW: 0.56, torsoH: 0.5, legH: 0.4,
    ears: 'point', earCol: 0x8f93ad, earIn: 0xffa8c8, tail: 'long', tailCol: 0x8f93ad, tailTip: 0x4a4d68,
    eyes: 'normal', muzzle: { col: 0xe6e8f4, w: 0.3, h: 0.2, d: 0.2 }, nose: 0xff7aa6,
  },
  dog: {
    body: 0xc98a4b, belly: 0xfff0d8, dark: 0x3a2414, scale: 1.1,
    headW: 0.96, headH: 0.74, headD: 0.8, torsoW: 0.66, torsoH: 0.54, legH: 0.38,
    ears: 'floppy', earCol: 0x6b4423, tail: 'ball', tailCol: 0xc98a4b,
    eyes: 'normal', muzzle: { col: 0xfff0d8, w: 0.44, h: 0.28, d: 0.36 }, nose: 0x111111,
  },
  mouse: {
    body: 0xb9bdd0, belly: 0xffe6ee, dark: 0x6c6f88, scale: 0.78,
    headW: 0.84, headH: 0.68, headD: 0.72, torsoW: 0.5, torsoH: 0.48, legH: 0.34,
    ears: 'big', earCol: 0xb9bdd0, earIn: 0xffa8c8, tail: 'long', tailCol: 0xffb0c8, tailTip: 0xff8fb0,
    eyes: 'normal', muzzle: { col: 0xffe6ee, w: 0.24, h: 0.18, d: 0.22 }, nose: 0xff6f9a,
  },
  // Ёж: колючая спина (см. блок «колючки» ниже), вытянутая мордочка с тёмным носом
  hedgehog: {
    body: 0xb98d5f, belly: 0xffe9d0, dark: 0x4a3322, scale: 1.0,
    headW: 0.82, headH: 0.64, headD: 0.8, torsoW: 0.74, torsoH: 0.6, legH: 0.32,
    ears: 'round', earCol: 0xb98d5f, earIn: 0xffc9a8, tail: 'none',
    eyes: 'normal', muzzle: { col: 0xffe9d0, w: 0.36, h: 0.24, d: 0.46 }, nose: 0x1a1008,
  },
}

export function createAnimal(kind: Kind, o: Outfit = {}): AnimalRig {
  const base = SPECS[kind]
  const s: Spec = { ...base }
  if (o.palette) {
    if (o.palette.body !== undefined) {
      s.body = o.palette.body
      if (base.earCol === base.body) s.earCol = o.palette.body
      if (base.tailCol === base.body) s.tailCol = o.palette.body
    }
    if (o.palette.belly !== undefined) s.belly = o.palette.belly
    if (o.palette.dark !== undefined) s.dark = o.palette.dark
  }
  const builtin = !o.noBuiltin
  const legs: THREE.Group[] = []
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  // ноги
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group()
    leg.position.set(sx * s.torsoW * 0.3, s.legH, 0)
    box(0.2, s.legH, 0.22, s.body, 0, -s.legH / 2, 0, leg)
    box(0.24, 0.1, 0.34, s.dark, 0, -s.legH + 0.05, 0.06, leg)
    if (kind === 'frog') box(0.34, 0.07, 0.5, s.body, 0, -s.legH + 0.035, 0.15, leg)
    if (kind === 'rabbit' && builtin) box(0.26, 0.18, 0.28, 0x2f6fe0, 0, -0.1, 0, leg) // штанины шорт
    body.add(leg)
    legs.push(leg)
  }
  // торс
  const ty = s.legH + s.torsoH / 2 - 0.02
  box(s.torsoW, s.torsoH, 0.46, s.body, 0, ty, 0, body)
  box(s.torsoW * 0.66, s.torsoH * 0.78, 0.04, s.belly, 0, ty - 0.02, 0.23, body)
  // руки
  const mkArm = (sx: number) => {
    const g = new THREE.Group()
    g.position.set(sx * (s.torsoW / 2 + 0.07), s.legH + s.torsoH - 0.1, 0)
    if (kind === 'owl') {
      box(0.1, 0.5, 0.3, 0x6b4d34, 0, -0.22, 0, g)
      box(0.1, 0.18, 0.22, 0x4a3322, 0, -0.5, 0, g)
    } else {
      box(0.17, 0.38, 0.17, s.body, 0, -0.17, 0, g)
      box(0.19, 0.12, 0.19, s.dark, 0, -0.38, 0, g)
      if (kind === 'rabbit' && builtin) box(0.22, 0.16, 0.22, 0xffc83a, 0, -0.04, 0, g) // рукав футболки
    }
    body.add(g)
    return g
  }
  const armL = mkArm(1)
  const armR = mkArm(-1)

  // голова
  const head = new THREE.Group()
  const hy = s.legH + s.torsoH + s.headH / 2 - 0.02
  head.position.set(0, hy, 0.02)
  body.add(head)
  box(s.headW, s.headH, s.headD, s.head ?? s.body, 0, 0, 0, head)
  const fz = s.headD / 2

  // морда
  if (s.muzzle) {
    box(s.muzzle.w, s.muzzle.h, s.muzzle.d, s.muzzle.col, 0, -s.headH * 0.2, fz + s.muzzle.d / 2 - 0.04, head)
    box(0.12, 0.09, 0.08, s.nose ?? 0x111111, 0, -s.headH * 0.2 + s.muzzle.h / 2 - 0.02, fz + s.muzzle.d - 0.02, head)
    box(0.16, 0.04, 0.02, 0x7a2a2a, 0, -s.headH * 0.2 - 0.07, fz + s.muzzle.d - 0.035, head)
  }

  // глаза
  const ey = s.headH * 0.08
  const ex = s.headW * 0.22
  for (const sx of [-1, 1]) {
    if (s.eyes === 'normal') {
      box(0.17, 0.2, 0.03, 0xffffff, sx * ex, ey, fz + 0.005, head)
      box(0.1, 0.14, 0.03, 0x1a1008, sx * ex, ey, fz + 0.025, head)
      box(0.04, 0.04, 0.03, 0xffffff, sx * ex + 0.02, ey + 0.04, fz + 0.045, head)
    } else if (s.eyes === 'big') {
      const ring = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 10), 0xffe9b0, sx * 0.25, 0.02, fz + 0.02, head)
      ring.rotation.x = Math.PI / 2
      const iris = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 10), 0xffc21a, sx * 0.25, 0.02, fz + 0.05, head)
      iris.rotation.x = Math.PI / 2
      box(0.12, 0.14, 0.04, 0x0a0a0a, sx * 0.25, 0.02, fz + 0.085, head)
      box(0.04, 0.04, 0.04, 0xffffff, sx * 0.25 + 0.03, 0.07, fz + 0.1, head)
    } else if (s.eyes === 'closed') {
      box(0.18, 0.04, 0.03, 0x2a170d, sx * ex, ey, fz + 0.01, head)
    } else if (s.eyes === 'top') {
      box(0.3, 0.3, 0.3, s.body, sx * 0.3, s.headH / 2 + 0.08, 0.1, head)
      box(0.22, 0.22, 0.04, 0xffffff, sx * 0.3, s.headH / 2 + 0.08, 0.26, head)
      box(0.12, 0.14, 0.04, 0x0a0a0a, sx * 0.3, s.headH / 2 + 0.08, 0.285, head)
      box(0.04, 0.04, 0.04, 0xffffff, sx * 0.3 + 0.03, s.headH / 2 + 0.13, 0.3, head)
    }
  }
  if (kind === 'frog') {
    box(s.headW * 0.9, 0.05, 0.03, s.dark, 0, -0.1, fz + 0.005, head)
    box(0.07, 0.07, 0.03, s.dark, -0.15, 0.02, fz + 0.01, head)
    box(0.07, 0.07, 0.03, s.dark, 0.15, 0.02, fz + 0.01, head)
    box(0.5, 0.1, 0.03, 0xff8fa8, 0, -0.17, fz + 0.005, head)
  }
  if (kind === 'owl') {
    const beak = mesh(new THREE.ConeGeometry(0.1, 0.2, 4), 0xf6a21e, 0, -0.14, fz + 0.1, head)
    beak.rotation.x = Math.PI / 2
    beak.rotation.y = Math.PI / 4
    // «брови»
    box(0.9, 0.1, 0.04, 0x6b4d34, 0, 0.3, fz + 0.005, head)
  }
  if (kind === 'cat') {
    for (const sx of [-1, 1]) {
      for (const dy of [-0.03, 0.03]) {
        const w = box(0.22, 0.015, 0.015, 0xffffff, sx * 0.3, -0.12 + dy, fz + 0.1, head)
        w.rotation.z = sx * dy * 3
      }
    }
    // шапка-наушники
    if (builtin) {
      box(0.16, 0.3, 0.3, 0x7a4de0, 0.54, 0.02, 0, head)
      box(0.16, 0.3, 0.3, 0x7a4de0, -0.54, 0.02, 0, head)
      box(1.1, 0.07, 0.1, 0x3d2a7a, 0, s.headH / 2 + 0.05, 0, head)
    }
  }
  if (kind === 'dog') {
    // пятно вокруг глаза
    box(0.26, 0.26, 0.03, s.earCol!, -ex, ey, fz + 0.002, head)
  }
  if (kind === 'mouse') {
    for (const sx of [-1, 1]) {
      for (const dy of [-0.03, 0.03]) {
        const w = box(0.2, 0.014, 0.014, 0xffffff, sx * 0.22, -0.13 + dy, fz + 0.12, head)
        w.rotation.z = sx * dy * 3
      }
    }
  }
  if (kind === 'bear' && builtin) {
    // сонная шапочка
    box(0.7, 0.2, 0.7, 0x3a6fe0, 0, s.headH / 2 + 0.08, -0.02, head)
    box(0.5, 0.2, 0.5, 0x3a6fe0, 0.05, s.headH / 2 + 0.28, -0.05, head)
    box(0.16, 0.16, 0.16, 0xffffff, 0.12, s.headH / 2 + 0.46, -0.05, head)
  }
  if (kind === 'fox' && builtin) {
    // бирюзовый шарф
    box(s.torsoW + 0.1, 0.14, 0.52, 0x2fc7b8, 0, s.legH + s.torsoH - 0.02, 0, body)
    box(0.14, 0.36, 0.06, 0x2fc7b8, 0.14, s.legH + s.torsoH - 0.2, 0.28, body)
  }
  if (kind === 'rabbit' && builtin) {
    // футболка и шорты
    box(s.torsoW + 0.06, 0.36, 0.5, 0xffc83a, 0, s.legH + s.torsoH - 0.18, 0, body)
    box(s.torsoW + 0.07, 0.07, 0.51, 0x27c9a8, 0, s.legH + s.torsoH - 0.3, 0, body)
    box(0.16, 0.12, 0.02, 0xffffff, 0, s.legH + s.torsoH - 0.12, 0.26, body)
    box(s.torsoW + 0.08, 0.22, 0.52, 0x2f6fe0, 0, s.legH + 0.08, 0, body)
    box(0.04, 0.14, 0.02, 0xeaf0ff, 0.06, s.legH + 0.12, 0.26, body)
  }

  // уши
  const eH = s.headH / 2
  for (const sx of [-1, 1]) {
    if (s.ears === 'point') {
      const e = mesh(new THREE.ConeGeometry(0.2, 0.46, 4), s.earCol!, sx * s.headW * 0.3, eH + 0.2, -0.04, head)
      e.rotation.y = Math.PI / 4
      e.rotation.z = -sx * 0.18
      const i = mesh(new THREE.ConeGeometry(0.11, 0.32, 4), s.earIn!, sx * s.headW * 0.3, eH + 0.15, 0.03, head)
      i.rotation.y = Math.PI / 4
      i.rotation.z = -sx * 0.18
    } else if (s.ears === 'long') {
      const g = new THREE.Group()
      g.position.set(sx * 0.2, eH, -0.02)
      g.rotation.z = -sx * 0.14
      box(0.16, 0.7, 0.1, s.earCol!, 0, 0.35, 0, g)
      box(0.09, 0.56, 0.04, s.earIn!, 0, 0.35, 0.05, g)
      head.add(g)
    } else if (s.ears === 'round') {
      const e = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 8), s.earCol!, sx * s.headW * 0.36, eH - 0.01, -0.04, head)
      e.rotation.x = Math.PI / 2
      const i = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 8), s.earIn!, sx * s.headW * 0.36, eH - 0.01, 0.01, head)
      i.rotation.x = Math.PI / 2
    } else if (s.ears === 'floppy') {
      const g = new THREE.Group()
      g.position.set(sx * (s.headW / 2 + 0.03), eH - 0.05, -0.02)
      g.rotation.z = sx * 0.12
      box(0.14, 0.5, 0.3, s.earCol!, sx * 0.02, -0.22, 0, g)
      box(0.1, 0.12, 0.26, s.dark, sx * 0.02, -0.5, 0, g)
      head.add(g)
    } else if (s.ears === 'big') {
      const e = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 10), s.earCol!, sx * s.headW * 0.4, eH + 0.04, -0.06, head)
      e.rotation.x = Math.PI / 2
      const i = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 10), s.earIn!, sx * s.headW * 0.4, eH + 0.04, -0.01, head)
      i.rotation.x = Math.PI / 2
    } else if (s.ears === 'tuft') {
      const e = mesh(new THREE.ConeGeometry(0.15, 0.36, 4), s.earCol!, sx * 0.36, eH + 0.14, -0.04, head)
      e.rotation.y = Math.PI / 4
      e.rotation.z = -sx * 0.4
    }
  }

  // колючки ежа: густая «шуба» на спине и затылке
  if (kind === 'hedgehog') {
    const spikeCols = [0x5a3d26, 0x7a5636, 0x3f2a1a, 0x6b4a2e]
    const spikeGeo = new THREE.ConeGeometry(0.1, 0.46, 4)
    for (let iy = 0; iy < 5; iy++) {
      for (let ix = 0; ix < 6; ix++) {
        const x = (ix - 2.5) * 0.15 + (iy % 2) * 0.05
        const y = s.legH + 0.04 + iy * 0.135
        const sp = mesh(spikeGeo, spikeCols[(ix + iy) % spikeCols.length], x, y, -0.27 - iy * 0.015, body)
        sp.rotation.x = -1.32 + iy * 0.16
        sp.rotation.z = (ix - 2.5) * -0.07
        sp.rotation.y = ix * 0.9
      }
    }
    for (let ix = 0; ix < 5; ix++) {
      const sp = mesh(spikeGeo, spikeCols[ix % spikeCols.length], (ix - 2) * 0.15, s.headH / 2 - 0.03, -0.26, head)
      sp.rotation.x = -0.95
      sp.rotation.z = (ix - 2) * -0.1
    }
  }

  // хвост
  let tail: THREE.Group | null = null
  if (s.tail !== 'none') {
    tail = new THREE.Group()
    tail.position.set(0, s.legH + 0.12, -0.22)
    body.add(tail)
    if (s.tail === 'bushy') {
      tail.rotation.x = -0.9
      box(0.34, 0.3, 0.34, s.tailCol!, 0, 0.15, 0, tail)
      box(0.44, 0.3, 0.44, s.tailCol!, 0, 0.42, 0.0, tail)
      box(0.38, 0.28, 0.38, s.tailCol!, 0, 0.68, 0.0, tail)
      box(0.28, 0.24, 0.28, s.tailTip!, 0, 0.92, 0, tail)
    } else if (s.tail === 'ball') {
      box(0.28, 0.28, 0.28, s.tailCol!, 0, 0.08, -0.06, tail)
    } else if (s.tail === 'long') {
      tail.rotation.x = -0.6
      let p: THREE.Group = tail
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Group()
        seg.position.y = i === 0 ? 0 : 0.2
        seg.rotation.x = i === 0 ? 0 : 0.22
        box(0.13, 0.22, 0.13, i === 5 ? s.tailTip! : s.tailCol!, 0, 0.1, 0, seg)
        p.add(seg)
        p = seg
      }
    }
  }

  // ---------------- одежда ----------------
  const ty2 = s.legH + s.torsoH / 2 - 0.02
  const top = s.headH / 2
  if (o.shirt !== undefined) {
    box(s.torsoW + 0.06, s.torsoH * 0.82, 0.5, o.shirt, 0, ty2 + 0.03, 0, body)
    if (o.stripe !== undefined) {
      box(s.torsoW + 0.07, 0.07, 0.51, o.stripe, 0, ty2 + 0.12, 0, body)
      box(s.torsoW + 0.07, 0.07, 0.51, o.stripe, 0, ty2 - 0.06, 0, body)
    }
    for (const arm of [armL, armR]) box(0.21, 0.17, 0.21, o.shirt, 0, -0.06, 0, arm)
  }
  if (o.apron !== undefined) {
    box(s.torsoW * 0.66, s.torsoH * 0.95, 0.05, o.apron, 0, ty2 - 0.04, 0.26, body)
    box(0.07, 0.3, 0.05, o.apron, -s.torsoW * 0.2, ty2 + s.torsoH * 0.5, 0.26, body)
    box(0.07, 0.3, 0.05, o.apron, s.torsoW * 0.2, ty2 + s.torsoH * 0.5, 0.26, body)
    box(s.torsoW * 0.4, 0.14, 0.06, 0xffffff, 0, ty2 - 0.12, 0.29, body)
  }
  if (o.scarf !== undefined) {
    box(s.torsoW + 0.12, 0.14, 0.54, o.scarf, 0, s.legH + s.torsoH - 0.02, 0, body)
    box(0.14, 0.38, 0.06, o.scarf, 0.16, s.legH + s.torsoH - 0.22, 0.29, body)
  }
  if (o.bow !== undefined) {
    const by = s.legH + s.torsoH - 0.01
    box(0.14, 0.14, 0.06, o.bow, -0.12, by, 0.25, body)
    box(0.14, 0.14, 0.06, o.bow, 0.12, by, 0.25, body)
    box(0.08, 0.1, 0.08, 0xffffff, 0, by, 0.26, body)
  }
  if (o.glasses !== undefined && kind !== 'frog') {
    const gx = kind === 'owl' ? 0.25 : s.headW * 0.22
    const gy = kind === 'owl' ? 0.02 : s.headH * 0.08
    const gz = fz + (kind === 'owl' ? 0.12 : 0.06)
    for (const sx of [-1, 1]) {
      const x = sx * gx
      if (o.shades) {
        box(0.27, 0.2, 0.04, o.glasses, x, gy, gz, head)
      } else {
        box(0.3, 0.035, 0.035, o.glasses, x, gy + 0.14, gz, head)
        box(0.3, 0.035, 0.035, o.glasses, x, gy - 0.14, gz, head)
        box(0.035, 0.3, 0.035, o.glasses, x - 0.15, gy, gz, head)
        box(0.035, 0.3, 0.035, o.glasses, x + 0.15, gy, gz, head)
      }
    }
    box(gx * 2 - 0.2, 0.04, 0.04, o.glasses, 0, gy + (o.shades ? 0.04 : 0.1), gz, head)
    for (const sx of [-1, 1]) box(0.04, 0.04, 0.4, o.glasses, sx * (s.headW / 2 + 0.01), gy + 0.05, gz - 0.2, head)
  }
  if (o.hat) {
    const hc = o.hatCol ?? 0xe0457b
    const hw = s.headW
    const hd = s.headD
    if (o.hat === 'cap') {
      box(hw + 0.05, 0.16, hd + 0.05, hc, 0, top + 0.04, -0.01, head)
      box(hw * 0.72, 0.05, 0.34, hc, 0, top - 0.02, hd / 2 + 0.2, head)
      box(0.1, 0.1, 0.1, 0xffffff, 0, top + 0.16, -0.01, head)
    } else if (o.hat === 'top') {
      box(hw + 0.34, 0.06, hd + 0.34, 0x20202c, 0, top + 0.02, 0, head)
      box(0.58, 0.52, 0.58, 0x20202c, 0, top + 0.3, 0, head)
      box(0.6, 0.1, 0.6, hc, 0, top + 0.12, 0, head)
    } else if (o.hat === 'chef') {
      box(0.66, 0.16, 0.66, 0xffffff, 0, top + 0.06, 0, head)
      box(0.8, 0.34, 0.8, 0xffffff, 0, top + 0.31, 0, head)
    } else if (o.hat === 'sun') {
      const brim = mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.05, 14), 0xf1d28a, 0, top + 0.02, 0, head)
      brim.castShadow = true
      mesh(new THREE.CylinderGeometry(0.4, 0.44, 0.24, 12), 0xf1d28a, 0, top + 0.14, 0, head)
      mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.07, 12), hc, 0, top + 0.07, 0, head)
    } else if (o.hat === 'party') {
      const cone = mesh(new THREE.ConeGeometry(0.26, 0.62, 8), hc, 0, top + 0.31, 0, head)
      cone.rotation.z = 0.08
      mesh(new THREE.SphereGeometry(0.09, 6, 5), 0xffe14a, 0.02, top + 0.64, 0, head, { emissive: 0xffc400, ei: 0.4 })
      mesh(new THREE.TorusGeometry(0.17, 0.03, 4, 10), 0xffffff, 0, top + 0.12, 0, head).rotation.x = Math.PI / 2
    } else if (o.hat === 'beret') {
      const b = mesh(new THREE.CylinderGeometry(0.46, 0.4, 0.13, 12), hc, 0.06, top + 0.06, 0, head)
      b.rotation.z = -0.14
      box(0.07, 0.1, 0.07, hc, 0.1, top + 0.17, 0, head)
    } else if (o.hat === 'beanie') {
      box(hw + 0.06, 0.24, hd + 0.06, hc, 0, top + 0.06, -0.01, head)
      box(hw + 0.1, 0.07, hd + 0.1, 0xffffff, 0, top - 0.04, -0.01, head)
      mesh(new THREE.SphereGeometry(0.11, 6, 5), 0xffffff, 0, top + 0.26, -0.01, head)
    }
  }

  root.traverse((ob) => {
    if ((ob as THREE.Mesh).isMesh) ob.castShadow = true
  })
  optimizeRig(root, [body, head, armL, armR, ...legs, tail])
  root.scale.setScalar(s.scale)
  const height = (s.legH + s.torsoH + s.headH + 0.5) * s.scale
  return { root, body, head, armL, armR, legs, tail, kind, height }
}
