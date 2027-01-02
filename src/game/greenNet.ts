import * as THREE from 'three'
import { rng } from './materials'
import { PacketField } from './packets'
import { OccluderFader } from './camFade'
import type { Collider, World } from './level'
import {
  BEACONS, BRIDGES, GROVE, HX, HZ, INFECTED, ISLANDS, MESAS, MUSHROOMS, PATHS, POND, POND_Y, START, VILLAGE, VIRUS_SPOTS,
  gnHeight, mesaAt, surfaceY,
} from './greenLayout'
import { buildBeacons, buildEntrance, buildNestDecor, buildSettlements, type CamBlock } from './greenProps'
import { buildFlora } from './greenFlora'
import { buildBridges, buildClouds, buildFarLands, buildIslands, buildMesas, buildPond, buildSky, buildStairs, buildTerrain, type Ctx, type Upd } from './greenTerrain'

// =====================================================================================
//  ЗЕЛЁНАЯ СЕТЬ — ГЛОБАЛЬНАЯ ЛОКАЦИЯ
//
//  Сюда Лугаком попадает через компьютер на ярмарке: «Выбор мира» → «Зелёная сеть»
//  (см. ui/WorldSelect.tsx, game/worlds.ts и Game.chooseWorld).
//
//  Это большая открытая карта (≈ 370 × 375 м — в десять раз больше ярмарочной площади):
//   • первый ярус — лес, деревня, озеро, ущелья; второй ярус — огромные платформы-плато
//     (Большая Поляна, Плато Древних, Терраса Грибов, Корона Леса, Висячий Сад);
//   • лестницы, подвесные мосты, цепочки парящих островов и грибы-батуты разных размеров;
//   • дикие вирусы по всей карте (см. VIRUS_SPOTS) и сотни пакетов данных;
//   • маяки-чекпоинты (BEACONS).
//
//  Где что лежит — см. greenLayout.ts. Геометрия: greenTerrain.ts, постройки: greenProps.ts,
//  растительность и грибы: greenFlora.ts. Логика вирусов и урона — в Game.ts (initWild / updateWild).
//
//  ┌──────────────────────────────────────────────────────────────────────────────┐
//  │  TODO (следующие заходы): ключи и активности на этой карте.                  │
//  │  Подходящие места: Корона Леса (постамент в центре), сердце заражённой пущи, │
//  │  Висячий Сад, домики деревни, пирс на озере.                                 │
//  └──────────────────────────────────────────────────────────────────────────────┘
// =====================================================================================

/** большие коллайдеры всегда «включены», мелкие — только рядом с героем (см. streaming ниже) */
const isGlobal = (c: Collider) => (c.type === 'cyl' ? (c.r ?? 0) >= 6 : Math.max(c.hw ?? 0, c.hd ?? 0) >= 5)

export function buildGreenNet(): World {
  const group = new THREE.Group()
  const all: Collider[] = []
  const updaters: Upd[] = []
  const rand = rng(77)
  const fader = new OccluderFader()
  const cams: CamBlock[] = []
  const ctx: Ctx = { group, colliders: all, updaters, rand, fader }

  // ---------------- мир
  const sky = buildSky(ctx)
  buildFarLands(ctx)
  buildClouds(ctx)
  buildTerrain(ctx)
  buildMesas(ctx)
  buildStairs(ctx)
  buildBridges(ctx)
  buildIslands(ctx)
  buildPond(ctx)
  const { comp } = buildEntrance(ctx)
  buildSettlements(ctx, cams)
  buildNestDecor(ctx)
  const beacons = buildBeacons(ctx)
  const flora = buildFlora(ctx, cams)
  updaters.push((t, dt, f) => {
    comp.update(t, dt, Math.hypot(f.x - START.x, f.z - START.z) < 45)
    flora.springs.update(dt)
  })

  // ---------------- световые столбы-ориентиры: Корона, заражённая пуща, роща
  const beamMats: THREE.MeshBasicMaterial[] = []
  const beam = (x: number, z: number, y: number, col: number, h: number, r: number) => {
    const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.5, h, 16, 1, true), m)
    b.position.set(x, y + h / 2, z)
    b.userData.noMerge = true
    group.add(b)
    beamMats.push(m)
  }
  beam(0, -140, 15, 0x7dffe0, 70, 1.6)
  beam(INFECTED.x, INFECTED.z, gnHeight(INFECTED.x, INFECTED.z), 0xb14bff, 46, 1.8)
  beam(GROVE.x, GROVE.z, gnHeight(GROVE.x, GROVE.z), 0x7dffb8, 40, 1.4)
  beam(VILLAGE.x, VILLAGE.z, 0, 0xffe48a, 26, 0.8)
  updaters.push((t) => beamMats.forEach((m, i) => (m.opacity = 0.11 + 0.07 * Math.sin(t * 1.5 + i * 1.7))))

  // ---------------- пакеты данных
  const pts: THREE.Vector3[] = []
  const solid = all.filter((c) => c.type === 'cyl' && c.top === 1000)
  const free = (x: number, z: number, pad = 1.0) => !solid.some((c) => Math.hypot(c.x - x, c.z - z) < (c.r ?? 0) + pad)
  const put = (x: number, z: number, dy = 1.1, y?: number) => {
    if (Math.abs(x) > HX - 3 || Math.abs(z) > HZ - 3) return
    const yy = y ?? surfaceY(x, z)
    if (y === undefined && !mesaAt(x, z) && yy < POND_Y - 0.15 && Math.hypot(x - POND.x, z - POND.z) < POND.r + 2) return
    if (!free(x, z)) return
    pts.push(new THREE.Vector3(x, yy + dy, z))
  }
  // вдоль троп — «хлебные крошки»
  PATHS.forEach((p, pi) => {
    let acc = 0
    let flip = 1
    for (let i = 0; i + 1 < p.pts.length; i++) {
      const [ax, az] = p.pts[i]
      const [bx, bz] = p.pts[i + 1]
      const len = Math.hypot(bx - ax, bz - az)
      const nx = -(bz - az) / len
      const nz = (bx - ax) / len
      for (let s = acc === 0 ? 3 : 0; s < len; s += 7.5) {
        flip = -flip
        put(ax + ((bx - ax) * s) / len + nx * flip * 1.0, az + ((bz - az) * s) / len + nz * flip * 1.0)
      }
      acc = 1
    }
    void pi
  })
  // над грибами: подсказка «здесь можно взлететь»
  for (const m of MUSHROOMS) {
    const y = surfaceY(m.x, m.z)
    const apex = (m.bounce * m.bounce) / 60
    pts.push(new THREE.Vector3(m.x, y + 1.6 * m.s + apex * 0.55, m.z))
    if (m.s >= 1.3) pts.push(new THREE.Vector3(m.x, y + 1.6 * m.s + apex * 0.88, m.z))
  }
  // кольца вокруг достопримечательностей
  const ring = (cx: number, cz: number, r: number, n: number, a0 = 0, y?: number) => {
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2
      put(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 1.1, y)
    }
  }
  ring(0, -8, 32, 20, 0.2)
  ring(0, -8, 12, 10)
  ring(-118, -38, 24, 14)
  ring(-118, -38, 10, 8, 0.3)
  ring(0, -140, 30, 18)
  ring(0, -140, 8, 8, 0.4)
  ring(VILLAGE.x, VILLAGE.z, 13.5, 12)
  ring(POND.x, POND.z, POND.r + 4, 18, 0.3)
  ring(GROVE.x, GROVE.z, 14, 14)
  ring(GROVE.x, GROVE.z, 7, 8, 0.4)
  ring(INFECTED.x, INFECTED.z, 17, 10)
  // сетка на террасах
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) put(122 + i * 13, -22 + j * 13 + 6, 1.1)
  for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) put(128 + i * 11, -122 + j * 13, 1.1)
  // мосты
  for (const b of BRIDGES) for (let x = Math.min(b.x0, b.x1) + 3; x < Math.max(b.x0, b.x1) - 2; x += 4) pts.push(new THREE.Vector3(x, b.y + 1.05, b.z))
  // острова: на каждом — пакет, выше — ещё один (для двойного прыжка)
  ISLANDS.forEach((isl, i) => {
    pts.push(new THREE.Vector3(isl.x, isl.y + 1.1, isl.z))
    if (i % 2 === 0) pts.push(new THREE.Vector3(isl.x, isl.y + 3.0, isl.z))
  })
  // россыпи в глубине леса и по дальним уголкам
  const scatter = (cx: number, cz: number, r: number, n: number) => {
    for (let i = 0; i < n * 6 && n > 0; i++) {
      const a = rand() * Math.PI * 2
      const d = Math.sqrt(rand()) * r
      const x = cx + Math.cos(a) * d
      const z = cz + Math.sin(a) * d
      const before = pts.length
      put(x, z)
      if (pts.length > before) n--
    }
  }
  scatter(START.x, START.z - 6, 16, 10)
  scatter(0, 112, 26, 14)
  scatter(-40, 128, 22, 8)
  scatter(50, 124, 22, 8)
  scatter(-126, 142, 26, 12)
  scatter(124, 148, 26, 16)
  scatter(-69, 0, 14, 10)
  scatter(68, 0, 14, 10)
  scatter(-80, -112, 20, 8)
  scatter(-150, -150, 22, 8)
  scatter(150, 150, 14, 0)
  scatter(170, -20, 10, 6)
  scatter(-170, -140, 12, 6)
  scatter(170, 110, 12, 5)
  scatter(-172, 30, 12, 5)
  scatter(60, -150, 14, 6)
  scatter(-40, -165, 14, 6)
  // на платформах — россыпь между деревьями
  for (const m of MESAS) scatter(m.x, m.z, Math.min(m.hw, m.hd) * 0.85, Math.round(Math.min(m.hw, m.hd) * 0.5))
  const packets = new PacketField(pts, 48, (x, z) => surfaceY(x, z))
  packets.respawnAfter = 90
  group.add(packets.group)
  updaters.push((t, dt) => packets.update(t, dt))

  // ---------------- потоковые коллайдеры: у героя «включены» только соседние ячейки
  const CELL = 25
  const key = (ci: number, cj: number) => (ci + 64) * 256 + (cj + 64)
  const grid = new Map<number, Collider[]>()
  const globals: Collider[] = []
  for (const c of all) {
    if (isGlobal(c)) globals.push(c)
    else {
      const k = key(Math.floor(c.x / CELL), Math.floor(c.z / CELL))
      const a = grid.get(k)
      if (a) a.push(c)
      else grid.set(k, [c])
    }
  }
  let lastX = 1e9
  let lastZ = 1e9
  const activate = (x: number, z: number) => {
    lastX = x
    lastZ = z
    const out: Collider[] = globals.slice()
    const R = 70
    for (let ci = Math.floor((x - R) / CELL); ci <= Math.floor((x + R) / CELL); ci++) {
      for (let cj = Math.floor((z - R) / CELL); cj <= Math.floor((z + R) / CELL); cj++) {
        const a = grid.get(key(ci, cj))
        if (a) for (const c of a) out.push(c)
      }
    }
    for (const c of world.colliders) if (c.mob) out.push(c)
    world.colliders = out
  }

  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    for (const u of updaters) u(t, dt, focus)
    if (Math.hypot(focus.x - lastX, focus.z - lastZ) > 14) activate(focus.x, focus.z)
  }

  const clampPlayer = (p: THREE.Vector3, v: THREE.Vector3) => {
    if (p.x > HX) {
      p.x = HX
      if (v.x > 0) v.x = 0
    } else if (p.x < -HX) {
      p.x = -HX
      if (v.x < 0) v.x = 0
    }
    if (p.z > HZ) {
      p.z = HZ
      if (v.z > 0) v.z = 0
    } else if (p.z < -HZ) {
      p.z = -HZ
      if (v.z < 0) v.z = 0
    }
  }

  const wildViruses = VIRUS_SPOTS.map((v) => ({ x: v.x, y: surfaceY(v.x, v.z), z: v.z, zone: v.zone }))

  const world: World = {
    id: 'greennet',
    name: 'Зелёная сеть',
    group,
    sky,
    colliders: [],
    update,
    terrain: gnHeight,
    clampPlayer,
    waterY: -999,
    deathY: -45,
    freeCam: true,
    fog: { color: 0xcdf6df, near: 90, far: 430 },
    camBlockers: [],
    fader,
    // прибываем на площадку перед компьютером, лицом на север; после гибели — у последнего маяка
    spawnPoint: (i) => {
      const b = BEACONS[Math.max(0, Math.min(BEACONS.length - 1, i))]
      activate(b.x, b.z)
      return { x: b.x, z: b.z, facing: Math.PI, y: b.y }
    },
    computerPos: new THREE.Vector3(START.x, gnHeight(START.x, START.z), START.z),
    setComputerOn: (on: boolean) => comp.setOn(on),
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: (i) => beacons.setActive(i),
    resetCheckpoints: () => beacons.reset(),
    smashCrates: () => [],
    onEnter: () => {
      packets.reset()
      beacons.reset()
      activate(START.x, START.z)
    },
    onBounce: (c, power, px, pz) => flora.springs.kick(c, power, px, pz),
    dropBits: (x, y, z, n) => packets.spawn(x, y, z, n),
    wild: {
      viruses: wildViruses,
      cpCheck: (p) => {
        for (let i = 0; i < BEACONS.length; i++) {
          const b = BEACONS[i]
          const by = beacons.positions[i].y
          if (Math.hypot(p.x - b.x, p.z - b.z) < 3.2 && Math.abs(p.y - by) < 2.4) return i
        }
        return -1
      },
      cpNames: beacons.names,
      cpPos: beacons.positions,
    },
  }
  activate(START.x, START.z)
  return world
}
