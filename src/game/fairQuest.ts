import * as THREE from 'three'
import { box, mat, mesh } from './materials'
import { woodSignTexture, type Collider } from './level'
import { glowTexture } from './packets'
import type { OccluderFader } from './camFade'
import { beamTexture, candyTexture } from './fairTex'
import {
  DECK,
  DECK_S,
  DECK_Y,
  KEY_MUSH,
  KEY_ROOF,
  KEY_TOWER,
  OWL_HOUSE,
  OWL_SPOT,
  PORTAL,
  STAIRS,
  STAIR_RISE,
  fairHeight,
} from './fairLayout'

// =====================================================================
//  Квест Филина: домик на холме, лестница, портал и три ключа
//    1) башня-майское дерево с платформами
//    2) домик с плоской крышей — на неё забрасывает гриб-батут
//    3) ящик с нарисованным ключом на стопке ящиков
// =====================================================================

type Upd = (t: number, dt: number, focus: THREE.Vector3) => void

export interface QuestCtx {
  group: THREE.Group
  colliders: Collider[]
  updaters: Upd[]
  fader: OccluderFader
}

export interface QuestApi {
  /** stage: 0 — квест не начат, 1 — идёт, 2 — портал открыт; mask — собранные ключи (бит на ключ) */
  sync(stage: number, mask: number): void
  /** подобрать ключи рядом с игроком; возвращает номера подобранных */
  collect(p: THREE.Vector3): number[]
  /** разбит ящик с ключом: ключ вылетает из него */
  crateBroken(x: number, topY: number, z: number): void
  /** вход на уровень: ящики снова целые, ключ из ящика ещё не выпал */
  reset(): void
  portalPos: THREE.Vector3
  /** где лежит ключ (для подсказок) */
  keyPos(i: number): THREE.Vector3
}

const GOLD = 0xffd84a
const WOOD = 0x7a4a2c
const WOOD_L = 0xb9824f

interface KeyItem {
  group: THREE.Group
  key: THREE.Group
  glow: THREE.Sprite
  beam: THREE.Mesh
  base: THREE.Vector3
  vis: boolean
  taken: boolean
  pop: number
  born: number
}

export function buildQuest(ctx: QuestCtx): QuestApi {
  const { group, colliders, updaters, fader } = ctx
  const addSolidCyl = (x: number, z: number, r: number, top = 1000) => colliders.push({ type: 'cyl', x, z, r, top, solid: true })
  const addSolidBox = (x: number, z: number, hw: number, hd: number, top = 1000, rot?: number) =>
    colliders.push({ type: 'box', x, z, hw, hd, top, solid: true, rot })
  const beamTex = beamTexture()

  const makeBeam = (color: number, r: number, h: number, opacity: number) => {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 14, 1, true),
      new THREE.MeshBasicMaterial({ map: beamTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    )
    m.position.y = h / 2
    m.frustumCulled = false
    return m
  }

  // ------------------------------------------------------------ ключи
  const makeKeyModel = () => {
    const k = new THREE.Group()
    const m = { emissive: 0xffb800, ei: 0.55, plain: true }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 20), mat(GOLD, m))
    ring.position.y = 0.55
    ring.castShadow = false
    k.add(ring)
    const shaft = box(0.13, 0.95, 0.13, GOLD, 0, -0.05, 0, k, m)
    shaft.castShadow = false
    box(0.34, 0.12, 0.12, GOLD, 0.17, -0.38, 0, k, m).castShadow = false
    box(0.24, 0.12, 0.12, GOLD, 0.12, -0.22, 0, k, m).castShadow = false
    k.scale.setScalar(1.25)
    return k
  }
  const keys: KeyItem[] = []
  const addKeyItem = (x: number, y: number, z: number, visibleBeam = true): KeyItem => {
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    const key = makeKeyModel()
    key.position.y = y
    g.add(key)
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe08a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.9 }))
    glow.scale.setScalar(3.2)
    glow.position.y = y
    g.add(glow)
    const beam = makeBeam(0xffd060, 0.5, 34, visibleBeam ? 0.5 : 0)
    beam.position.y = y + 17 - 0.5
    g.add(beam)
    g.visible = false
    group.add(g)
    const it: KeyItem = { group: g, key, glow, beam, base: new THREE.Vector3(x, y, z), vis: false, taken: false, pop: -1, born: -99 }
    keys.push(it)
    return it
  }

  // ------------------------------------------------------------ 1. башня с платформами
  {
    const T = KEY_TOWER
    const g = new THREE.Group()
    g.position.set(T.x, 0, T.z)
    group.add(g)
    const poleH = T.n * T.rise + 3.4
    const candy = candyTexture(0xe53935, 0xffffff)
    candy.repeat.set(2, poleH / 1.6)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, poleH, 14), new THREE.MeshLambertMaterial({ map: candy }))
    pole.position.y = poleH / 2
    pole.castShadow = pole.receiveShadow = true
    g.add(pole)
    box(1.5, 0.5, 1.5, 0x7a4a2c, 0, 0.25, 0, g)
    // верхушка: шар и вращающиеся флажки
    mesh(new THREE.SphereGeometry(0.42, 12, 10), GOLD, 0, poleH + 0.3, 0, g, { emissive: 0xffc400, ei: 0.5, plain: true })
    const flags = new THREE.Group()
    flags.position.y = poleH - 0.7
    g.add(flags)
    const fcols = [0xe53935, 0xffffff, 0x1f66e5, 0xffd84a, 0x17b98a, 0xff5fa8, 0x7a52d6, 0xff8a2a]
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const f = new THREE.Mesh(new THREE.CircleGeometry(0.42, 3), new THREE.MeshLambertMaterial({ color: fcols[i], side: THREE.DoubleSide }))
      f.position.set(Math.cos(a) * 1.1, -0.4, Math.sin(a) * 1.1)
      f.rotation.set(0, -a + Math.PI / 2, Math.PI / 2 + 0.2)
      flags.add(f)
      const ln = box(1.1, 0.04, 0.04, 0x2a1a50, Math.cos(a) * 0.55, 0.15, Math.sin(a) * 0.55, flags, { plain: true })
      ln.rotation.y = -a
      ln.castShadow = false
    }
    updaters.push((t) => (flags.rotation.y = t * 0.6))
    addSolidCyl(T.x, T.z, 0.66)
    fader.add(g, { kind: 'cyl', x: T.x, z: T.z, r: 0.6, bottom: 0, top: poleH + 1 }, 0.25)

    // платформы идут вокруг столба по спирали, начиная со стороны площади
    const a0 = Math.atan2(-T.x, -T.z)
    const step = (64 * Math.PI) / 180
    const cols = [0xe53935, 0xffffff, 0x1f66e5, 0xffd84a, 0x17b98a, 0xff5fa8]
    let last = { x: 0, z: 0, top: 0 }
    for (let i = 0; i < T.n; i++) {
      const a = a0 + i * step
      const px = T.x + Math.sin(a) * T.rho
      const pz = T.z + Math.cos(a) * T.rho
      const top = (i + 1) * T.rise
      const pg = new THREE.Group()
      pg.position.set(px, 0, pz)
      group.add(pg)
      mesh(new THREE.CylinderGeometry(T.pr, T.pr * 0.82, 0.5, 18), 0x9a6a44, 0, top - 0.25, 0, pg, { flat: true })
      mesh(new THREE.CylinderGeometry(T.pr + 0.08, T.pr + 0.08, 0.1, 18), cols[i % cols.length], 0, top - 0.05, 0, pg, { flat: true, plain: true })
      mesh(new THREE.CylinderGeometry(T.pr - 0.35, T.pr - 0.35, 0.04, 18), 0xf4efe0, 0, top + 0.01, 0, pg, { plain: true })
      for (let k = 0; k < 8; k++) {
        const b = (k / 8) * Math.PI * 2
        mesh(new THREE.SphereGeometry(0.09, 6, 5), 0xfff0a0, Math.cos(b) * (T.pr - 0.1), top + 0.08, Math.sin(b) * (T.pr - 0.1), pg, { emissive: 0xffe070, ei: 1, plain: true }).castShadow = false
      }
      // кронштейн к столбу
      const len = Math.hypot(px - T.x, pz - T.z) - 0.4
      const br = box(0.3, 0.26, len, WOOD, 0, top - 0.62, 0, pg)
      br.position.set(((T.x - px) / 2) * 0.9 + 0.0, top - 0.62, ((T.z - pz) / 2) * 0.9)
      br.rotation.y = Math.atan2(T.x - px, T.z - pz)
      colliders.push({ type: 'cyl', x: px, z: pz, r: T.pr + 0.05, top, bottom: top - 0.55, solid: true })
      fader.add(pg, { kind: 'cyl', x: px, z: pz, r: T.pr, bottom: top - 0.65, top: top + 0.1 }, 0.2)
      last = { x: px, z: pz, top }
    }
    addKeyItem(last.x, last.top + 1.55, last.z)
  }

  // ------------------------------------------------------------ 2. домик с плоской крышей и гриб
  {
    const R = KEY_ROOF
    const g = new THREE.Group()
    g.position.set(R.x, 0, R.z)
    g.rotation.y = R.rot
    group.add(g)
    const { w, d, top } = R
    box(w + 0.5, 0.3, d + 0.5, 0xb8bdd6, 0, 0.15, 0, g)
    box(w, top - 0.6, d, 0xffcf7a, 0, 0.3 + (top - 0.6) / 2, 0, g)
    box(w + 0.06, 0.28, d + 0.06, 0xe53935, 0, 2.15, 0, g)
    box(w + 0.06, 0.1, d + 0.06, 0xffffff, 0, 2.34, 0, g)
    box(w + 0.45, 0.2, d + 0.45, 0xfff4e0, 0, top - 0.42, 0, g)
    box(w + 0.8, 0.32, d + 0.8, 0xc2552e, 0, top - 0.16, 0, g)
    // «мишень» для приземления
    ;[[1.5, 0xe53935], [1.1, 0xffffff], [0.7, 0xe53935], [0.3, GOLD]].forEach(([r, c], i) => {
      mesh(new THREE.CylinderGeometry(r as number, r as number, 0.02, 24), c as number, 0, top + 0.012 + i * 0.004, -0.2, g, { plain: true }).castShadow = false
    })
    // дымоход
    box(0.95, 1.7, 0.95, 0xa8503a, w / 2 - 0.9, top + 0.85, -d / 2 + 0.85, g)
    box(1.15, 0.2, 1.15, 0x7a3a28, w / 2 - 0.9, top + 1.75, -d / 2 + 0.85, g)
    const ch = new THREE.Vector3()
    ch.set(w / 2 - 0.9, 0, -d / 2 + 0.85)
    const chW = { x: R.x + ch.x * Math.cos(R.rot) + ch.z * Math.sin(R.rot), z: R.z - ch.x * Math.sin(R.rot) + ch.z * Math.cos(R.rot) }
    colliders.push({ type: 'box', x: chW.x, z: chW.z, hw: 0.6, hd: 0.6, rot: R.rot, top: top + 1.85, bottom: top, solid: true })
    // дверь, окна, цветы
    const fz = d / 2
    box(1.9, 2.75, 0.14, 0xffffff, 0, 0.3 + 1.37, fz + 0.04, g)
    box(1.55, 2.5, 0.18, 0x1f66e5, 0, 0.3 + 1.25, fz + 0.07, g)
    box(0.14, 0.14, 0.14, GOLD, 0.5, 0.3 + 1.2, fz + 0.2, g, { emissive: 0xffc400, ei: 0.4 })
    for (const sx of [-1, 1]) {
      const x = sx * 2.15
      box(1.3, 1.3, 0.14, 0xffffff, x, 1.95, fz + 0.04, g)
      box(1.05, 1.05, 0.18, 0x9fd8ff, x, 1.95, fz + 0.06, g, { emissive: 0x6fb8e8, ei: 0.35, plain: true })
      box(0.06, 1.05, 0.2, 0xffffff, x, 1.95, fz + 0.08, g)
      box(1.05, 0.06, 0.2, 0xffffff, x, 1.95, fz + 0.08, g)
      for (const s2 of [-1, 1]) box(0.34, 1.3, 0.1, 0x17b98a, x + s2 * 0.82, 1.95, fz + 0.1, g)
      box(1.5, 0.3, 0.4, WOOD, x, 1.12, fz + 0.3, g)
      const fc = [0xff5fa8, 0xffd84a, 0xffffff, 0xff8a2a, 0xb48cff]
      for (let k = 0; k < 5; k++) mesh(new THREE.SphereGeometry(0.13, 6, 5), fc[k], x - 0.56 + k * 0.28, 1.38, fz + 0.32, g, { emissive: fc[k], ei: 0.2, plain: true }).castShadow = false
    }
    for (let i = 0; i < 8; i++) {
      const c = i % 2 ? 0xffffff : 0xe53935
      const sl = box(0.3, 0.06, 1.05, c, -1.05 + i * 0.3, 3.2, fz + 0.5, g)
      sl.rotation.x = 0.25
    }
    // ступенька и указатель
    box(2.4, 0.18, 0.9, 0xb8bdd6, 0, 0.39, fz + 0.65, g)
    const sign = new THREE.Group()
    sign.position.set(3.3, 0, d / 2 + 3.4)
    g.add(sign)
    box(0.16, 2.0, 0.16, WOOD, 0, 1.0, 0, sign)
    box(2.5, 0.9, 0.12, 0x4a2a14, 0, 2.05, 0.04, sign)
    const sp = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.72), new THREE.MeshBasicMaterial({ map: woodSignTexture('ПРЫГАЙ НА ГРИБ!', 520, 164, 62, '#ffe9a8') }))
    sp.position.set(0, 2.05, 0.11)
    sign.add(sp)
    const sw = { x: R.x + 3.3 * Math.cos(R.rot) + (d / 2 + 3.4) * Math.sin(R.rot), z: R.z - 3.3 * Math.sin(R.rot) + (d / 2 + 3.4) * Math.cos(R.rot) }
    addSolidCyl(sw.x, sw.z, 0.25)
    colliders.push({ type: 'box', x: R.x, z: R.z, hw: w / 2 + 0.4, hd: d / 2 + 0.4, rot: R.rot, top, solid: true })
    fader.add(g, { kind: 'box', x: R.x, z: R.z, hw: w / 2 + 0.4, hd: d / 2 + 0.4, rot: R.rot, bottom: 0, top: top + 1.9 }, 0.18)

    // гриб-батут (тот же, что в лесу)
    const CAP_R = 2.6
    const CAP_Y0 = 0.62
    const CAP_H = 0.85
    const capPts: THREE.Vector2[] = [new THREE.Vector2(0.5, CAP_Y0 + 0.05), new THREE.Vector2(CAP_R * 0.88, CAP_Y0 - 0.12)]
    for (let i = 0; i <= 16; i++) {
      const a = (1 - i / 16) * (Math.PI / 2)
      capPts.push(new THREE.Vector2(Math.sin(a) * CAP_R, CAP_Y0 + Math.cos(a) * CAP_H))
    }
    const capGeo = new THREE.LatheGeometry(capPts, 28)
    const domeY = (r: number) => CAP_Y0 + CAP_H * Math.sqrt(Math.max(0, 1 - (r / CAP_R) ** 2))
    const gy = fairHeight(KEY_MUSH.x, KEY_MUSH.z)
    const mg = new THREE.Group()
    mg.position.set(KEY_MUSH.x, gy, KEY_MUSH.z)
    mesh(new THREE.CylinderGeometry(0.55, 0.8, 1.1, 10), 0xfff0dc, 0, 0.55, 0, mg)
    mesh(capGeo, 0xff4f9e, 0, 0, 0, mg, { emissive: 0xff2f7e, ei: 0.25, side: THREE.DoubleSide })
    const spot = (r: number, a: number, rad: number, col: number, em: number) => {
      const s = mesh(new THREE.SphereGeometry(rad, 8, 5), col, Math.cos(a) * r, domeY(r) + 0.02, Math.sin(a) * r, mg, { emissive: em, ei: 0.35 })
      s.scale.y = 0.4
    }
    spot(0, 0, 0.6, 0xffe14a, 0xffc400)
    for (let k = 0; k < 5; k++) spot(1.15, (k / 5) * Math.PI * 2 + 0.3, 0.27, 0xffffff, 0xffffff)
    for (let k = 0; k < 8; k++) spot(1.95, (k / 8) * Math.PI * 2, 0.3, 0xffffff, 0xffffff)
    group.add(mg)
    colliders.push({ type: 'cyl', x: KEY_MUSH.x, z: KEY_MUSH.z, r: CAP_R, top: gy + CAP_Y0 + CAP_H, solid: true, bounce: 21, profile: (dd) => gy + domeY(dd) })
    // ключ на крыше (чуть позади центра «мишени»)
    const kp = { x: R.x + Math.sin(R.rot) * -0.2, z: R.z + Math.cos(R.rot) * -0.2 }
    addKeyItem(kp.x, top + 1.5, kp.z)
  }

  // ------------------------------------------------------------ ключ из ящика (появляется при разбитии)
  const crateKey = addKeyItem(0, 0, 0, true)

  // ------------------------------------------------------------ 3. лестница и домик Филина
  const interior = new THREE.Group()
  const owlStairs = new THREE.Group()
  group.add(owlStairs, interior)
  {
    const g = owlStairs
    const Z0 = STAIRS.z0
    const RUN = STAIRS.run
    const hw = STAIRS.hw
    for (let i = 1; i <= STAIRS.n; i++) {
      const top = i * STAIR_RISE
      const zc = Z0 - (i - 0.5) * RUN
      box(hw * 2 + 0.1, 0.14, RUN + 0.06, i % 2 ? WOOD_L : 0xc48d58, 0, top - 0.07, zc, g)
      box(hw * 2, STAIR_RISE - 0.14, 0.1, WOOD, 0, top - 0.14 - (STAIR_RISE - 0.14) / 2, zc + RUN / 2 - 0.04, g)
      colliders.push({ type: 'box', x: 0, z: zc, hw, hd: RUN / 2, top, solid: true })
    }
    const zEnd = DECK_S
    const L = Math.hypot(Z0 - zEnd, DECK_Y)
    const ang = Math.atan2(DECK_Y, Z0 - zEnd)
    for (const sx of [-1, 1]) {
      // боковины (тетива)
      const sb = box(0.3, 0.5, L, 0x6b4423, sx * (hw - 0.1), DECK_Y / 2 - 0.35, (Z0 + zEnd) / 2, g)
      sb.rotation.x = ang
      // перила
      const rl = box(0.14, 0.14, L, WOOD_L, sx * (hw + 0.14), DECK_Y / 2 + 1.0, (Z0 + zEnd) / 2, g)
      rl.rotation.x = ang
      const rl2 = box(0.1, 0.1, L, WOOD_L, sx * (hw + 0.14), DECK_Y / 2 + 0.5, (Z0 + zEnd) / 2, g)
      rl2.rotation.x = ang
      for (let i = 0; i <= STAIRS.n; i += 2) {
        const top = Math.min(i, STAIRS.n) * STAIR_RISE
        const zc = Z0 - Math.max(0, i - 0.5) * RUN
        const ph = 1.0
        box(0.14, ph + 0.05, 0.14, WOOD, sx * (hw + 0.14), top + ph / 2 - 0.02, zc, g)
        const cc = [0xe53935, 0xffffff, 0x1f66e5][(i / 2) % 3]
        mesh(new THREE.SphereGeometry(0.12, 8, 6), cc, sx * (hw + 0.14), top + ph + 0.1, zc, g, { emissive: cc, ei: 0.2, plain: true })
        if (i % 4 === 0) {
          const gyy = fairHeight(sx * (hw + 0.14), zc)
          const hh = Math.max(0.2, top - 0.3 - (gyy - 0.4))
          box(0.3, hh, 0.3, 0x5a3a1c, sx * (hw - 0.1), gyy - 0.4 + hh / 2, zc, g)
        }
      }
    }
    const railZ = (Z0 + zEnd) / 2
    const railHd = (Z0 - zEnd) / 2
    for (const sx of [-1, 1]) addSolidBox(sx * (hw + 0.14), railZ, 0.12, railHd)

    // ворота — вход на тропу к домику
    const gz = Z0 + 0.7
    for (const sx of [-1, 1]) {
      box(0.42, 4.7, 0.42, WOOD, sx * 2.45, 2.35, gz, g)
      mesh(new THREE.SphereGeometry(0.3, 10, 8), GOLD, sx * 2.45, 4.9, gz, g, { emissive: 0xffc400, ei: 0.5, plain: true })
      addSolidCyl(sx * 2.45, gz, 0.32)
      const lan = mesh(new THREE.SphereGeometry(0.24, 10, 8), 0xfff0a0, sx * 2.0, 3.55, gz, g, { emissive: 0xffe070, ei: 1.2, plain: true })
      lan.castShadow = false
      box(0.04, 0.8, 0.04, 0x2a1a50, sx * 2.0, 4.0, gz, g, { plain: true })
    }
    box(5.8, 0.4, 0.4, 0x6b4423, 0, 4.5, gz, g)
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.8), new THREE.MeshBasicMaterial({ map: woodSignTexture('ДОМИК ФИЛИНА', 700, 164, 80, '#ffe9a8', '#2b2090') }))
    board.position.set(0, 3.7, gz + 0.04)
    g.add(board)
    const board2 = board.clone()
    board2.position.z = gz - 0.04
    board2.rotation.y = Math.PI
    g.add(board2)
    box(3.6, 0.9, 0.08, 0x4a2a14, 0, 3.7, gz, g)
    const cc2 = [0xe53935, 0xffffff, 0x1f66e5, 0xffd84a, 0x17b98a]
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(new THREE.CircleGeometry(0.25, 3), new THREE.MeshLambertMaterial({ color: cc2[i % cc2.length], side: THREE.DoubleSide }))
      const u = (i + 0.5) / 9
      f.position.set(-2.7 + u * 5.4, 4.3 - Math.sin(u * Math.PI) * 0.0 - 0.1, gz + 0.22)
      f.rotation.z = Math.PI
      g.add(f)
    }
    fader.add(g, { kind: 'box', x: 0, z: gz, hw: 2.6, hd: 0.3, bottom: 2.6, top: 5.2 }, 0.3)
  }

  // ---- площадка
  {
    const g = new THREE.Group()
    group.add(g)
    const D = DECK
    box(D.hw * 2, 0.45, D.hd * 2, 0xb88555, D.x, DECK_Y - 0.225, D.z, g)
    for (let x = -D.hw + 1; x < D.hw; x += 1) box(0.05, 0.02, D.hd * 2, 0x8a5a2c, D.x + x, DECK_Y + 0.005, D.z, g, { plain: true }).castShadow = false
    for (const sz of [-1, 1]) box(D.hw * 2 + 0.3, 0.3, 0.3, 0x6b4423, D.x, DECK_Y - 0.5, D.z + sz * (D.hd - 0.15), g)
    for (const sx of [-1, 1]) box(0.3, 0.3, D.hd * 2, 0x6b4423, D.x + sx * (D.hw - 0.15), DECK_Y - 0.5, D.z, g)
    // сваи
    for (let ix = 0; ix <= 4; ix++)
      for (const sz of [-1, 1]) {
        const x = D.x - D.hw + 0.5 + (ix * (D.hw * 2 - 1)) / 4
        const z = D.z + sz * (D.hd - 0.5)
        const th = fairHeight(x, z)
        const h = DECK_Y - 0.5 - (th - 0.6)
        box(0.42, h, 0.42, 0x5a3a1c, x, th - 0.6 + h / 2, z, g)
      }
    colliders.push({ type: 'box', x: D.x, z: D.z, hw: D.hw, hd: D.hd, top: DECK_Y, solid: false })
    // перила по периметру (кроме прохода к лестнице)
    const post = (x: number, z: number, i: number) => {
      box(0.18, 1.1, 0.18, WOOD, x, DECK_Y + 0.55, z, g)
      const cc = [0xe53935, 0xffffff, 0x1f66e5][i % 3]
      mesh(new THREE.SphereGeometry(0.15, 8, 6), cc, x, DECK_Y + 1.2, z, g, { emissive: cc, ei: 0.2, plain: true })
    }
    const rail = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0)
      const n = Math.max(1, Math.round(len / 1.7))
      for (let i = 0; i <= n; i++) post(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, i)
      for (const yy of [0.55, 1.0]) {
        const b = box(0.1, 0.1, len, WOOD_L, (x0 + x1) / 2, DECK_Y + yy, (z0 + z1) / 2, g)
        b.rotation.y = Math.atan2(x1 - x0, z1 - z0)
      }
    }
    const xl = D.x - D.hw + 0.15
    const xr = D.x + D.hw - 0.15
    const zs = DECK_S - 0.1
    const zn = D.z - D.hd + 0.15
    rail(xl, zs, -1.95, zs)
    rail(1.95, zs, xr, zs)
    rail(xl, zs, xl, zn)
    rail(xr, zs, xr, zn)
    rail(xl, zn, xr, zn)
    addSolidBox((xl - 1.95) / 2 - 0.0, zs, (-1.95 - xl) / 2, 0.12)
    addSolidBox((xr + 1.95) / 2, zs, (xr - 1.95) / 2, 0.12)
    addSolidBox(xl, D.z, 0.12, D.hd)
    addSolidBox(xr, D.z, 0.12, D.hd)
    addSolidBox(D.x, zn, D.hw, 0.12)
  }

  // ---- домик
  {
    const H = OWL_HOUSE
    const WH = 3.4
    const walls = new THREE.Group()
    const roof = new THREE.Group()
    walls.position.set(H.x, DECK_Y, H.z)
    roof.position.set(H.x, DECK_Y, H.z)
    group.add(walls, roof)
    const W2 = H.hw * 2
    const D2 = H.hd * 2
    const wallC = 0xc98d5a
    const beamC = 0x6b4423
    // стены
    box(W2, WH, 0.3, wallC, 0, WH / 2, -H.hd + 0.15, walls)
    for (const sx of [-1, 1]) box(0.3, WH, D2, wallC, sx * (H.hw - 0.15), WH / 2, 0, walls)
    for (const sx of [-1, 1]) box(2.45, WH, 0.3, wallC, sx * 2.95, WH / 2, H.hd - 0.15, walls)
    box(3.5, 0.9, 0.3, wallC, 0, WH - 0.45, H.hd - 0.15, walls)
    // балки
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.46, WH + 0.1, 0.46, beamC, sx * (H.hw - 0.05), WH / 2, sz * (H.hd - 0.05), walls)
    for (const yy of [0.18, WH - 0.1]) {
      box(W2 + 0.2, 0.2, 0.2, beamC, 0, yy, H.hd, walls)
      box(W2 + 0.2, 0.2, 0.2, beamC, 0, yy, -H.hd, walls)
      for (const sx of [-1, 1]) box(0.2, 0.2, D2 + 0.2, beamC, sx * H.hw, yy, 0, walls)
    }
    for (const sx of [-1, 1]) box(0.34, WH, 0.34, beamC, sx * 1.75, WH / 2, H.hd - 0.1, walls)
    // окна на боковых стенах и круглое — сзади
    for (const sx of [-1, 1]) {
      box(0.1, 1.3, 1.5, 0xffffff, sx * (H.hw + 0.02), 1.9, -0.6, walls)
      box(0.12, 1.05, 1.25, 0xffe6a0, sx * (H.hw + 0.03), 1.9, -0.6, walls, { emissive: 0xffd070, ei: 0.8, plain: true })
      box(0.14, 1.05, 0.06, beamC, sx * (H.hw + 0.05), 1.9, -0.6, walls)
      box(0.14, 0.06, 1.25, beamC, sx * (H.hw + 0.05), 1.9, -0.6, walls)
    }
    const rw = mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.12, 20), 0xffe6a0, 0, 2.2, -H.hd + 0.02, walls, { emissive: 0xffd070, ei: 0.8, plain: true })
    rw.rotation.x = Math.PI / 2
    // вывеска над дверью
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.74), new THREE.MeshBasicMaterial({ map: woodSignTexture('ФИЛИН', 560, 124, 92, '#ffe9a8', '#2b2090') }))
    sg.position.set(0, WH - 0.45, H.hd + 0.02)
    walls.add(sg)
    // фонарики у двери
    for (const sx of [-1, 1]) {
      const l = mesh(new THREE.SphereGeometry(0.2, 10, 8), 0xfff0a0, sx * 1.95, 2.45, H.hd + 0.3, walls, { emissive: 0xffe070, ei: 1.3, plain: true })
      l.castShadow = false
    }
    // фронтоны
    const pitch = 0.52
    const half = H.hd + 0.95
    const slopeLen = half / Math.cos(pitch)
    const rise = half * Math.tan(pitch)
    const eaveY = WH + 0.05
    const shingle = [0x2f7fb8, 0x2a6fa6]
    for (const sz of [-1, 1]) {
      for (let r = 0; r < 4; r++) {
        const l = slopeLen / 4
        const s = box(W2 + 1.3, 0.3, l + 0.02, shingle[r % 2], 0, 0, 0, roof)
        s.rotation.x = sz * pitch
        // позиция вдоль ската: от края крыши (низ) к коньку (верх)
        const t0 = (r + 0.5) / 4
        s.position.set(0, eaveY + rise * t0, sz * half * (1 - t0))
      }
    }
    box(W2 + 1.4, 0.26, 0.55, 0x1f5a8a, 0, eaveY + rise + 0.06, 0, roof)
    const tri = new THREE.Shape()
    tri.moveTo(-H.hd, 0)
    tri.lineTo(H.hd, 0)
    tri.lineTo(0, H.hd * Math.tan(pitch))
    tri.closePath()
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }), mat(wallC, { flat: true }))
      m.rotation.y = Math.PI / 2
      m.position.set(sx > 0 ? H.hw - 0.3 : -H.hw, WH, 0)
      m.castShadow = m.receiveShadow = true
      roof.add(m)
    }
    box(0.9, 1.5, 0.9, 0x8d4a32, 2.3, eaveY + 1.9, -1.0, roof)
    box(1.1, 0.2, 1.1, 0x6a3524, 2.3, eaveY + 2.7, -1.0, roof)
    // совиные «ушки» на коньке
    for (const sx of [-1, 1]) {
      const e = mesh(new THREE.ConeGeometry(0.3, 0.8, 4), 0x6b4423, sx * (H.hw + 0.55), eaveY + rise + 0.2, 0, roof)
      e.rotation.z = -sx * 0.1
    }
    fader.add(walls, { kind: 'box', x: H.x, z: H.z, hw: H.hw + 0.1, hd: H.hd + 0.1, bottom: DECK_Y, top: DECK_Y + WH + 0.1 }, 0.14)
    fader.add(roof, { kind: 'box', x: H.x, z: H.z, hw: H.hw + 0.6, hd: H.hd + 0.8, bottom: DECK_Y + WH - 0.3, top: DECK_Y + WH + rise + 1.8 }, 0.1)
    // колизии стен: задняя, боковые, две передние части
    addSolidBox(H.x, H.z - H.hd + 0.15, H.hw, 0.2)
    for (const sx of [-1, 1]) addSolidBox(H.x + sx * (H.hw - 0.15), H.z, 0.2, H.hd)
    for (const sx of [-1, 1]) addSolidBox(H.x + sx * 2.95, H.z + H.hd - 0.15, 1.25, 0.2)

    // ----- интерьер
    const I = interior
    I.position.set(0, DECK_Y, 0)
    // ковёр
    for (const [r, c] of [[2.3, 0xe53935], [1.9, 0xffffff], [1.5, 0xe53935], [1.1, 0xffd84a]] as [number, number][]) {
      mesh(new THREE.CylinderGeometry(r, r, 0.03, 28), c, OWL_SPOT.x, 0.02 + (2.3 - r) * 0.01, OWL_SPOT.z + 2.2, I, { plain: true }).castShadow = false
    }
    // кресло, в котором «сидит» Филин
    const cz = OWL_SPOT.z - 0.15
    box(1.9, 0.55, 1.5, 0x8a2f3c, OWL_SPOT.x, 0.275, cz, I)
    box(1.9, 2.5, 0.35, 0x8a2f3c, OWL_SPOT.x, 1.25, cz - 0.78, I)
    for (const sx of [-1, 1]) box(0.3, 1.0, 1.5, 0x6e2330, OWL_SPOT.x + sx * 1.0, 0.5, cz, I)
    box(1.5, 0.12, 1.2, 0xc4505f, OWL_SPOT.x, 0.6, cz + 0.05, I, { plain: true })
    addSolidBox(OWL_SPOT.x, cz - 0.1, 1.1, 0.95)
    // стол с книгами и лампой
    const dx = 3.0
    const dz = OWL_SPOT.z + 0.6
    box(1.9, 0.12, 1.0, 0x9a6a44, dx, 0.95, dz, I)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.12, 0.95, 0.12, WOOD, dx + sx * 0.8, 0.47, dz + sz * 0.38, I)
    box(0.7, 0.1, 0.5, 0xe53935, dx - 0.4, 1.06, dz, I)
    box(0.6, 0.1, 0.45, 0x1f66e5, dx - 0.4, 1.16, dz, I)
    box(0.5, 0.08, 0.4, 0xffd84a, dx - 0.4, 1.25, dz, I)
    mesh(new THREE.SphereGeometry(0.2, 10, 8), 0xfff0a0, dx + 0.5, 1.35, dz, I, { emissive: 0xffe070, ei: 1.2, plain: true }).castShadow = false
    box(0.1, 0.25, 0.1, 0x2a1a50, dx + 0.5, 1.15, dz, I)
    addSolidBox(dx, dz, 1.05, 0.6)
    // книжный шкаф
    const bx = -H.hw + 0.55
    const bz = H.z - 0.3
    box(0.7, 3.0, 3.4, 0x6b4423, bx, 1.5, bz, I)
    const bc = [0xe53935, 0x1f66e5, 0xffd84a, 0x17b98a, 0xff5fa8, 0x7a52d6, 0xff8a2a]
    for (let r = 0; r < 4; r++) {
      box(0.5, 0.06, 3.2, 0x8a5a2c, bx + 0.12, 0.35 + r * 0.72, bz, I)
      for (let k = 0; k < 11; k++) box(0.34, 0.5 + (k % 3) * 0.06, 0.18, bc[(k + r * 3) % bc.length], bx + 0.2, 0.62 + r * 0.72, bz - 1.5 + k * 0.29, I, { plain: true })
    }
    addSolidBox(bx, bz, 0.4, 1.75)
    // подвесная лампа
    box(0.04, 0.8, 0.04, 0x2a1a50, 0, 3.0, H.z + 0.4, I, { plain: true })
    mesh(new THREE.SphereGeometry(0.3, 12, 10), 0xfff0a0, 0, 2.55, H.z + 0.4, I, { emissive: 0xffe070, ei: 1.4, plain: true }).castShadow = false
    const lg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }))
    lg.scale.setScalar(4)
    lg.position.set(0, 2.55, H.z + 0.4)
    I.add(lg)
  }

  // ---- портал
  const portalGroup = new THREE.Group()
  portalGroup.position.set(PORTAL.x, DECK_Y, PORTAL.z)
  portalGroup.rotation.y = PORTAL.yaw
  group.add(portalGroup)
  const portalUniforms = { t: { value: 0 }, open: { value: 0 } }
  const gems: THREE.Mesh[] = []
  const ringMat = new THREE.MeshLambertMaterial({ color: 0x8a8fb0, emissive: 0x2a3a8a, emissiveIntensity: 0.2 })
  {
    const P = portalGroup
    for (const sx of [-1, 1]) box(1.0, 0.55, 1.1, 0x9aa0c4, sx * 1.75, 0.27, 0, P)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.26, 10, 44), ringMat)
    ring.position.y = 2.25
    ring.castShadow = true
    P.add(ring)
    // руны по кольцу
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      if (a > 1.05 && a < 2.1) continue
      const r = box(0.12, 0.22, 0.08, 0x59e0ff, Math.cos(a) * 1.75, 2.25 + Math.sin(a) * 1.75, 0.24, P, { emissive: 0x59e0ff, ei: 1.1, plain: true })
      r.rotation.z = a
      r.castShadow = false
    }
    // три гнезда для ключей
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i - 1) * 0.42
      const gm = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshLambertMaterial({ color: 0x2a2a44, emissive: 0x000000 }))
      gm.position.set(Math.cos(a) * 1.75, 2.25 + Math.sin(a) * 1.75, 0.3)
      gm.scale.set(1, 1.3, 0.6)
      P.add(gm)
      gems.push(gm)
    }
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.55, 48),
      new THREE.ShaderMaterial({
        uniforms: portalUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `varying vec2 vUv; uniform float t; uniform float open;
          void main(){
            vec2 p = vUv - 0.5; float r = length(p)*2.0; float a = atan(p.y, p.x);
            float s = sin(a*4.0 + r*9.0 - t*3.2)*0.5 + 0.5;
            float s2 = sin(a*2.0 - r*6.0 + t*2.1)*0.5 + 0.5;
            vec3 dark = vec3(0.04,0.05,0.16);
            vec3 c = mix(vec3(0.15,0.35,1.0), vec3(0.35,1.0,0.9), s);
            c = mix(c, vec3(0.8,0.5,1.0), s2*0.35);
            c += vec3(1.0)*smoothstep(0.55,0.0,r)*0.6;
            vec3 col = mix(dark, c, open);
            float alpha = mix(0.45, 0.92, open) * (1.0 - smoothstep(0.88, 1.0, r));
            gl_FragColor = vec4(col, alpha);
            #include <colorspace_fragment>
          }`,
      }),
    )
    disc.position.y = 2.25
    P.add(disc)
    addSolidCyl(PORTAL.x + Math.cos(PORTAL.yaw) * 1.75, PORTAL.z - Math.sin(PORTAL.yaw) * 1.75, 0.55)
    addSolidCyl(PORTAL.x - Math.cos(PORTAL.yaw) * 1.75, PORTAL.z + Math.sin(PORTAL.yaw) * 1.75, 0.55)
  }

  // ---- маяк над домиком
  const beacon = makeBeam(0x8ff0ff, 0.7, 46, 0.5)
  beacon.position.set(OWL_HOUSE.x, DECK_Y + 6.2 + 23, OWL_HOUSE.z)
  group.add(beacon)

  // ------------------------------------------------------------ состояние
  let stage = 0
  let mask = 0
  let crateOpened = false
  let portalOpen = false
  const refreshKeys = () => {
    keys.forEach((k, idx) => {
      const i = idx
      const should = stage >= 1 && !(mask & (1 << i)) && (i !== 2 || crateOpened)
      k.vis = should
      if (k.pop < 0) k.group.visible = should
    })
  }
  // ключи в массиве: 0 — башня, 1 — крыша, 2 — ящик

  updaters.push((t, dt) => {
    portalUniforms.t.value = t
    portalUniforms.open.value += ((portalOpen ? 1 : 0) - portalUniforms.open.value) * (1 - Math.exp(-3 * dt))
    ringMat.emissiveIntensity = 0.2 + portalUniforms.open.value * (0.5 + Math.sin(t * 3) * 0.15)
    ;(beacon.material as THREE.MeshBasicMaterial).opacity = (0.42 + Math.sin(t * 2.2) * 0.1) * (beacon.visible ? 1 : 0)
    keys.forEach((k, i) => {
      if (k.pop >= 0) {
        k.pop += dt
        const u = k.pop / 0.55
        const s = 1 + u * 1.6
        k.key.scale.setScalar(1.25 * s)
        k.key.position.y = k.base.y + u * 2.2
        k.key.rotation.y += dt * 14
        ;(k.glow.material as THREE.SpriteMaterial).opacity = Math.max(0, 0.9 * (1 - u))
        k.glow.scale.setScalar(3.2 + u * 4)
        k.beam.visible = false
        if (u >= 1) {
          k.pop = -1
          k.group.visible = false
          k.key.scale.setScalar(1.25)
          k.key.position.y = k.base.y
        }
        return
      }
      if (!k.group.visible) return
      const spawnU = Math.min(1, (t - k.born) / 0.7)
      const hop = i === 2 ? Math.sin(spawnU * Math.PI) * 1.2 * (1 - spawnU) + (1 - spawnU) * 0.0 : 0
      k.key.rotation.y = t * 2.2 + i
      k.key.position.y = k.base.y + Math.sin(t * 2.6 + i * 2) * 0.18 + hop
      k.glow.position.y = k.key.position.y
      ;(k.glow.material as THREE.SpriteMaterial).opacity = 0.65 + Math.sin(t * 3 + i) * 0.25
      k.glow.scale.setScalar(3.2)
      k.beam.visible = true
      ;(k.beam.material as THREE.MeshBasicMaterial).opacity = 0.4 + Math.sin(t * 2 + i) * 0.1
    })
  })

  const api: QuestApi = {
    portalPos: new THREE.Vector3(PORTAL.x + Math.sin(PORTAL.yaw) * 0.0, DECK_Y, PORTAL.z),
    keyPos: (i) => keys[i].base,
    sync(st, m) {
      stage = st
      mask = m
      portalOpen = st >= 2
      beacon.visible = st === 0 || (st === 1 && m === 7)
      crateOpened = crateOpened || (m & 4) !== 0
      gems.forEach((g, i) => {
        const on = (m & (1 << i)) !== 0
        const mt = g.material as THREE.MeshLambertMaterial
        mt.color.setHex(on ? GOLD : 0x2a2a44)
        mt.emissive.setHex(on ? 0xffb800 : 0x000000)
        mt.emissiveIntensity = on ? 0.9 : 0
      })
      refreshKeys()
    },
    collect(p) {
      const got: number[] = []
      keys.forEach((k, i) => {
        if (!k.vis || k.pop >= 0 || !k.group.visible) return
        const ky = k.base.y
        const dx = p.x - k.base.x
        const dz = p.z - k.base.z
        const dy = ky - p.y
        if (Math.hypot(dx, dz) < 1.45 && dy > -0.6 && dy < 2.6) {
          got.push(i)
          mask |= 1 << i
          k.pop = 0.0001
          k.vis = false
        }
      })
      return got
    },
    reset() {
      crateOpened = false
      refreshKeys()
    },
    crateBroken(x, topY, z) {
      crateOpened = true
      const k = crateKey
      k.base.set(x, topY + 0.1 + 0.55, z)
      k.group.position.set(x, 0, z)
      k.beam.position.y = k.base.y + 17 - 0.5
      k.born = -99 // время появления проставит первый кадр обновления
      refreshKeys()
      k.key.position.y = k.base.y
      k.glow.position.y = k.base.y
    },
  }
  // ящик с ключом: после появления ключ подскакивает — отметим время при первом кадре
  const crateKeyUpd: Upd = (t) => {
    if (crateKey.group.visible && crateKey.born === -99) crateKey.born = t
  }
  updaters.unshift(crateKeyUpd)
  return api
}
