import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp, lerp, lerpAngle } from './materials'
import type { Collider } from './level'
import { PixelFx, virusCloud } from './pixelFx'

// =====================================================================
//  Вирусы: модель, мини-моб (ползёт → краснеет → бьёт током → отдыхает)
//  и огромный вирус в небе.
// =====================================================================

export const VIRUS = {
  /** радиус разряда вокруг вируса */
  R: 2.7,
  HP: 3,
  /** высота «макушки» — на вирусе можно стоять */
  TOP: 1.3,
  SIGHT: 15,
  SPEED: 2.9,
  WINDUP: 0.9,
  ZAP: 0.42,
  RECOVER: 1.25,
}

const PURPLE = new THREE.Color(0x8d3be0)
const PURPLE_E = new THREE.Color(0x250046)
const RED = new THREE.Color(0xff2a2a)
const RED_E = new THREE.Color(0xa00000)
const WHITE = new THREE.Color(0xffffff)

export interface VirusModel {
  root: THREE.Group
  /** всё тело — сжимается / раздувается */
  body: THREE.Group
  /** шипы вращаются отдельно от лица */
  spikes: THREE.Group
  legs: THREE.Mesh[]
  skin: THREE.MeshLambertMaterial
  brows: THREE.Mesh[]
  pupils: THREE.Mesh[]
}

/** Модель вируса: фиолетовый шар с шипами и злым лицом. Лицо смотрит в +z */
export function buildVirusModel(opts: { fog?: boolean; glow?: number } = {}): VirusModel {
  const fog = opts.fog ?? true
  const glow = opts.glow ?? 0
  const lam = (color: number, emissive = 0x000000, ei = 1) => new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: ei, flatShading: true, fog })
  const root = new THREE.Group()
  const body = new THREE.Group()
  body.position.y = 0.75
  root.add(body)

  const skin = lam(0x8d3be0, 0x250046, 1 + glow)
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), skin)
  core.castShadow = true
  body.add(core)

  // шипы по сфере (спираль Фибоначчи), на каждом — розовая бусинка
  const spikes = new THREE.Group()
  body.add(spikes)
  const coneGeos: THREE.BufferGeometry[] = []
  const tipGeos: THREE.BufferGeometry[] = []
  const N = 16
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2
    const rr = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    const d = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr)
    // шипы не должны торчать из лица (лицо на +z)
    if (d.z > 0.62 && Math.abs(d.x) < 0.7 && d.y > -0.35 && d.y < 0.75) continue
    const q = new THREE.Quaternion().setFromUnitVectors(up, d)
    const cone = new THREE.ConeGeometry(0.13, 0.42, 6)
    cone.translate(0, 0.21, 0)
    cone.applyQuaternion(q)
    cone.translate(d.x * 0.56, d.y * 0.56, d.z * 0.56)
    coneGeos.push(cone)
    const tip = new THREE.SphereGeometry(0.1, 6, 4)
    tip.translate(d.x * 1.02, d.y * 1.02, d.z * 1.02)
    tipGeos.push(tip)
  }
  const spikeMesh = new THREE.Mesh(mergeGeometries(coneGeos)!, lam(0x6a24b8, 0x1a0033))
  spikeMesh.castShadow = true
  spikes.add(spikeMesh)
  spikes.add(new THREE.Mesh(mergeGeometries(tipGeos)!, new THREE.MeshBasicMaterial({ color: 0xff7ad9, fog })))

  // лицо
  const dark = new THREE.MeshBasicMaterial({ color: 0x160a26, fog })
  const pupils: THREE.Mesh[] = []
  const brows: THREE.Mesh[] = []
  const faceGeos: THREE.BufferGeometry[] = []
  const faceAdd = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number) => {
    g.scale(sx, sy, sz)
    g.translate(x, y, z)
    const ng = g.toNonIndexed()
    const n = ng.getAttribute('position').count
    const c = new THREE.Color(hex)
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r
      arr[i * 3 + 1] = c.g
      arr[i * 3 + 2] = c.b
    }
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3))
    faceGeos.push(ng)
  }
  for (const sx of [-1, 1]) {
    faceAdd(new THREE.SphereGeometry(0.17, 10, 8), sx * 0.24, 0.14, 0.5, 1, 1.15, 0.6, 0xffffff)
    const pu = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), dark)
    pu.position.set(sx * 0.24, 0.12, 0.58)
    pu.scale.z = 0.5
    body.add(pu)
    pupils.push(pu)
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.075, 0.08), dark)
    brow.position.set(sx * 0.25, 0.37, 0.52)
    brow.rotation.z = sx * 0.55
    body.add(brow)
    brows.push(brow)
  }
  // зубастый рот
  faceAdd(new THREE.BoxGeometry(0.42, 0.14, 0.06), 0, -0.2, 0.56, 1, 1, 1, 0x160a26)
  for (let i = 0; i < 4; i++) faceAdd(new THREE.BoxGeometry(0.07, 0.07, 0.05), -0.15 + i * 0.1, i % 2 ? -0.16 : -0.24, 0.6, 1, 1, 1, 0xffffff)
  // неподвижные части лица — одним мешем (меньше draw call'ов: на карте Зелёной сети вирусов много)
  const faceMesh = new THREE.Mesh(mergeGeometries(faceGeos)!, new THREE.MeshBasicMaterial({ vertexColors: true, fog }))
  body.add(faceMesh)

  // короткие лапки — «ползёт»
  const legs: THREE.Mesh[] = []
  const legMat = lam(0x4a1c86)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.16), legMat)
    leg.geometry.translate(0, -0.17, 0)
    leg.position.set(Math.cos(a) * 0.38, -0.5, Math.sin(a) * 0.38)
    body.add(leg)
    legs.push(leg)
  }
  return { root, body, spikes, legs, skin, brows, pupils }
}

// ---------------------------------------------------------------- мини-моб
export type VirusState = 'hidden' | 'spawn' | 'idle' | 'chase' | 'windup' | 'zap' | 'recover' | 'stagger' | 'dying' | 'dead'

export interface VirusHooks {
  ground: (x: number, z: number, y: number) => number
  /** разряд: нанести урон герою, если он в зоне */
  zap: (v: VirusMob) => void
  died: (v: VirusMob) => void
  sfx: { charge: () => void; zap: () => void; pop: () => void; hit: () => void; pixels: (up: boolean) => void }
}

export interface ArenaBounds {
  l0: number
  l1: number
  /** s = -z */
  s0: number
  s1: number
  /** прямоугольник, куда заходить нельзя (домик) */
  avoid?: { x: number; z: number; hw: number; hd: number }
}

export class VirusMob {
  readonly root: THREE.Group
  readonly fx: PixelFx
  readonly collider: Collider
  state: VirusState = 'hidden'
  hp = VIRUS.HP
  x: number
  y: number
  z: number
  yaw = 0
  private m: VirusModel
  private home: THREE.Vector3
  private t = 0
  private kx = 0
  private kz = 0
  private phase = Math.random() * 6
  private flash = 0
  private pop = 0
  private cd = 0
  private spin = 0
  private seen = false
  private ring: THREE.Mesh
  private ringMat: THREE.MeshBasicMaterial
  private bolts: THREE.InstancedMesh
  private boltO = new THREE.Object3D()
  private boltT = 0

  constructor(home: THREE.Vector3, private hooks: VirusHooks) {
    this.home = home.clone()
    this.x = home.x
    this.y = home.y
    this.z = home.z
    this.m = buildVirusModel()
    this.root = this.m.root
    this.root.visible = false
    this.fx = new PixelFx(virusCloud())

    // красная зона удара на земле
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    this.ring = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), this.ringMat)
    this.ring.visible = false
    this.ring.userData.noMerge = true

    // молнии
    this.bolts = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xfff6a0, toneMapped: false }), 60)
    this.bolts.frustumCulled = false
    this.bolts.visible = false

    this.collider = { type: 'cyl', x: this.x, z: this.z, r: 0.78, top: -1000, solid: false, mob: this }
  }

  addTo(parent: THREE.Object3D) {
    parent.add(this.root, this.ring, this.bolts, this.fx.mesh)
  }

  get alive() {
    return this.state !== 'dead' && this.state !== 'dying' && this.state !== 'hidden'
  }
  /** идёт разряд или зарядка — рядом опасно */
  get attacking() {
    return this.state === 'windup' || this.state === 'zap'
  }

  private setSolid(on: boolean) {
    this.collider.solid = on
    this.collider.top = on ? this.y + VIRUS.TOP : -1000
    this.collider.x = this.x
    this.collider.z = this.z
  }

  /** телепортироваться на опушку: пиксели стягиваются в вирус */
  spawnIn() {
    this.hp = VIRUS.HP
    this.x = this.home.x
    this.z = this.home.z
    this.y = this.hooks.ground(this.x, this.z, this.home.y + 1)
    this.state = 'spawn'
    this.t = 0
    this.root.visible = false
    this.root.position.set(this.x, this.y, this.z)
    this.fx.gather(new THREE.Vector3(this.x, this.y, this.z), 0, 1.15, { around: true, radius: 5, scale: 1 })
    this.hooks.sfx.pixels(true)
    this.setSolid(false)
  }

  /** сразу на месте (пропуск катсцены) */
  appearNow() {
    this.fx.cancel()
    this.hp = VIRUS.HP
    this.x = this.home.x
    this.z = this.home.z
    this.y = this.hooks.ground(this.x, this.z, this.home.y + 1)
    this.state = 'idle'
    this.t = 0
    this.root.visible = true
    this.setSolid(true)
  }

  /** после гибели героя: вернуться на своё место, отдохнуть */
  reset() {
    if (this.state === 'dead' || this.state === 'hidden' || this.state === 'dying') return
    this.hp = VIRUS.HP
    this.x = this.home.x
    this.z = this.home.z
    this.y = this.hooks.ground(this.x, this.z, this.home.y + 1)
    this.state = 'idle'
    this.seen = false
    this.kx = this.kz = 0
    this.ring.visible = false
    this.bolts.visible = false
    this.setSolid(true)
  }

  hide() {
    this.fx.cancel()
    this.state = 'hidden'
    this.root.visible = false
    this.ring.visible = false
    this.bolts.visible = false
    this.setSolid(false)
  }

  /** удар по вирусу. Возвращает true, если он погиб */
  hurt(dmg: number, fromX: number, fromZ: number, push = 6): boolean {
    if (!this.alive || this.state === 'spawn') return false
    this.hp -= dmg
    this.flash = 1
    this.hooks.sfx.hit()
    const dx = this.x - fromX
    const dz = this.z - fromZ
    const d = Math.hypot(dx, dz) || 1
    this.kx = (dx / d) * push
    this.kz = (dz / d) * push
    if (this.hp <= 0) {
      this.die()
      return true
    }
    // удар сбивает зарядку
    this.ring.visible = false
    this.bolts.visible = false
    this.state = 'stagger'
    this.t = 0
    return false
  }

  private die() {
    this.state = 'dying'
    this.t = 0
    this.root.visible = false
    this.ring.visible = false
    this.bolts.visible = false
    this.setSolid(false)
    this.fx.scatter(new THREE.Vector3(this.x, this.y, this.z), 0, { floorY: this.y, power: 6, up: 6, life: 1.3 })
    this.hooks.sfx.pop()
    this.hooks.died(this)
  }

  /** P — позиция героя; ok — герой жив и управляем */
  update(dt: number, time: number, P: THREE.Vector3, ok: boolean, B: ArenaBounds) {
    this.fx.update(dt)
    if (this.state === 'hidden' || this.state === 'dead') return
    if (this.state === 'dying') {
      this.t += dt
      if (!this.fx.active) this.state = 'dead'
      return
    }
    this.t += dt
    this.phase += dt
    this.cd = Math.max(0, this.cd - dt)
    this.flash = Math.max(0, this.flash - dt * 4.5)
    this.pop = Math.max(0, this.pop - dt * 3)

    if (this.state === 'spawn') {
      if (!this.fx.assembling || this.fx.progress > 0.86) {
        // кубики почти собрались — вирус «выскакивает» на их место
        if (!this.root.visible) {
          this.root.visible = true
          this.pop = 1
        }
      }
      if (!this.fx.active && this.t > 0.4) {
        this.state = 'idle'
        this.t = 0
        this.setSolid(true)
      }
    }

    const dx = P.x - this.x
    const dz = P.z - this.z
    const dist = Math.hypot(dx, dz)
    const want = Math.atan2(dx, dz)
    let move = 0
    const skin = this.m.skin

    switch (this.state) {
      case 'idle': {
        this.yaw = lerpAngle(this.yaw, this.seen ? want : Math.sin(this.phase * 0.5) * 0.8, 1 - Math.exp(-3 * dt))
        if (ok && dist < VIRUS.SIGHT && Math.abs(P.y - this.y) < 9) {
          this.state = 'chase'
          this.seen = true
          this.t = 0
        }
        break
      }
      case 'chase': {
        if (!ok || dist > VIRUS.SIGHT * 1.7) {
          this.state = 'idle'
          this.seen = false
          break
        }
        this.yaw = lerpAngle(this.yaw, want, 1 - Math.exp(-7 * dt))
        // ползёт к герою; вплотную не лезет
        if (dist > 1.75) {
          move = VIRUS.SPEED
          this.x += (dx / dist) * move * dt
          this.z += (dz / dist) * move * dt
        }
        if (dist < 2.35 && this.cd <= 0 && Math.abs(P.y - this.y) < 2.6) {
          this.state = 'windup'
          this.t = 0
          this.hooks.sfx.charge()
        }
        break
      }
      case 'windup': {
        this.yaw = lerpAngle(this.yaw, want, 1 - Math.exp(-4 * dt))
        if (this.t >= VIRUS.WINDUP) {
          this.state = 'zap'
          this.t = 0
          this.boltT = 0
          this.hooks.sfx.zap()
          this.hooks.zap(this)
        }
        break
      }
      case 'zap': {
        if (this.t >= VIRUS.ZAP) {
          this.state = 'recover'
          this.t = 0
          this.cd = 0.2
        }
        break
      }
      case 'recover': {
        if (this.t >= VIRUS.RECOVER) {
          this.state = ok ? 'chase' : 'idle'
          this.t = 0
        }
        break
      }
      case 'stagger': {
        if (this.t >= 0.5) {
          this.state = 'chase'
          this.t = 0
          this.cd = 0.5
        }
        break
      }
    }

    // отброс от удара
    if (Math.abs(this.kx) + Math.abs(this.kz) > 0.05) {
      this.x += this.kx * dt
      this.z += this.kz * dt
      const k = Math.exp(-7 * dt)
      this.kx *= k
      this.kz *= k
    }

    // границы опушки и домик
    this.x = clamp(this.x, B.l0, B.l1)
    this.z = clamp(this.z, -B.s1, -B.s0)
    const av = B.avoid
    if (av) {
      const ox = this.x - av.x
      const oz = this.z - av.z
      const px = av.hw + 0.9
      const pz = av.hd + 0.9
      if (Math.abs(ox) < px && Math.abs(oz) < pz) {
        if (px - Math.abs(ox) < pz - Math.abs(oz)) this.x = av.x + Math.sign(ox || 1) * px
        else this.z = av.z + Math.sign(oz || 1) * pz
      }
    }
    this.y = this.hooks.ground(this.x, this.z, this.y + 0.4)
    if (this.state !== 'spawn') this.setSolid(true)
    else {
      this.collider.x = this.x
      this.collider.z = this.z
    }

    // ---------------- внешний вид ----------------
    const m = this.m
    const ws = this.state === 'windup' ? clamp(this.t / VIRUS.WINDUP, 0, 1) : 0
    const zapK = this.state === 'zap' ? 1 - this.t / VIRUS.ZAP : 0
    const rec = this.state === 'recover' ? Math.min(1, this.t / 0.5) * (1 - clamp((this.t - 0.6) / (VIRUS.RECOVER - 0.6), 0, 1)) : 0
    // цвет: фиолетовый → красный при зарядке, белая вспышка при ударе
    const red = this.state === 'zap' ? 1 : ws * ws
    skin.color.copy(PURPLE).lerp(RED, red).lerp(WHITE, this.flash * 0.7)
    skin.emissive.copy(PURPLE_E).lerp(RED_E, red).lerp(WHITE, this.flash * 0.6)
    skin.emissiveIntensity = 1 + (red > 0 ? Math.sin(time * 30) * 0.25 * ws : 0)

    const crawl = move > 0 ? Math.sin(this.phase * 9) : Math.sin(this.phase * 2.2) * 0.3
    let sy = 1 + crawl * (move > 0 ? 0.1 : 0.04)
    let sxz = 1 / Math.sqrt(sy)
    if (this.state === 'windup') {
      const inflate = 1 + ws * 0.32
      sy = inflate * (1 + Math.sin(time * 38) * 0.04 * ws)
      sxz = inflate * (1 + Math.sin(time * 41) * 0.05 * ws)
    } else if (this.state === 'zap') {
      sy = 1.32 - 0.3 * (1 - zapK)
      sxz = sy
    } else if (this.state === 'recover') {
      sy = 1 - 0.2 * rec
      sxz = 1 + 0.16 * rec
    } else if (this.state === 'stagger') {
      sy = 0.75 + 0.25 * Math.min(1, this.t / 0.4)
      sxz = 1.14 - 0.14 * Math.min(1, this.t / 0.4)
    }
    const pop = this.pop > 0 ? 1 + Math.sin((1 - this.pop) * Math.PI) * 0.3 - (this.pop > 0.9 ? 0.6 : 0) : 1
    const appear = this.state === 'spawn' ? clamp(1 - this.pop * 0.0, 0.01, 1) : 1
    m.body.scale.set(sxz * pop * appear, sy * pop * appear, sxz * pop * appear)
    m.body.position.y = 0.75 * sy * 0.98 + (move > 0 ? Math.abs(crawl) * 0.08 : 0)
    m.body.rotation.z = this.state === 'windup' ? Math.sin(time * 45) * 0.06 * ws : this.state === 'stagger' ? Math.sin(this.t * 30) * 0.2 * (1 - this.t * 2) : 0
    this.spin += dt * (0.6 + ws * 9 + (this.state === 'zap' ? 6 : 0) + (move > 0 ? 1.2 : 0))
    m.spikes.rotation.y = this.spin
    m.spikes.rotation.z = Math.sin(this.phase * 1.3) * 0.08
    m.legs.forEach((l, i) => {
      const w = move > 0 ? Math.sin(this.phase * 9 + (i % 2) * Math.PI) * 0.7 : 0
      l.rotation.x = w * (i < 2 ? 1 : -1)
      l.rotation.z = Math.cos(i * 1.6) * 0.15
    })
    // злые брови: при зарядке сдвигаются ещё ниже; зрачки смотрят на героя
    m.brows.forEach((b, i) => {
      b.rotation.z = (i === 0 ? -1 : 1) * (0.55 + ws * 0.35 - rec * 0.5)
    })
    m.pupils.forEach((p, i) => {
      const lk = clamp(dx * 0.02, -0.04, 0.04)
      p.position.x = (i === 0 ? -0.24 : 0.24) + lk
    })
    this.root.position.set(this.x, this.y, this.z)
    this.root.rotation.y = this.yaw

    // красная зона на земле
    const ringOn = this.state === 'windup' || this.state === 'zap'
    this.ring.visible = ringOn
    if (ringOn) {
      this.ring.position.set(this.x, this.y + 0.06, this.z)
      const k = this.state === 'windup' ? ws : 1
      this.ring.scale.setScalar(VIRUS.R * (0.35 + 0.65 * k))
      this.ringMat.opacity = this.state === 'windup' ? 0.08 + 0.34 * ws : 0.55 * zapK
    }
    // молнии
    this.bolts.visible = this.state === 'zap'
    if (this.state === 'zap') this.drawBolts(dt)
  }

  private drawBolts(dt: number) {
    this.boltT -= dt
    if (this.boltT > 0) return
    this.boltT = 0.05
    const o = this.boltO
    let n = 0
    const BOLTS = 8
    const SEG = 6
    for (let b = 0; b < BOLTS; b++) {
      const a0 = (b / BOLTS) * Math.PI * 2 + Math.random() * 0.5
      let px = this.x
      let py = this.y + 0.9
      let pz = this.z
      for (let k = 0; k < SEG; k++) {
        const a = a0 + (Math.random() - 0.5) * 0.7
        const step = (VIRUS.R / SEG) * (0.9 + Math.random() * 0.3)
        const nx = px + Math.cos(a) * step
        const nz = pz + Math.sin(a) * step
        const ny = Math.max(this.y + 0.1, py + (Math.random() - 0.6) * 0.5 - 0.1)
        const dx = nx - px
        const dy = ny - py
        const dz = nz - pz
        const len = Math.hypot(dx, dy, dz)
        o.position.set((px + nx) / 2, (py + ny) / 2, (pz + nz) / 2)
        o.lookAt(nx, ny, nz)
        o.scale.set(0.11, 0.11, len * 1.08)
        o.updateMatrix()
        if (n < 60) this.bolts.setMatrixAt(n++, o.matrix)
        px = nx
        py = ny
        pz = nz
      }
    }
    o.scale.setScalar(0)
    o.updateMatrix()
    for (; n < 60; n++) this.bolts.setMatrixAt(n, o.matrix)
    this.bolts.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.root.removeFromParent()
    this.ring.removeFromParent()
    this.bolts.removeFromParent()
    this.fx.mesh.removeFromParent()
  }
}

/** Огромный вирус в небе: злое лицо, медленно вращается и плывёт */
export function buildGiantVirus() {
  const group = new THREE.Group()
  const m = buildVirusModel({ fog: false, glow: 0.7 })
  m.skin.emissive.setHex(0x4a0f8a)
  m.root.scale.setScalar(66)
  group.add(m.root)
  // зловещее свечение
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: haloTex(), color: 0xb04aff, transparent: true, opacity: 0.55, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  )
  glow.scale.set(240, 240, 1)
  glow.position.y = 50
  group.add(glow)
  group.visible = false
  group.userData.noMerge = true
  const update = (t: number) => {
    m.spikes.rotation.y = t * 0.25
    m.body.position.y = 0.75 + Math.sin(t * 0.7) * 0.05
    m.body.scale.setScalar(1 + Math.sin(t * 1.6) * 0.015)
    m.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 1.5 + i) * 0.4))
    m.pupils.forEach((p) => (p.position.y = 0.12 + Math.sin(t * 0.9) * 0.01))
    glow.material.opacity = 0.42 + Math.sin(t * 1.3) * 0.12
  }
  void lerp
  return { group, update, model: m }
}

let _halo: THREE.CanvasTexture | null = null
function haloTex() {
  if (_halo) return _halo
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,0.9)')
  grd.addColorStop(0.4, 'rgba(255,255,255,0.3)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  _halo = new THREE.CanvasTexture(c)
  return _halo
}
