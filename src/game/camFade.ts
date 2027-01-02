import * as THREE from 'three'

// =====================================================================
//  Прозрачные преграды для камеры.
//  Вместо того чтобы «подъезжать» к персонажу, когда между камерой и героем
//  оказывается дом, киоск или дерево, камера остаётся на месте, а сама преграда
//  плавно становится полупрозрачной.
// =====================================================================

export interface FadeShape {
  kind: 'box' | 'cyl'
  x: number
  z: number
  /** для коробки: половины сторон и поворот (как у коллайдеров) */
  hw?: number
  hd?: number
  rot?: number
  /** для цилиндра */
  r?: number
  /** вертикальный диапазон, который преграда закрывает */
  bottom: number
  top: number
}

export interface FadeEntry {
  root: THREE.Object3D
  shape: FadeShape
  mats: THREE.Material[]
  alpha: number
  min: number
  solid: boolean
  /** удерживается непрозрачным (сюжетная сцена: дом не должен «растворяться») */
  locked?: boolean
}

const MARGIN = 0.35

/** 0 — не загораживает, 1 — стоит между камерой и целью, 2 — камера оказалась внутри преграды */
function occludes(s: FadeShape, a: THREE.Vector3, b: THREE.Vector3): 0 | 1 | 2 {
  let inside = false
  let u0 = 0
  let u1 = 1
  if (s.kind === 'cyl') {
    const R = s.r! + MARGIN
    const dx = b.x - a.x
    const dz = b.z - a.z
    const fx = a.x - s.x
    const fz = a.z - s.z
    const A = dx * dx + dz * dz
    const C = fx * fx + fz * fz - R * R
    inside = C <= 0 && a.y < s.top && a.y > s.bottom
    if (A < 1e-8) {
      if (C > 0) return 0
    } else {
      const B = 2 * (fx * dx + fz * dz)
      const disc = B * B - 4 * A * C
      if (disc < 0) return 0
      const sq = Math.sqrt(disc)
      u0 = Math.max(0, (-B - sq) / (2 * A))
      u1 = Math.min(1, (-B + sq) / (2 * A))
      if (u0 > u1) return 0
    }
  } else {
    const cs = s.rot ? Math.cos(s.rot) : 1
    const sn = s.rot ? Math.sin(s.rot) : 0
    const ax = a.x - s.x
    const az = a.z - s.z
    const bx = b.x - s.x
    const bz = b.z - s.z
    const alx = ax * cs - az * sn
    const alz = ax * sn + az * cs
    const blx = bx * cs - bz * sn
    const blz = bx * sn + bz * cs
    const hw = s.hw! + MARGIN
    const hd = s.hd! + MARGIN
    inside = Math.abs(alx) <= hw && Math.abs(alz) <= hd && a.y < s.top && a.y > s.bottom
    const dx = blx - alx
    const dz = blz - alz
    // slab-тест отрезка с прямоугольником
    const slab = (p: number, d: number, h: number): boolean => {
      if (Math.abs(d) < 1e-8) return Math.abs(p) <= h
      let t0 = (-h - p) / d
      let t1 = (h - p) / d
      if (t0 > t1) [t0, t1] = [t1, t0]
      u0 = Math.max(u0, t0)
      u1 = Math.min(u1, t1)
      return u0 <= u1
    }
    if (!slab(alx, dx, hw)) return 0
    if (!slab(alz, dz, hd)) return 0
  }
  const ya = a.y + (b.y - a.y) * u0
  const yb = a.y + (b.y - a.y) * u1
  if (!(Math.min(ya, yb) < s.top && Math.max(ya, yb) > s.bottom)) return 0
  return inside ? 2 : 1
}

export class OccluderFader {
  private entries: FadeEntry[] = []

  /** для оптимизатора мира: корни преград и их (копии) материалов */
  getEntries(): FadeEntry[] {
    return this.entries
  }

  /**
   * Зарегистрировать преграду. Материалы копируются (общие материалы мира не трогаем),
   * поэтому прозрачность одного киоска не задевает остальные.
   */
  add(root: THREE.Object3D, shape: FadeShape, minAlpha = 0.16) {
    const map = new Map<THREE.Material, THREE.Material>()
    const mats: THREE.Material[] = []
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return
      const clone = (src: THREE.Material) => {
        let c = map.get(src)
        if (!c) {
          c = src.clone()
          c.transparent = true
          map.set(src, c)
          mats.push(c)
        }
        return c
      }
      m.material = Array.isArray(m.material) ? m.material.map(clone) : clone(m.material)
    })
    this.entries.push({ root, shape, mats, alpha: 1, min: minAlpha, solid: true })
  }

  /**
   * Удерживать преграду непрозрачной (on = true), пока идёт сюжетная сцена, — например, дом Филина,
   * в который герой заходит за тортом: камера стоит сбоку, но дом не должен становиться прозрачным.
   * Плавно проявляется, если уже успел растаять.
   */
  lock(root: THREE.Object3D, on: boolean) {
    for (const e of this.entries) if (e.root === root) e.locked = on
  }

  /** Сразу вернуть всё в непрозрачное состояние */
  reset() {
    for (const e of this.entries) this.apply(e, 1)
  }

  private apply(e: FadeEntry, a: number) {
    e.alpha = a
    const solid = a > 0.995
    for (const m of e.mats) {
      m.opacity = a
      if (solid !== e.solid) m.depthWrite = solid
    }
    e.solid = solid
  }

  /**
   * Каждый кадр: всё, что перекрывает обзор от камеры до любой из целей
   * (герой, собеседник), становится прозрачным.
   */
  update(cam: THREE.Vector3, targets: THREE.Vector3[], dt: number) {
    const kOut = 1 - Math.exp(-11 * dt)
    const kIn = 1 - Math.exp(-4.5 * dt)
    for (const e of this.entries) {
      let hit = 0
      if (!e.locked) {
        for (const t of targets) {
          hit = Math.max(hit, occludes(e.shape, cam, t))
          if (hit === 2) break
        }
      }
      // камера внутри кроны / здания — почти полностью растворяем, чтобы не закрывать экран
      const goal = hit === 2 ? e.min * 0.3 : hit === 1 ? e.min : 1
      if (Math.abs(e.alpha - goal) < 0.004) {
        if (e.alpha !== goal) this.apply(e, goal)
        continue
      }
      this.apply(e, e.alpha + (goal - e.alpha) * (goal < e.alpha ? kOut : kIn))
    }
  }
}
