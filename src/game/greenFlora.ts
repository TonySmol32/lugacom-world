import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CAP_R, MUSHROOM_TOP, MushroomSprings, domeY, spawnMushroom, type Collider } from './level'
import { noiseTexture, smooth } from './materials'
import {
  Scatter, broadLods, bushLods, flowerLods, lilyLods, pineLods, reedLods, rockLods, scatterMat, tuftLods,
} from './trailForest'
import { fbm } from './trailTerrain'
import { buildButterflies, buildPollen } from './trailScenery'
import {
  BEACONS, GROVE, HOUSES, HX, HZ, INFECTED, KESH, MEADOWS, MESAS, MUSHROOMS, POND, POND_Y, ROCKY, START, STAIRS, VILLAGE, VIRUS_SPOTS,
  gnHeight, mesaAt, mesaEdgeDist, pathGap, surfaceY, type Mesa,
} from './greenLayout'
import { giantTree, standingStones } from './greenProps'
import type { Ctx } from './greenTerrain'

// =====================================================================================
//  Зелёная сеть: лес, цветы, трава, камни, грибы-батуты, деревья на платформах.
//  Всё, кроме грибов и древних деревьев, рисуется instanced-мешами с LOD (см. Scatter).
// =====================================================================================

const BROAD = [0x2fb36b, 0x39d27d, 0x1f9e8a, 0x3dbf5a, 0x4ad08a]
const PINK = [0xff9ad0, 0xe05ab0, 0xffb7d8, 0xd9c94a]
const TEAL = [0x28b8c8, 0x5fe0d0, 0x7ae8b8, 0x3fd0a0]
const WARM = [0xffb347, 0xd9c94a, 0xe0a040]
const PINES = [0x1f8a5a, 0x2aa86a, 0x35c27a]
const BAD = [0x5a2a8a, 0x3e1e66, 0x7a3fb8, 0x2e1a52]
const BUSH = [0x2fb36b, 0x39d27d, 0x3dbf5a, 0x1f9e8a, 0x8d93b8]
const ROCKS = [0x9b95bd, 0x8d8aa8, 0xa39cbb, 0x8a7d6e]
const PETAL = [0xff5fa8, 0xffd84a, 0xffffff, 0x8f6bff, 0xff8a3d, 0x4fd8ff]
const GRASS = [0x3fbf58, 0x57cf5a, 0x7ad86a, 0x2fa84a]

export interface FloraResult {
  springs: MushroomSprings
}

/** чем дальше от всего «рукотворного», тем гуще лес */
function blockedStuff(x: number, z: number): number {
  // возвращает запас (м), насколько нужно отступить; <=0 — можно сажать
  let need = 0
  const chk = (d: number, r: number) => {
    need = Math.max(need, r - d)
  }
  chk(Math.hypot(x - START.x, z - (START.z - 4)), 31)
  chk(Math.hypot(x - (KESH.x + 4), z - KESH.z), 11)
  chk(Math.hypot(x - VILLAGE.x, z - VILLAGE.z), 30)
  chk(Math.hypot(x - POND.x, z - POND.z), POND.r + 9)
  chk(Math.hypot(x, z - 134) , 9.5)
  for (const h of HOUSES) if (!h.y) chk(Math.hypot(x - h.x, z - h.z), 8)
  for (const b of BEACONS) if (b.y === undefined) chk(Math.hypot(x - b.x, z - b.z), 5)
  for (const m of MUSHROOMS) if (!mesaAt(m.x, m.z)) chk(Math.hypot(x - m.x, z - m.z), 3.4 * m.s + 1.2)
  for (const v of VIRUS_SPOTS) if (!mesaAt(v.x, v.z)) chk(Math.hypot(x - v.x, z - v.z), 3.2)
  chk(Math.hypot(x - INFECTED.x, z - INFECTED.z), 6)
  // коридоры лестниц
  for (const s of STAIRS) {
    const dx = x - s.x
    const dz = z - s.z
    const al = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)
    const la = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw))
    if (al > -12 && al < 32) chk(la, s.hw + 7)
  }
  return need
}

export function buildFlora(ctx: Ctx, _cams: unknown): FloraResult {
  const { group, updaters, colliders, rand } = ctx
  const sc = new Scatter(group, updaters)
  const emis = scatterMat(0x335544, 0.33)
  const glowM = scatterMat(0x3fffc0, 0.55)
  const badM = scatterMat(0x5a1a9a, 0.6)
  const pineMat = scatterMat(0x114433, 0.3)
  const plain = scatterMat(0x000000, 0)
  const flowerMat = scatterMat(0x222222, 1)
  const B = broadLods()
  const P = pineLods()
  const U = bushLods()
  const broadL = (m: THREE.Material, id: string) =>
    sc.kind(id, [{ geo: B[0], maxDist: 34, cast: true }, { geo: B[1], maxDist: 100 }, { geo: B[2], maxDist: 290 }], m, 52)
  broadL(emis, 'broad')
  broadL(glowM, 'broadG')
  broadL(badM, 'broadB')
  sc.kind('pine', [{ geo: P[0], maxDist: 34, cast: true }, { geo: P[1], maxDist: 100 }, { geo: P[2], maxDist: 290 }], pineMat, 52)
  sc.kind('pineB', [{ geo: P[0], maxDist: 34, cast: true }, { geo: P[1], maxDist: 100 }, { geo: P[2], maxDist: 290 }], badM, 52)
  sc.kind('bush', [{ geo: U[0], maxDist: 34 }, { geo: U[1], maxDist: 80 }], emis, 56)
  sc.kind('bushB', [{ geo: U[0], maxDist: 34 }, { geo: U[1], maxDist: 80 }], badM, 56)
  sc.kind('rock', [{ geo: rockLods()[0], maxDist: 110 }], plain, 80)
  sc.kind('flower', [{ geo: flowerLods()[0], maxDist: 52 }], flowerMat, 64)
  sc.kind('tuft', [{ geo: tuftLods()[0], maxDist: 38 }], emis, 64)
  sc.kind('reed', [{ geo: reedLods()[0], maxDist: 90 }], plain, 80)
  sc.kind('lily', [{ geo: lilyLods()[0], maxDist: 90 }], plain, 80)

  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)]
  const slope = (x: number, z: number) => {
    const e = 1.6
    return Math.max(Math.abs(gnHeight(x + e, z) - gnHeight(x - e, z)), Math.abs(gnHeight(x, z + e) - gnHeight(x, z - e))) / (2 * e)
  }
  const planted: { x: number; z: number }[] = []

  const addTree = (px: number, pz: number, y: number, k: number, zone: 'normal' | 'bad' | 'glow') => {
    const pine = rand() < (zone === 'bad' ? 0.5 : 0.2 + 0.5 * smooth(3, 14, y))
    if (zone === 'bad') {
      if (pine) sc.add('pineB', px, y - 0.25 * k, pz, k * 1.05, rand() * 6.28, pick(BAD))
      else sc.add('broadB', px, y - 0.25 * k, pz, k, rand() * 6.28, pick(BAD))
    } else if (zone === 'glow') {
      sc.add('broadG', px, y - 0.25 * k, pz, k, rand() * 6.28, pick(TEAL))
    } else if (pine) sc.add('pine', px, y - 0.25 * k, pz, k * 1.05, rand() * 6.28, pick(PINES))
    else {
      const pk = fbm(px * 0.03 + 70, pz * 0.03)
      const col = pk > 0.66 ? pick(PINK) : pk < 0.24 ? pick(WARM) : rand() < 0.9 ? pick(BROAD) : pick(TEAL)
      sc.add('broad', px, y - 0.25 * k, pz, k, rand() * 6.28, col)
    }
    colliders.push({ type: 'cyl', x: px, z: pz, r: 0.52 * k, top: 1000, solid: true })
    planted.push({ x: px, z: pz })
  }

  // ---------------- лес на земле
  const STEP = 4.5
  const LIM = 236
  for (let x = -LIM; x <= LIM; x += STEP) {
    for (let z = -LIM; z <= LIM; z += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.95
      const pz = z + (rand() - 0.5) * STEP * 0.95
      const edge = Math.max(Math.abs(px) - (HX - 12), Math.abs(pz) - (HZ - 12))
      const wall = smooth(0, 16, edge)
      // под платформами и у их стен леса нет
      let nearMesa = false
      for (const m of MESAS) if (mesaEdgeDist(m, px, pz) < 7.5) nearMesa = true
      if (nearMesa) continue
      const pg = pathGap(px, pz)
      if (pg < 5.4 * (1 - wall)) continue
      if (blockedStuff(px, pz) > 0 && wall < 0.5) continue
      const h = gnHeight(px, pz)
      if (h < POND_Y + 0.4 && Math.hypot(px - POND.x, pz - POND.z) < POND.r + 6) continue
      // плотность: поляны, чаща шёпота, заросли по краю
      const cl = fbm(px * 0.02 + 20, pz * 0.02 - 7)
      const dBad = Math.hypot(px - INFECTED.x, pz - INFECTED.z)
      const dGlow = Math.hypot(px - GROVE.x, pz - GROVE.z)
      const dMead = Math.hypot(px - MEADOWS.x, pz - MEADOWS.z)
      let keep = 0.2 + 0.85 * smooth(0.3, 0.6, cl)
      if (pz > 84 && pz < 142 && Math.abs(px) < 120) keep = Math.max(keep, 0.8) // Лес Шёпота
      if (dMead < MEADOWS.r) keep *= 0.12 // цветочные луга почти без деревьев
      if (dBad < INFECTED.r + 14) keep = Math.max(keep, 0.55)
      if (dGlow < GROVE.r + 8) keep = Math.max(keep, 0.6)
      keep = Math.max(keep, wall)
      if (rand() > keep) continue
      if (slope(px, pz) > 1.0) continue
      // у троп деревья пониже и тоньше: кроны не нависают над дорогой и камера не упирается в листву
      const k = (0.95 + rand() * 0.85) * (1 + 0.45 * wall) * (pg < 11 && wall < 0.3 ? 0.78 : 1)
      const zone = dBad < INFECTED.r + 10 ? 'bad' : dGlow < GROVE.r + 4 ? 'glow' : 'normal'
      addTree(px, pz, h, k, zone)
    }
  }

  // ---------------- деревья на платформах
  const reserved = (m: Mesa, x: number, z: number): boolean => {
    const dx = x - m.x
    const dz = z - m.z
    const r = Math.hypot(dx, dz)
    if (m.id === 'center' && (r < 13 || Math.abs(r - 24) < 3.5 || (Math.abs(x) < 4 && z > -58))) return true
    if (m.id === 'west' && (r < 19 || Math.abs(r - 16) < 3)) return true
    if (m.id === 'crown' && (r < 16 || Math.abs(r - 26) < 2.2 || Math.abs(x) < 3.5)) return true
    if (m.id === 'east' && Math.abs(dx) < 26 && Math.abs(dz) < 21) return true
    if (m.id === 'garden' && ((Math.abs(dx) < 26 && Math.abs(dz) < 22) || Math.hypot(x - 108, z + 134) < 9)) return true
    return false
  }
  for (const m of MESAS) {
    const area = m.kind === 'cyl' ? Math.PI * m.r * m.r : 4 * m.hw * m.hd
    const want = Math.round(area * (m.id === 'west' ? 0.0075 : 0.0048))
    let placed = 0
    for (let tries = 0; tries < want * 25 && placed < want; tries++) {
      const px = m.x + (rand() * 2 - 1) * m.hw
      const pz = m.z + (rand() * 2 - 1) * m.hd
      if (mesaEdgeDist(m, px, pz) > -5) continue
      if (reserved(m, px, pz)) continue
      if (pathGap(px, pz) < 3.6) continue
      if (HOUSES.some((h) => h.y && Math.hypot(h.x - px, h.z - pz) < 8)) continue
      if (MUSHROOMS.some((q) => Math.hypot(q.x - px, q.z - pz) < 4.2 * q.s)) continue
      if (BEACONS.some((b) => Math.hypot(b.x - px, b.z - pz) < 5)) continue
      if (VIRUS_SPOTS.some((v) => Math.hypot(v.x - px, v.z - pz) < 3.4)) continue
      if (planted.some((q) => Math.hypot(q.x - px, q.z - pz) < 5.2)) continue
      // ближе к мостам и островам — не сажаем
      if (m.id === 'center' && ((Math.abs(pz + 12) < 5 && Math.abs(px) > 40) || (Math.abs(px) < 8 && pz < -44))) continue
      if (m.id === 'east' && ((Math.abs(pz + 12) < 5 && px < 96) || (Math.abs(px - 128) < 8 && pz < -44))) continue
      const y = m.top
      const k = 0.9 + rand() * 0.7
      const pine = rand() < 0.15
      const crown = m.id === 'crown'
      const col = crown ? pick(TEAL) : m.id === 'garden' ? pick(PINK) : rand() < 0.2 ? pick(PINK) : pick(BROAD)
      if (pine && !crown) sc.add('pine', px, y - 0.25 * k, pz, k * 1.05, rand() * 6.28, pick(PINES))
      else sc.add(crown ? 'broadG' : 'broad', px, y - 0.25 * k, pz, k, rand() * 6.28, col)
      colliders.push({ type: 'cyl', x: px, z: pz, r: 0.52 * k, top: 1000, bottom: y - 0.5, solid: true })
      planted.push({ x: px, z: pz })
      placed++
    }
  }

  // ---------------- кусты, камни, цветы, трава
  const G2 = 2.7
  for (let x = -LIM + 8; x <= LIM - 8; x += G2) {
    for (let z = -LIM + 8; z <= LIM - 8; z += G2) {
      const px = x + (rand() - 0.5) * G2
      const pz = z + (rand() - 0.5) * G2
      const m = mesaAt(px, pz)
      if (m && mesaEdgeDist(m, px, pz) > -1.6) continue
      let nearMesa = false
      for (const q of MESAS) {
        const d = mesaEdgeDist(q, px, pz)
        if (d > 0 && d < 1.5) nearMesa = true
      }
      if (nearMesa) continue
      const y = m ? m.top : gnHeight(px, pz)
      const gap = pathGap(px, pz)
      if (gap < 0.5) continue
      if (!m && y < POND_Y + 0.15 && Math.hypot(px - POND.x, pz - POND.z) < POND.r + 3) continue
      // дома и постройки
      if (HOUSES.some((h) => Math.hypot(h.x - px, h.z - pz) < 4.6)) continue
      if (Math.hypot(px - VILLAGE.x, pz - VILLAGE.z) < 2.6) continue
      const dBad = Math.hypot(px - INFECTED.x, pz - INFECTED.z)
      const dGlow = Math.hypot(px - GROVE.x, pz - GROVE.z)
      const dMead = Math.hypot(px - MEADOWS.x, pz - MEADOWS.z)
      const dStart = Math.hypot(px - START.x, pz - START.z)
      const fl = fbm(px * 0.05 - 9, pz * 0.05 + 3)
      const r = rand()
      // кусты
      if (r < 0.05 && !m && gap > 2.2) {
        const bad = dBad < INFECTED.r + 6
        sc.add(bad ? 'bushB' : 'bush', px, y - 0.1, pz, 0.8 + rand() * 0.9, rand() * 6.28, bad ? pick(BAD) : pick(BUSH))
        continue
      }
      // камни (на каменных холмах — чаще и крупнее)
      const dRock = Math.hypot(px - ROCKY.x, pz - ROCKY.z)
      if (!m && rand() < 0.012 + (dRock < ROCKY.r + 10 ? 0.07 : 0) && gap > 2.6) {
        const s = 0.7 + rand() * 1.5 * (dRock < ROCKY.r ? 1.7 : 1)
        sc.add('rock', px, y - 0.15, pz, s, rand() * 6.28, pick(ROCKS), s * (0.7 + rand() * 0.6))
        if (s > 1.6) colliders.push({ type: 'cyl', x: px, z: pz, r: 0.82 * s, top: 1000, solid: true })
        continue
      }
      // цветы: пятнами
      const fk = smooth(0.42, 0.62, fl) + (dMead < MEADOWS.r ? 0.7 : 0) + (dStart < 26 ? 0.25 : 0) + (dGlow < GROVE.r ? 0.5 : 0) + (m ? 0.1 : 0)
      if (rand() < 0.42 * fk && gap > 0.9) {
        let col = pick(PETAL)
        if (dBad < INFECTED.r) col = rand() < 0.6 ? 0xb14bff : 0xff4fa8
        else if (dGlow < GROVE.r + 6) col = rand() < 0.6 ? 0x7dffe0 : 0xffffff
        sc.add('flower', px, y, pz, 0.9 + rand() * 0.7, rand() * 6.28, col)
        continue
      }
      // трава
      if (rand() < 0.5) {
        const bad = dBad < INFECTED.r
        sc.add('tuft', px, y, pz, 0.9 + rand() * 0.8, rand() * 6.28, bad ? pick([0x7a3fb8, 0x5b3a8a]) : pick(GRASS))
      }
    }
  }

  // ---------------- камыши и кувшинки на озере
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2
    const rr = POND.r * (0.82 + rand() * 0.34)
    const px = POND.x + Math.cos(a) * rr
    const pz = POND.z + Math.sin(a) * rr
    if (Math.abs(pz - POND.z) < 3.2 && px < POND.x) continue // пирс
    sc.add('reed', px, gnHeight(px, pz) - 0.05, pz, 0.8 + rand() * 0.6, rand() * 6.28, 0xffffff)
  }
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2
    const rr = rand() * POND.r * 0.85
    const px = POND.x + Math.cos(a) * rr
    const pz = POND.z + Math.sin(a) * rr
    if (Math.abs(pz - POND.z) < 3.4 && px < POND.x + 2) continue
    sc.add('lily', px, POND_Y + 0.04, pz, 0.8 + rand() * 0.7, rand() * 6.28, pick(PETAL))
  }

  sc.build(new THREE.Vector3(START.x, 0, START.z))

  // ---------------- грибы-батуты
  const springs = new MushroomSprings()
  const CAPS = [0xff4f9e, 0xff4f9e, 0x4fa8ff, 0xa06bff, 0xff8a3d, 0xff4f9e, 0x3fd9b0]
  const tmp: Collider[] = []
  const mushGeo = new Map<number, THREE.BufferGeometry>()
  const mushMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTexture(), emissive: 0x552233, emissiveIntensity: 0.35, side: THREE.DoubleSide })
  MUSHROOMS.forEach((md, i) => {
    const y = surfaceY(md.x, md.z)
    const outer = new THREE.Group()
    outer.position.set(md.x, y, md.z)
    outer.scale.setScalar(md.s)
    outer.rotation.y = rand() * 6
    group.add(outer)
    const { g, c } = spawnMushroom(outer, tmp, 0, 0, 0)
    // все 16 мешей гриба (ножка, шляпка, пятнышки) → один меш: иначе сотни draw call'ов на карте
    const capHex = CAPS[i % CAPS.length]
    let mg = mushGeo.get(capHex)
    if (!mg) {
      const parts: THREE.BufferGeometry[] = []
      const tc = new THREE.Color()
      g.children.forEach((ch, ci) => {
        const m = ch as THREE.Mesh
        if (!m.isMesh) return
        m.updateMatrix()
        const geo = m.geometry.clone()
        geo.applyMatrix4(m.matrix)
        const ng = geo.index ? geo.toNonIndexed() : geo
        const n = ng.getAttribute('position').count
        tc.setHex(ci === 1 ? capHex : (m.material as THREE.MeshLambertMaterial).color.getHex())
        const arr = new Float32Array(n * 3)
        for (let k = 0; k < n; k++) {
          arr[k * 3] = tc.r
          arr[k * 3 + 1] = tc.g
          arr[k * 3 + 2] = tc.b
        }
        ng.setAttribute('color', new THREE.BufferAttribute(arr, 3))
        for (const nm of Object.keys(ng.attributes)) if (nm !== 'position' && nm !== 'normal' && nm !== 'uv' && nm !== 'color') ng.deleteAttribute(nm)
        parts.push(ng)
      })
      mg = mergeGeometries(parts, false)!
      mushGeo.set(capHex, mg)
    }
    while (g.children.length) g.remove(g.children[0])
    const mm = new THREE.Mesh(mg, mushMat)
    mm.castShadow = true
    mm.receiveShadow = true
    g.add(mm)
    c.x = md.x
    c.z = md.z
    c.r = CAP_R * md.s
    c.top = y + MUSHROOM_TOP * md.s
    c.bounce = md.bounce
    c.profile = (d) => y + domeY(d / md.s) * md.s
    c.bottom = y - 0.5
    springs.add(c, g)
    colliders.push(c)
  })

  // ---------------- древние деревья и камни на платформах
  giantTree(ctx, 0, -8, 8, 1.35, 0x39d27d, 0x139a4c)
  giantTree(ctx, -118, -38, 8, 1.7, 0x2f9a55, 0x0f6a3c, 0x7dffe0)
  giantTree(ctx, GROVE.x, GROVE.z, gnHeight(GROVE.x, GROVE.z), 1.5, 0x3fd9b0, 0x1fb890, 0xffffff)
  giantTree(ctx, INFECTED.x - 12, INFECTED.z + 22, gnHeight(INFECTED.x - 12, INFECTED.z + 22), 1.3, 0x5a2a8a, 0x3a1a6a, 0xff4fd8)
  giantTree(ctx, 154, 150, gnHeight(154, 150), 1.2, 0xffb7d8, 0xd9609a, 0xffe14a)
  giantTree(ctx, -86, 128, gnHeight(-86, 128), 1.2, 0x4ad08a, 0x139a4c)
  standingStones(ctx, -118, -38, 8, 15, 10)

  // ---------------- пыльца и бабочки
  const sctx = { group, updaters, rand, terrain: gnHeight }
  buildPollen(sctx, 150)
  const spots: { x: number; y: number; z: number }[] = []
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2
    const r = 20 + rand() * 150
    const x = START.x + Math.cos(a) * r * 0.9
    const z = Math.sin(a) * r * 1.0 - 10
    spots.push({ x, y: surfaceY(x, z) + 1.6, z })
  }
  buildButterflies(sctx, spots)

  return { springs }
}
