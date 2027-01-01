import * as THREE from 'three'

// =====================================================================
//  «Пакеты данных» — собираемые кристаллы-кубики с нулями и единицами.
//  Статические (расставлены на уровне) + динамические (выпадают из ящиков).
// =====================================================================

export function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.5)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

function packetTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 92)
  grd.addColorStop(0, '#ffffff')
  grd.addColorStop(1, '#c4efff')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  g.font = '800 27px monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(0,85,140,0.78)'
  const rows = ['1011', '0100', '1101']
  rows.forEach((r, i) => g.fillText(r.split('').join(' '), 64, 36 + i * 29))
  g.strokeStyle = 'rgba(0,70,125,0.95)'
  g.lineWidth = 9
  g.strokeRect(5, 5, 118, 118)
  g.fillStyle = '#ffffff'
  for (const [x, y] of [[14, 14], [114, 14], [14, 114], [114, 114]]) g.fillRect(x - 5, y - 5, 10, 10)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function packetShellTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = 'rgba(255,255,255,0.1)'
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = 'rgba(255,255,255,0.8)'
  g.lineWidth = 7
  g.strokeRect(4, 4, 120, 120)
  g.fillStyle = '#ffffff'
  for (const [x, y] of [[0, 0], [104, 0], [0, 104], [104, 104]]) g.fillRect(x, y, 24, 24)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/**
 * Пакетов на всех картах вдвое меньше: оставляем каждый второй из расставленных.
 * Так они по-прежнему равномерно лежат по всему уровню (арки над брёвнами, «дорожки» к прыжкам и т. д.).
 */
export function thinPackets<T>(pts: T[]): T[] {
  return pts.filter((_, i) => i % 2 === 0)
}

const enum S {
  Free,
  Flying,
  Taken,
  Off,
}

interface Item {
  pos: THREE.Vector3
  vel: THREE.Vector3
  state: S
  takenAt: number
  bornAt: number
  dynamic: boolean
  hover: number
  /** когда (время поля) пакет появился заново — для плавного «выпрыгивания» */
  popAt: number
}

const BIT_COLS = [0x8ff0ff, 0x8fffc4]
const HOVER = 0.95

export class PacketField {
  readonly group = new THREE.Group()
  /** сколько «постоянных» пакетов на уровне */
  readonly total: number
  private items: Item[] = []
  private core: THREE.InstancedMesh
  private shell: THREE.InstancedMesh
  private halo: THREE.Points
  private haloPos: Float32Array
  private haloCol: Float32Array
  private haloGeo: THREE.BufferGeometry
  private baseCols: THREE.Color[]
  private t = 0
  private cursor = 0
  /** через сколько секунд собранный «постоянный» пакет появляется снова (0 — никогда) */
  respawnAfter = 0
  private lastP = new THREE.Vector3(1e6, 0, 1e6)
  private o = new THREE.Object3D()

  constructor(
    staticPts: THREE.Vector3[],
    private dynCap: number,
    private ground: (x: number, z: number) => number,
  ) {
    this.total = staticPts.length
    for (const p of staticPts) {
      this.items.push({ pos: p.clone(), vel: new THREE.Vector3(), state: S.Free, takenAt: 0, bornAt: -99, dynamic: false, hover: p.y, popAt: -99 })
    }
    for (let i = 0; i < dynCap; i++) {
      this.items.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), state: S.Off, takenAt: 0, bornAt: 0, dynamic: true, hover: 0, popAt: -99 })
    }
    const N = this.items.length
    this.core = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), new THREE.MeshBasicMaterial({ map: packetTexture(), toneMapped: false }), N)
    this.shell = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.68, 0.68, 0.68),
      new THREE.MeshBasicMaterial({
        map: packetShellTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      N,
    )
    this.haloPos = new Float32Array(N * 3)
    this.haloCol = new Float32Array(N * 3)
    this.haloGeo = new THREE.BufferGeometry()
    this.haloGeo.setAttribute('position', new THREE.BufferAttribute(this.haloPos, 3))
    this.haloGeo.setAttribute('color', new THREE.BufferAttribute(this.haloCol, 3))
    this.halo = new THREE.Points(
      this.haloGeo,
      new THREE.PointsMaterial({ size: 2.1, map: glowTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    this.baseCols = this.items.map((_, i) => new THREE.Color(BIT_COLS[i % 2]))
    const tc = new THREE.Color()
    this.baseCols.forEach((c, i) => {
      this.core.setColorAt(i, c)
      this.shell.setColorAt(i, tc.copy(c).multiplyScalar(1.1))
    })
    this.core.frustumCulled = this.shell.frustumCulled = this.halo.frustumCulled = false
    this.group.add(this.core, this.shell, this.halo)
    this.refresh()
  }

  /** выпустить пакеты веером из точки (ящик разбит) */
  spawn(x: number, y: number, z: number, n: number) {
    for (let k = 0; k < n; k++) {
      let it: Item | null = null
      for (let tries = 0; tries < this.dynCap; tries++) {
        const cand = this.items[this.total + ((this.cursor + tries) % this.dynCap)]
        if (cand.state === S.Off || (cand.state === S.Taken && this.t - cand.takenAt > 0.6)) {
          it = cand
          this.cursor = (this.cursor + tries + 1) % this.dynCap
          break
        }
      }
      if (!it) return
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.9
      const s = 2.2 + Math.random() * 2.4
      it.pos.set(x, y, z)
      it.vel.set(Math.cos(a) * s, 6.5 + Math.random() * 3.5, Math.sin(a) * s)
      it.state = S.Flying
      it.bornAt = this.t
      it.hover = y
    }
  }

  /** собрать пакеты рядом с игроком; возвращает их позиции */
  collect(p: THREE.Vector3): THREE.Vector3[] {
    this.lastP.copy(p)
    const got: THREE.Vector3[] = []
    for (const it of this.items) {
      if (it.state === S.Off || it.state === S.Taken) continue
      if (it.state === S.Flying && this.t - it.bornAt < 0.3) continue
      const b = it.pos
      if (Math.hypot(p.x - b.x, p.z - b.z) < 1.25 && Math.abs(p.y + 0.9 - b.y) < 1.5) {
        it.state = S.Taken
        it.takenAt = this.t
        it.hover = b.y
        got.push(b.clone())
      }
    }
    return got
  }

  reset() {
    for (const it of this.items) {
      if (it.dynamic) it.state = S.Off
      else it.state = S.Free
      it.popAt = -99
    }
    this.cursor = 0
  }

  update(t: number, dt: number) {
    this.t = t
    for (const it of this.items) {
      // собранный пакет возвращается на место, когда герой отошёл (иначе его тут же подберут снова)
      if (this.respawnAfter > 0 && !it.dynamic && it.state === S.Taken && t - it.takenAt > this.respawnAfter) {
        const b = it.pos
        if (Math.hypot(this.lastP.x - b.x, this.lastP.z - b.z) > 4) {
          it.state = S.Free
          it.hover = b.y
          it.popAt = t
        }
      }
      if (it.state !== S.Flying) continue
      it.vel.y -= 24 * dt
      it.pos.addScaledVector(it.vel, dt)
      const gy = this.ground(it.pos.x, it.pos.z) + HOVER
      if (it.pos.y < gy && it.vel.y < 0) {
        it.pos.y = gy
        if (Math.abs(it.vel.y) > 3.5) {
          it.vel.y *= -0.42
          it.vel.x *= 0.6
          it.vel.z *= 0.6
        } else {
          it.state = S.Free
          it.hover = gy
          it.vel.set(0, 0, 0)
        }
      }
    }
    this.refresh()
  }

  private refresh() {
    const t = this.t
    const bo = this.o
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]
      if (it.state === S.Off) {
        bo.position.set(0, -999, 0)
        bo.scale.setScalar(0)
        bo.rotation.set(0, 0, 0)
        bo.updateMatrix()
        this.core.setMatrixAt(i, bo.matrix)
        this.shell.setMatrixAt(i, bo.matrix)
        this.haloPos[i * 3 + 1] = -999
        this.haloCol[i * 3] = this.haloCol[i * 3 + 1] = this.haloCol[i * 3 + 2] = 0
        continue
      }
      const since = t - it.takenAt
      const taken = it.state === S.Taken
      const k0 = taken ? Math.max(0, 1 - since / 0.22) * (1 + since * 3) : 1
      const b = it.pos
      let y = b.y
      if (it.state === S.Free) y = it.hover + Math.sin(t * 2.4 + i) * 0.12
      if (taken) y = it.hover + since * 2
      // только что вернувшийся пакет «выпрыгивает» из ничего
      const pop = it.popAt > -50 && !taken ? Math.min(1, (t - it.popAt) / 0.5) : 1
      const k = k0 * (pop < 1 ? 1 + 2.70158 * (pop - 1) ** 3 + 1.70158 * (pop - 1) ** 2 : 1)
      bo.position.set(b.x, y, b.z)
      bo.rotation.set(0.5, t * 1.7 + i, 0.3)
      bo.scale.setScalar(k * (1 + 0.06 * Math.sin(t * 5 + i)))
      bo.updateMatrix()
      this.core.setMatrixAt(i, bo.matrix)
      bo.rotation.set(-0.35, -t * 1.1 - i, 0.55)
      bo.scale.setScalar(k * (1 + 0.1 * Math.sin(t * 3 + i * 1.7)))
      bo.updateMatrix()
      this.shell.setMatrixAt(i, bo.matrix)
      this.haloPos[i * 3] = b.x
      this.haloPos[i * 3 + 1] = k > 0.01 ? y : -999
      this.haloPos[i * 3 + 2] = b.z
      const glow = k * (0.62 + 0.28 * Math.sin(t * 4 + i * 1.3))
      const c = this.baseCols[i]
      this.haloCol[i * 3] = c.r * glow
      this.haloCol[i * 3 + 1] = c.g * glow
      this.haloCol[i * 3 + 2] = c.b * glow
    }
    this.core.instanceMatrix.needsUpdate = true
    this.shell.instanceMatrix.needsUpdate = true
    this.haloGeo.attributes.position.needsUpdate = true
    this.haloGeo.attributes.color.needsUpdate = true
  }
}
