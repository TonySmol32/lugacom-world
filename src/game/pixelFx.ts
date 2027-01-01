import * as THREE from 'three'
import { rng } from './materials'

// =====================================================================
//  «Пиксели»: персонаж (или вирус) рассыпается на кубики, а потом собирается обратно.
//  Каждый кубик помнит свою точку и цвет в «облаке» — силуэте героя.
// =====================================================================

export interface CloudPt {
  x: number
  y: number
  z: number
  c: number
  s: number
}

/** Силуэт Лугакома из ~200 цветных кубиков (в координатах героя, ноги на y = 0) */
export function raccoonCloud(): CloudPt[] {
  const r = rng(31)
  const pts: CloudPt[] = []
  const add = (n: number, gen: () => [number, number, number], cols: number[], s0: number, s1: number) => {
    for (let i = 0; i < n; i++) {
      const [x, y, z] = gen()
      pts.push({ x, y, z, c: cols[Math.floor(r() * cols.length)], s: s0 + r() * (s1 - s0) })
    }
  }
  const u = (a: number, b: number) => a + (b - a) * r()
  // ботинки и ноги
  for (const sx of [-1, 1]) add(11, () => [sx * 0.2 + u(-0.12, 0.12), u(0, 0.32), u(-0.08, 0.26)], [0x1d48e0, 0x2d55ee, 0x1a3fd6], 0.12, 0.18)
  // комбинезон и футболка
  add(62, () => [u(-0.34, 0.34), u(0.32, 0.88), u(-0.24, 0.24)], [0x1a3fd6, 0x1a3fd6, 0x2d55ee, 0xe9e9ea, 0x5f8c2e], 0.13, 0.2)
  // руки
  for (const sx of [-1, 1]) add(9, () => [sx * 0.46 + u(-0.08, 0.08), u(0.5, 0.88), u(-0.08, 0.1)], [0x6b4328, 0x7d5030, 0x5a3519], 0.11, 0.16)
  // голова: мех, светлая мордочка, тёмная маска
  for (let i = 0; i < 82; i++) {
    const a = r() * Math.PI * 2
    const b = Math.acos(2 * r() - 1)
    const x = Math.sin(b) * Math.cos(a) * 0.5
    const y = 1.3 + Math.cos(b) * 0.42
    const z = 0.04 + Math.sin(b) * Math.sin(a) * 0.42
    let c = r() < 0.5 ? 0x6b4328 : 0x7d5030
    if (z > 0.24) {
      if (y < 1.27) c = r() < 0.75 ? 0xf2e0b4 : 0xf4a3a6
      else if (y < 1.5 && Math.abs(x) > 0.08 && Math.abs(x) < 0.4) c = r() < 0.6 ? 0x45281a : 0xffffff
      else if (y >= 1.5) c = r() < 0.5 ? 0xf2e0b4 : 0x6b4328
    }
    pts.push({ x, y, z, c, s: 0.1 + r() * 0.07 })
  }
  // ушки
  for (const sx of [-1, 1]) add(4, () => [sx * 0.38 + u(-0.05, 0.05), u(1.62, 1.78), u(-0.06, 0.04)], [0x6b4328, 0xe9b0a0], 0.1, 0.14)
  // полосатый хвост
  for (let i = 0; i < 22; i++) {
    const k = i / 21
    pts.push({
      x: u(-0.14, 0.14),
      y: 0.5 + k * 0.62 + u(-0.08, 0.08),
      z: -0.3 - k * 0.58 + u(-0.06, 0.06),
      c: i % 4 < 2 ? 0xf2e0b4 : 0x3a2314,
      s: 0.13 + r() * 0.05,
    })
  }
  return pts
}

/** Силуэт мини-вируса */
export function virusCloud(): CloudPt[] {
  const r = rng(77)
  const pts: CloudPt[] = []
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2
    const b = Math.acos(2 * r() - 1)
    const rad = r() < 0.7 ? 0.62 : 0.9 + r() * 0.2
    const spike = rad > 0.8
    pts.push({
      x: Math.sin(b) * Math.cos(a) * rad,
      y: 0.75 + Math.cos(b) * rad,
      z: Math.sin(b) * Math.sin(a) * rad,
      c: spike ? (r() < 0.6 ? 0xff7ad9 : 0xc97aff) : r() < 0.15 ? 0xffffff : r() < 0.5 ? 0x8d3be0 : 0x6a24b8,
      s: spike ? 0.12 : 0.15 + r() * 0.06,
    })
  }
  return pts
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)

type Mode = 0 | 1 | 2 | 3

export interface ScatterOpts {
  /** высота воды: кубики плавают на поверхности */
  water?: number | null
  /** высота пола (если воды нет) */
  floorY?: number
  power?: number
  up?: number
  /** через сколько секунд кубики тают (по умолчанию не тают) */
  life?: number
  scale?: number
}

export class PixelFx {
  readonly mesh: THREE.InstancedMesh
  private n: number
  private cloud: CloudPt[]
  private px: Float32Array
  private py: Float32Array
  private pz: Float32Array
  private vx: Float32Array
  private vy: Float32Array
  private vz: Float32Array
  private sx: Float32Array
  private sy: Float32Array
  private sz: Float32Array
  private tx: Float32Array
  private ty: Float32Array
  private tz: Float32Array
  private delay: Float32Array
  private lift: Float32Array
  private ph: Float32Array
  private mode: Mode = 0
  private t = 0
  private dur = 1
  private maxDelay = 0.3
  private water: number | null = null
  private floorY = 0
  private life = Infinity
  private scale = 1
  private o = new THREE.Object3D()
  /** вызывается, когда сборка закончилась */
  onDone: (() => void) | null = null

  constructor(cloud: CloudPt[]) {
    this.cloud = cloud
    const n = (this.n = cloud.length)
    const f = () => new Float32Array(n)
    this.px = f(); this.py = f(); this.pz = f()
    this.vx = f(); this.vy = f(); this.vz = f()
    this.sx = f(); this.sy = f(); this.sz = f()
    this.tx = f(); this.ty = f(); this.tz = f()
    this.delay = f(); this.lift = f(); this.ph = f()
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), n)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const col = new THREE.Color()
    cloud.forEach((p, i) => this.mesh.setColorAt(i, col.setHex(p.c)))
    this.mesh.visible = false
    for (let i = 0; i < n; i++) this.ph[i] = Math.random() * 6.28
  }

  get active() {
    return this.mode !== 0
  }
  get assembling() {
    return this.mode === 2
  }
  /** 0..1 — как далеко зашла сборка */
  get progress() {
    return this.mode === 2 ? Math.min(1, this.t / this.dur) : this.mode === 3 ? 1 : 0
  }

  cancel() {
    this.mode = 0
    this.mesh.visible = false
  }

  private local(i: number, yaw: number, scale: number, out: THREE.Vector3) {
    const p = this.cloud[i]
    const cs = Math.cos(yaw)
    const sn = Math.sin(yaw)
    out.set((p.x * cs + p.z * sn) * scale, p.y * scale, (-p.x * sn + p.z * cs) * scale)
  }

  /** рассыпаться из точки (ноги героя) */
  scatter(origin: THREE.Vector3, yaw: number, o: ScatterOpts = {}) {
    const scale = (this.scale = o.scale ?? 1)
    this.water = o.water ?? null
    this.floorY = o.floorY ?? origin.y
    this.life = o.life ?? Infinity
    const power = o.power ?? 4.5
    const up = o.up ?? 4
    const v = new THREE.Vector3()
    for (let i = 0; i < this.n; i++) {
      this.local(i, yaw, scale, v)
      this.px[i] = origin.x + v.x
      this.py[i] = origin.y + v.y
      this.pz[i] = origin.z + v.z
      const dx = v.x
      const dz = v.z
      const dl = Math.hypot(dx, dz) || 1
      const sp = power * (0.35 + Math.random() * 0.9)
      const wet = this.water !== null
      this.vx[i] = (dx / dl) * sp * (wet ? 0.7 : 1) + (Math.random() - 0.5) * 1.5
      this.vz[i] = (dz / dl) * sp * (wet ? 0.7 : 1) + (Math.random() - 0.5) * 1.5
      this.vy[i] = up * (0.3 + Math.random() * 1.1) + (v.y / scale) * 1.2
    }
    this.mode = 1
    this.t = 0
    this.mesh.visible = true
  }

  /** собраться в силуэт у точки target (ноги героя). Если before — кубики стартуют там, где лежат сейчас */
  gather(target: THREE.Vector3, yaw: number, dur = 1.1, o: { around?: boolean; radius?: number; scale?: number } = {}) {
    const scale = o.scale ?? this.scale
    this.scale = scale
    const v = new THREE.Vector3()
    for (let i = 0; i < this.n; i++) {
      if (o.around || this.mode === 0) {
        const a = Math.random() * Math.PI * 2
        const rad = (o.radius ?? 4) * (0.5 + Math.random() * 0.7)
        this.px[i] = target.x + Math.cos(a) * rad
        this.py[i] = target.y + 0.3 + Math.random() * 3.2
        this.pz[i] = target.z + Math.sin(a) * rad
      }
      this.sx[i] = this.px[i]
      this.sy[i] = this.py[i]
      this.sz[i] = this.pz[i]
      this.local(i, yaw, scale, v)
      this.tx[i] = target.x + v.x
      this.ty[i] = target.y + v.y
      this.tz[i] = target.z + v.z
      this.delay[i] = Math.random() * 0.34 * dur
      this.lift[i] = 0.4 + Math.random() * 1.5
    }
    this.maxDelay = 0.34 * dur
    this.dur = dur
    this.t = 0
    this.mode = 2
    this.life = Infinity
    this.mesh.visible = true
  }

  update(dt: number) {
    if (this.mode === 0) return
    this.t += dt
    const o = this.o
    const m = this.mesh
    o.rotation.set(0, 0, 0)
    if (this.mode === 1) {
      const wet = this.water
      const t = this.t
      const fade = this.life === Infinity ? 1 : Math.max(0, Math.min(1, (this.life - t) / (this.life * 0.45)))
      for (let i = 0; i < this.n; i++) {
        let y = this.py[i]
        if (wet !== null && y <= wet + 0.07 && this.vy[i] <= 0) {
          // плавает на воде, слегка покачиваясь и дрейфуя
          const k = Math.exp(-2.4 * dt)
          this.vx[i] *= k
          this.vz[i] *= k
          this.px[i] += this.vx[i] * dt
          this.pz[i] += this.vz[i] * dt
          y = wet + 0.07 + Math.sin(t * 4 + this.ph[i]) * 0.035
          this.vy[i] = 0
          this.py[i] = y
        } else {
          this.vy[i] -= 24 * dt
          this.px[i] += this.vx[i] * dt
          this.py[i] += this.vy[i] * dt
          this.pz[i] += this.vz[i] * dt
          if (wet === null && this.py[i] < this.floorY + 0.08) {
            this.py[i] = this.floorY + 0.08
            this.vy[i] = -this.vy[i] * 0.32
            this.vx[i] *= 0.62
            this.vz[i] *= 0.62
          } else if (wet !== null && this.py[i] < wet + 0.07) {
            this.py[i] = wet + 0.07
            if (this.vy[i] < -1) this.vy[i] = 0
          }
        }
        o.position.set(this.px[i], this.py[i], this.pz[i])
        o.scale.setScalar(this.cloud[i].s * this.scale * fade)
        o.rotation.set(this.ph[i] + t * 0.8, this.ph[i] * 2, 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      }
      if (this.t >= this.life) this.cancel()
    } else if (this.mode === 2) {
      const span = Math.max(0.001, this.dur - this.maxDelay)
      let allDone = true
      for (let i = 0; i < this.n; i++) {
        const u = Math.max(0, Math.min(1, (this.t - this.delay[i]) / span))
        if (u < 1) allDone = false
        const e = ease(u)
        let x = this.sx[i] + (this.tx[i] - this.sx[i]) * e
        let y = this.sy[i] + (this.ty[i] - this.sy[i]) * e + Math.sin(e * Math.PI) * this.lift[i]
        let z = this.sz[i] + (this.tz[i] - this.sz[i]) * e
        // закручиваем вокруг цели — кубики «вихрем» стягиваются в силуэт
        const sw = (1 - e) * 1.6 * Math.sin(u * Math.PI)
        const dx = x - this.tx[i]
        const dz = z - this.tz[i]
        const cs = Math.cos(sw)
        const sn = Math.sin(sw)
        x = this.tx[i] + dx * cs - dz * sn
        z = this.tz[i] + dx * sn + dz * cs
        o.position.set(x, y, z)
        o.scale.setScalar(this.cloud[i].s * this.scale * (0.55 + 0.45 * e))
        o.rotation.set((1 - e) * 5 + this.ph[i], (1 - e) * 3, 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      }
      if (allDone) {
        this.mode = 3
        this.t = 0
        const f = this.onDone
        this.onDone = null
        f?.()
      }
    } else {
      // силуэт собран: держим кадр-другой, пока поверх появляется настоящая модель
      if (this.t > 0.12) this.cancel()
    }
    m.instanceMatrix.needsUpdate = true
  }
}
