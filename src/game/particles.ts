import * as THREE from 'three'

export class Particles {
  mesh: THREE.InstancedMesh
  private n: number
  private pos: Float32Array
  private vel: Float32Array
  private life: Float32Array
  private maxLife: Float32Array
  private size: Float32Array
  private grav: Float32Array
  private cursor = 0
  private o = new THREE.Object3D()
  private c = new THREE.Color()

  constructor(n = 400) {
    this.n = n
    this.pos = new Float32Array(n * 3)
    this.vel = new Float32Array(n * 3)
    this.life = new Float32Array(n)
    this.maxLife = new Float32Array(n).fill(1)
    this.size = new Float32Array(n)
    this.grav = new Float32Array(n)
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), n)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < n; i++) {
      this.mesh.setMatrixAt(i, zero)
      this.mesh.setColorAt(i, this.c.setHex(0xffffff))
    }
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: number, grav = -10) {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.n
    this.pos[i * 3] = x
    this.pos[i * 3 + 1] = y
    this.pos[i * 3 + 2] = z
    this.vel[i * 3] = vx
    this.vel[i * 3 + 1] = vy
    this.vel[i * 3 + 2] = vz
    this.life[i] = life
    this.maxLife[i] = life
    this.size[i] = size
    this.grav[i] = grav
    this.mesh.setColorAt(i, this.c.setHex(color))
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  burst(x: number, y: number, z: number, count: number, speed: number, color: number | number[], size = 0.18, life = 0.7, up = 3, grav = -10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const s = speed * (0.4 + Math.random() * 0.8)
      const col = Array.isArray(color) ? color[Math.floor(Math.random() * color.length)] : color
      this.emit(x, y, z, Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), col, grav)
    }
  }

  update(dt: number) {
    const o = this.o
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        o.scale.setScalar(0)
        o.updateMatrix()
        this.mesh.setMatrixAt(i, o.matrix)
        continue
      }
      this.vel[i * 3 + 1] += this.grav[i] * dt
      this.pos[i * 3] += this.vel[i * 3] * dt
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt
      const k = this.life[i] / this.maxLife[i]
      o.position.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])
      o.scale.setScalar(this.size[i] * Math.min(1, k * 2.5))
      o.rotation.set(k * 6, k * 4, 0)
      o.updateMatrix()
      this.mesh.setMatrixAt(i, o.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
