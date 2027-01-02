import * as THREE from 'three'
import { box, clamp, mat, mesh, rng } from './materials'
import { PacketField, glowTexture, thinPackets } from './packets'
import { buildComputer, buildRouter, dataTexture, MushroomSprings, spawnMushroom, woodSignTexture, canvasTexture, type Collider, type World } from './level'
import { buildGiantVirus, type ArenaBounds } from './virus'
import { OccluderFader } from './camFade'
import { buildGladeDecor } from './trailDecor'
import { buildButterflies, buildIslets, buildPollen, buildRockBody, buildRiver, type ScenCtx } from './trailScenery'
import { CLIFF_WALL_S, CORR_END, GLADE_S0, GLADE_S1, GLADE_Y, S_MIN, TRAIL_END, trailAt, trailBounds, trailHeading, trailPose, trailProject, type Proj } from './trailPath'
import { TRAIL_DEATH_Y, TRAIL_WATER_Y, buildClouds, buildMountains, buildTerrainMesh, trailTerrain } from './trailTerrain'
import { plantTrail, type Blocker } from './trailForest'

// =====================================================================
//  Сюжетный уровень «Тропа Филина»
//  s — расстояние вдоль тропы, lat — смещение вправо от оси (см. trailPath.ts).
//  Лес-коридор → поворот направо к озеру → платформы над водой → гриб → уступ с чекпоинтом
//  (землетрясение) → подъём по платформам над кронами, плавно заворачивающий налево
//  → гриб → вершина-опушка на лесистой горе → двухэтажный дом Филина
// =====================================================================

export { GLADE_Y, GLADE_S0, GLADE_S1, TRAIL_END, TRAIL_WATER_Y, TRAIL_DEATH_Y, trailTerrain }

const S_SPAWN = -8
/** доля пройденного пути (для полоски прогресса) */
export function trailProgress(x: number, z: number): number {
  return clamp((trailProject(x, z).s - S_SPAWN) / (TRAIL_END - S_SPAWN), 0, 1)
}

const HOUSE_X = -4.6
const HOUSE_S = 262.5
const COMP_X = 3.2
/** компьютер появляется на дальнем краю опушки: после боя — длинный забег к нему */
const COMP_S = 203
/** интерьер дома спрятан далеко от уровня */
const IC = new THREE.Vector3(0, 90, -760)


export interface TrailApi {
  /** точки появления: 0 старт, 1 край обрыва, 2 уступ, 3 верх подъёма, 4 выход из дома */
  spawns: { x: number; y: number; z: number; facing: number }[]
  /** индекс чекпоинта, которого герой достиг */
  cpCheck: (p: THREE.Vector3) => number
  /** пора запускать сцену землетрясения */
  quakeAt: (p: THREE.Vector3) => boolean
  /** единичный вектор «вперёд по тропе» в точке героя */
  dirAt: (p: THREE.Vector3) => { x: number; z: number }
  house: {
    x: number
    z: number
    y: number
    /** герой дошёл до двери */
    near: (p: THREE.Vector3) => boolean
    /** куда он сам подходит */
    doorStand: { x: number; z: number }
    exit: { x: number; z: number }
    /** где герой оказывается, когда начинается бой (и где собирается после смерти) */
    start: { x: number; z: number }
    setDoor: (v: number) => void
    /** держать дом непрозрачным (пока идёт сцена «за тортом»): камера стоит сбоку, но дом не должен таять */
    setSolid: (on: boolean) => void
    box: { x: number; z: number; hw: number; hd: number }
  }
  interior: {
    show: (on: boolean) => void
    enter: THREE.Vector3
    stand: THREE.Vector3
    cake: THREE.Vector3
    setCake: (visible: boolean) => void
    cakeGroup: THREE.Group
    at: (x: number, y: number, z: number) => THREE.Vector3
  }
  giant: { show: (on: boolean) => void; base: THREE.Vector3; group: THREE.Group }
  endComputer: { show: (on: boolean, t: number) => void; pad: THREE.Vector3 }
  arena: ArenaBounds
  virusHomes: THREE.Vector3[]
  setThreat: (k: number) => void
  /** после дома камера разворачивается: герой бежит обратно по опушке */
  setCamFlip: (on: boolean) => void
  /** невидимая стена у края обрыва (после того как торт взят) */
  setCliffWall: (on: boolean) => void
}

// ---------------------------------------------------------------- дом Филина (два этажа)
function buildOwlHouse(): THREE.Group {
  const g = new THREE.Group()
  const WALL = 0xf3dcae
  const WALL2 = 0xe8c98a
  const WOOD = 0x7a4a2c
  const ROOF = 0x5b3f9a
  box(8.8, 0.5, 7.8, 0x9a9fb8, 0, 0.25, 0, g)
  // первый этаж
  box(8.0, 3.4, 7.0, WALL, 0, 2.2, 0, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.36, 3.5, 0.36, WOOD, sx * 4.0, 2.2, sz * 3.5, g)
  box(8.3, 0.3, 0.3, WOOD, 0, 3.95, 3.5, g)
  box(8.3, 0.3, 0.3, WOOD, 0, 3.95, -3.5, g)
  // второй этаж
  box(6.8, 3.0, 5.8, WALL2, 0, 5.4, -0.2, g)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.3, 3.1, 0.3, WOOD, sx * 3.4, 5.4, -0.2 + sz * 2.9, g)
  box(7.1, 0.28, 0.3, WOOD, 0, 6.95, 2.7, g)
  // балкон над входом
  box(5.2, 0.2, 1.3, WOOD, 0, 4.05, 4.2, g)
  for (const sx of [-1, 1]) box(0.16, 1.9, 0.16, WOOD, sx * 2.5, 3.0, 4.7, g)
  for (let i = -2; i <= 2; i++) box(0.08, 0.5, 0.08, WOOD, i * 1.0, 4.4, 4.78, g)
  box(5.2, 0.1, 0.1, WOOD, 0, 4.68, 4.78, g)
  // крыша
  const tri = new THREE.Shape()
  tri.moveTo(-3.6, 0)
  tri.lineTo(3.6, 0)
  tri.lineTo(0, 2.5)
  tri.closePath()
  for (const z of [2.55, -3.05]) {
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }), mat(WALL2, { flat: true }))
    m.position.set(0, 6.9, z)
    m.castShadow = true
    g.add(m)
  }
  const ang = Math.atan2(2.5, 3.6)
  for (const sx of [-1, 1]) {
    const slope = box(4.5, 0.3, 6.9, ROOF, sx * 1.85, 8.2, -0.25, g)
    slope.rotation.z = -sx * ang
  }
  box(0.5, 0.28, 7.0, 0x3f2a72, 0, 9.42, -0.25, g)
  // «ушки» совы на крыше
  for (const sx of [-1, 1]) {
    const tuft = box(0.5, 1.2, 0.5, ROOF, sx * 3.5, 7.6, 2.6, g)
    tuft.rotation.z = -sx * 0.32
  }
  // лицо совы на втором этаже
  for (const sx of [-1, 1]) {
    const ring = mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.16, 20), 0xf7efe0, sx * 1.55, 5.55, 2.8, g, { flat: true })
    ring.rotation.x = Math.PI / 2
    const eye = mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.16, 20), 0xffd84a, sx * 1.55, 5.55, 2.9, g, { emissive: 0xffc400, ei: 0.7, plain: true })
    eye.rotation.x = Math.PI / 2
    const pup = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.14, 14), 0x2a1608, sx * 1.55 + sx * -0.1, 5.5, 3.0, g, { plain: true })
    pup.rotation.x = Math.PI / 2
    const sh = mesh(new THREE.SphereGeometry(0.12, 6, 4), 0xffffff, sx * 1.55 + 0.18, 5.75, 3.1, g, { plain: true })
    sh.scale.z = 0.4
    const brow = box(1.5, 0.22, 0.2, 0x5b3f9a, sx * 1.55, 6.6, 2.85, g)
    brow.rotation.z = sx * 0.3
  }
  const beak = mesh(new THREE.ConeGeometry(0.42, 0.95, 4), 0xff9a2e, 0, 5.05, 3.05, g, { flat: true })
  beak.rotation.x = Math.PI / 2 + 0.35
  beak.rotation.z = Math.PI / 4
  // дверь
  box(1.9, 2.8, 0.22, 0x5b3520, 0, 1.9, 3.55, g)
  const hall = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 2.5),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(64, 128, (c) => {
        const gr = c.createLinearGradient(0, 0, 0, 128)
        gr.addColorStop(0, '#1d0f08')
        gr.addColorStop(0.6, '#4a2a18')
        gr.addColorStop(1, '#ffc56a')
        c.fillStyle = gr
        c.fillRect(0, 0, 64, 128)
      }),
    }),
  )
  hall.position.set(0, 1.85, 3.67)
  g.add(hall)
  const door = new THREE.Group()
  door.position.set(-0.7, 0, 3.62)
  door.userData.noMerge = true
  g.add(door)
  box(1.4, 2.5, 0.2, 0x9a5c32, 0.7, 1.85, 0, door)
  box(1.4, 0.12, 0.22, WOOD, 0.7, 2.1, 0.02, door)
  box(0.14, 0.14, 0.14, 0xffd84a, 1.2, 1.8, 0.15, door, { emissive: 0xffc400, ei: 0.4 })
  g.userData.door = door
  // ступени и коврик
  box(2.6, 0.2, 1.0, 0xb8bdd6, 0, 0.6, 4.2, g)
  box(1.5, 0.04, 0.8, 0xe05a8a, 0, 0.72, 4.3, g)
  // окна первого этажа
  for (const sx of [-1, 1]) {
    box(1.5, 1.4, 0.18, WOOD, sx * 2.7, 2.6, 3.55, g)
    box(1.2, 1.1, 0.2, 0xffe08a, sx * 2.7, 2.6, 3.62, g, { emissive: 0xffc54a, ei: 0.9, plain: true })
    box(1.24, 0.08, 0.22, WOOD, sx * 2.7, 2.6, 3.64, g)
    box(0.08, 1.14, 0.22, WOOD, sx * 2.7, 2.6, 3.64, g)
    box(1.7, 0.26, 0.5, WOOD, sx * 2.7, 1.85, 3.8, g)
  }
  // вывеска
  box(3.2, 0.8, 0.2, 0x4a2a14, 0, 4.4, 3.6, g)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.7), new THREE.MeshBasicMaterial({ map: woodSignTexture('ДОМ ФИЛИНА', 768, 180, 120, '#ffe9a8') }))
  sign.position.set(0, 4.4, 3.71)
  g.add(sign)
  // дымоход и фонарь
  box(0.9, 2.4, 0.9, 0x8d8aa8, -2.4, 9.0, -1.8, g)
  box(0.14, 2.2, 0.14, 0x3a2a60, 3.2, 1.6, 5.0, g)
  box(0.42, 0.42, 0.42, 0xfff0a0, 3.2, 2.9, 5.0, g, { emissive: 0xffe070, ei: 1.2, plain: true })
  return g
}

// ---------------------------------------------------------------- интерьер (отдельная комнатка вдали от уровня)
/** потолок изнутри: доски и балки (рисуем сами — без освещения, чтобы он был ровным и не темнел/не зеленел от света земли) */
function ceilingTexture() {
  return canvasTexture(1024, 768, (g) => {
    g.fillStyle = '#c9975f'
    g.fillRect(0, 0, 1024, 768)
    // доски вдоль комнаты
    for (let x = 0; x < 1024; x += 64) {
      g.fillStyle = x % 128 ? 'rgba(255,230,180,0.10)' : 'rgba(90,50,20,0.10)'
      g.fillRect(x, 0, 64, 768)
      g.fillStyle = 'rgba(70,38,16,0.45)'
      g.fillRect(x, 0, 3, 768)
    }
    // стыки досок
    for (let y = 40; y < 768; y += 150) {
      for (let x = 0; x < 1024; x += 64) {
        const o = ((x / 64) * 53) % 150
        g.fillStyle = 'rgba(70,38,16,0.35)'
        g.fillRect(x + 3, (y + o) % 768, 61, 2)
      }
    }
    // поперечные балки (в текстуре они тёмные, с бликом снизу)
    for (let i = 0; i < 5; i++) {
      const bx = 1024 * ((i + 0.5) / 5) - 26
      g.fillStyle = '#6a3f20'
      g.fillRect(bx, 0, 52, 768)
      g.fillStyle = '#8a5a34'
      g.fillRect(bx + 6, 0, 40, 768)
      g.fillStyle = 'rgba(0,0,0,0.25)'
      g.fillRect(bx, 0, 4, 768)
      g.fillRect(bx + 48, 0, 4, 768)
    }
    // рамка по периметру (карниз)
    g.strokeStyle = '#6a3f20'
    g.lineWidth = 26
    g.strokeRect(0, 0, 1024, 768)
  })
}

function buildInterior() {
  const g = new THREE.Group()
  g.position.copy(IC)
  g.visible = false
  const WOODF = 0xb07a4a
  const WALLC = 0xf3dcae
  // Комната ЦЕЛИКОМ закрыта: пол, четыре стены (в левой — дверной проём), потолок.
  // Размер по полу: x ∈ [-6.5, 6.5], z ∈ [-5, 5], высота 5.4.
  // Стены и потолок не отбрасывают тень (комната освещена ровно), потолок не «растворяется» —
  // камера в сцене стоит ВНУТРИ комнаты, сбоку.
  const wall = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const m = box(w, h, d, color, x, y, z, g)
    m.castShadow = false
    return m
  }
  // пол в досках (заходит под стены — швов нет)
  box(13.8, 0.4, 10.6, WOODF, 0, -0.2, 0, g)
  for (let i = -5; i <= 5; i++) box(0.05, 0.02, 10.4, 0x8a5a36, i * 1.1, 0.01, 0, g, { plain: true })
  // стены: задняя и передняя (с круглым окном), правая (с совиным окном), левая (с дверью)
  wall(13.8, 5.4, 0.3, WALLC, 0, 2.7, -5.15)
  wall(13.8, 5.4, 0.3, WALLC, 0, 2.7, 5.15)
  wall(0.3, 5.4, 10.6, WALLC, 6.65, 2.7, 0)
  // левая стена: проём двери z ∈ [-0.7, 1.5], высота 3.1 — без щелей над и рядом с дверью
  wall(0.3, 5.4, 4.3, WALLC, -6.65, 2.7, -2.85)
  wall(0.3, 5.4, 3.7, WALLC, -6.65, 2.7, 3.35)
  wall(0.3, 2.3, 2.2, WALLC, -6.65, 4.25, 0.4)
  box(0.36, 3.1, 0.2, 0x7a4a2c, -6.65, 1.55, -0.6, g)
  box(0.36, 3.1, 0.2, 0x7a4a2c, -6.65, 1.55, 1.4, g)
  box(0.36, 0.2, 2.4, 0x7a4a2c, -6.65, 3.2, 0.4, g)
  // свет за дверью (больше проёма — с любого угла видно светлый двор, а не пустоту)
  const out = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.9), new THREE.MeshBasicMaterial({ color: 0xcdeeff, side: THREE.DoubleSide }))
  out.position.set(-7.1, 1.95, 0.4)
  out.rotation.y = Math.PI / 2
  g.add(out)
  // плинтус и карниз по периметру
  for (const sz of [-1, 1]) {
    box(13.4, 0.3, 0.14, 0x7a4a2c, 0, 0.15, sz * 4.93, g).castShadow = false
    box(13.4, 0.3, 0.3, 0x7a4a2c, 0, 5.25, sz * 4.85, g).castShadow = false
  }
  for (const sx of [-1, 1]) {
    box(0.14, 0.3, 9.8, 0x7a4a2c, sx * 6.43, 0.15, 0, g).castShadow = false
    box(0.3, 0.3, 9.8, 0x7a4a2c, sx * 6.35, 5.25, 0, g).castShadow = false
  }
  // круглые «совиные» окна на правой и передней стенах
  const win = mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 20), 0xffe08a, 6.4, 3.6, -0.5, g, { emissive: 0xffc54a, ei: 1, plain: true })
  win.rotation.z = Math.PI / 2
  const wring = mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.16, 20), 0x7a4a2c, 6.44, 3.6, -0.5, g)
  wring.rotation.z = Math.PI / 2
  const win2 = mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.2, 20), 0xffe08a, -2.6, 3.4, 4.9, g, { emissive: 0xffc54a, ei: 1, plain: true })
  win2.rotation.x = Math.PI / 2
  const wring2 = mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.16, 20), 0x7a4a2c, -2.6, 3.4, 4.94, g)
  wring2.rotation.x = Math.PI / 2
  // потолок: доски и балки, вид снизу
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(13.4, 10.4).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ map: ceilingTexture(), side: THREE.DoubleSide }))
  ceil.position.set(0, 5.4, 0)
  ceil.userData.noMerge = true
  g.add(ceil)
  // крыша над потолком — плотная плита (снаружи комната тоже не «дырявая»)
  wall(13.8, 0.3, 10.6, 0x7a4a2c, 0, 5.56, 0)
  // ковёр
  mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.06, 28), 0xe05a8a, 0, 0.03, 0.2, g, { flat: true })
  mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.07, 28), 0xffe9c4, 0, 0.035, 0.2, g, { flat: true })
  mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.08, 28), 0xe05a8a, 0, 0.04, 0.2, g, { flat: true })
  // книжные полки
  const bookCols = [0xe0453a, 0x3a86ff, 0xffd84a, 0x4ad36a, 0xb48cff, 0xff8a3d]
  const r = rng(9)
  for (const [sx, sy] of [[-3.8, 1.6], [-3.8, 3.3], [3.6, 1.6], [3.6, 3.3]] as const) {
    box(3.0, 0.12, 0.8, 0x7a4a2c, sx, sy, -4.55, g)
    let bx = sx - 1.3
    while (bx < sx + 1.3) {
      const w = 0.14 + r() * 0.12
      const h = 0.5 + r() * 0.35
      box(w, h, 0.5, bookCols[Math.floor(r() * bookCols.length)], bx + w / 2, sy + 0.06 + h / 2, -4.55, g, { plain: true })
      bx += w + 0.02
    }
  }
  box(0.12, 3.4, 0.8, 0x7a4a2c, -5.4, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, -2.2, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, 2.0, 2.4, -4.55, g)
  box(0.12, 3.4, 0.8, 0x7a4a2c, 5.2, 2.4, -4.55, g)
  // лестница на второй этаж и антресоль
  for (let i = 0; i < 7; i++) box(1.5, 0.22, 0.7, 0x9a6a44, 4.7, 0.45 + i * 0.45, 3.6 - i * 0.7, g)
  box(3.0, 0.24, 3.2, 0x9a6a44, 5.0, 3.6, -2.7, g)
  box(0.1, 0.9, 3.2, 0x7a4a2c, 3.5, 4.1, -2.7, g)
  // стол и подвесные лампы (шнуры уходят в потолок)
  box(2.0, 0.14, 1.1, 0x7a4a2c, -3.8, 1.0, 2.6, g)
  for (const sx of [-1, 1]) box(0.14, 1.0, 0.14, 0x5b3520, -3.8 + sx * 0.85, 0.5, 2.6, g)
  box(0.3, 0.3, 0.3, 0xff5fa8, -3.6, 1.24, 2.6, g)
  for (const lx of [-3.6, 3.4]) {
    box(0.05, 1.5, 0.05, 0x3a2a60, lx, 4.65, 0.2, g)
    box(0.46, 0.46, 0.46, 0xfff0a0, lx, 3.9, 0.2, g, { emissive: 0xffe070, ei: 1.3, plain: true })
  }
  // сова-часы
  const clock = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 18), 0xfff6e0, 0, 4.2, -4.9, g, { plain: true })
  clock.rotation.x = Math.PI / 2
  box(0.06, 0.4, 0.04, 0x2a1608, 0, 4.3, -4.8, g, { plain: true })
  box(0.3, 0.06, 0.04, 0x2a1608, 0.12, 4.2, -4.8, g, { plain: true })

  // ---------- торт: висит в воздухе и вращается ----------
  const cake = new THREE.Group()
  cake.userData.noMerge = true
  const tier = (rad: number, h: number, y: number, col: number, drip = 0x6b3a26) => {
    mesh(new THREE.CylinderGeometry(rad, rad, h, 24), col, 0, y, 0, cake, { flat: true, emissive: col, ei: 0.12 })
    mesh(new THREE.CylinderGeometry(rad + 0.03, rad + 0.03, h * 0.28, 24), drip, 0, y + h * 0.36, 0, cake, { flat: true })
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2
      mesh(new THREE.SphereGeometry(0.11, 6, 4), 0xffffff, Math.cos(a) * rad, y + h / 2, Math.sin(a) * rad, cake, { plain: true })
    }
  }
  tier(1.15, 0.6, 0, 0xffc2dc)
  tier(0.82, 0.55, 0.58, 0xfff2c4, 0xff8fc0)
  tier(0.5, 0.5, 1.1, 0xff8fc0, 0xffffff)
  mesh(new THREE.SphereGeometry(0.16, 8, 6), 0xe0212e, 0, 1.5, 0, cake, { emissive: 0xff2030, ei: 0.3 })
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2
    box(0.07, 0.34, 0.07, 0xffffff, Math.cos(a) * 0.3, 1.5, Math.sin(a) * 0.3, cake)
    mesh(new THREE.ConeGeometry(0.06, 0.16, 5), 0xffc400, Math.cos(a) * 0.3, 1.76, Math.sin(a) * 0.3, cake, { emissive: 0xffa000, ei: 1.5, plain: true })
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd6ee, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }))
  halo.scale.set(5.2, 5.2, 1)
  halo.position.y = 0.6
  cake.add(halo)
  // торт живёт в мировых координатах (рядом с комнатой), поэтому не вложен в группу интерьера
  cake.position.copy(IC).add(new THREE.Vector3(0, 2.5, 0))
  cake.visible = false
  return { group: g, cake }
}


// ---------------------------------------------------------------- мир
export function buildTrail(): World {
  const group = new THREE.Group()
  const colliders: Collider[] = []
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = []
  const rand = rng(4242)
  const W = trailAt
  const th = trailHeading
  let camFlip = false
  /** невидимая стена у края обрыва: после того как торт взят, с лужайки нельзя спрыгнуть вниз */
  let cliffWall = false
  // дом и деревья на опушке становятся прозрачными, когда оказываются между камерой и героем
  const fader = new OccluderFader()
  /** круглые зоны, где лес не растёт (платформы, остров, уступ) */
  const blockers: Blocker[] = []
  const pj: Proj = { s: 0, lat: 0, d: 0 }

  group.add(buildTerrainMesh(updaters))

  // ---------------- озеро (то же, что на первом уровне) ----------------
  const seaTex = dataTexture(70)
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x38d0ff, map: seaTex, emissive: 0x0a6fa8, emissiveIntensity: 0.8, transparent: true, opacity: 0.92 }),
  )
  sea.position.y = TRAIL_WATER_Y
  sea.receiveShadow = true
  group.add(sea)
  updaters.push((t, _dt, f) => {
    seaTex.offset.set(t * 0.004, t * 0.02)
    sea.position.x = f.x
    sea.position.z = f.z
    seaTex.offset.x += f.x / (1400 / 70)
    seaTex.offset.y -= f.z / (1400 / 70)
  })

  // ---------------- небо ----------------
  const topCol = new THREE.Color(0x4f86ff)
  const threatCol = new THREE.Color(0x5a2a9a)
  const skyUniforms = {
    top: { value: new THREE.Color(0x4f86ff) },
    mid: { value: new THREE.Color(0x9fdcff) },
    bot: { value: new THREE.Color(0xe3d6ff) },
  }
  const midCol = new THREE.Color(0x9fdcff)
  const midThreat = new THREE.Color(0xc79aff)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
        void main(){ float h = clamp(vP.y,-0.3,1.0);
          vec3 c = mix(bot, mid, smoothstep(0.0,0.3,h));
          c = mix(c, top, smoothstep(0.25,0.95,h));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -10
  group.add(sky)
  const sun = new THREE.Mesh(new THREE.CircleGeometry(30, 32), new THREE.MeshBasicMaterial({ color: 0xfff6c2, fog: false, depthWrite: false }))
  sun.position.set(-150, 200, -520)
  sun.lookAt(0, 0, 0)
  group.add(sun)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a8, fog: false, transparent: true, opacity: 0.55, depthWrite: false }))
  halo.scale.set(260, 260, 1)
  halo.position.copy(sun.position)
  group.add(halo)

  // облака, дальние ряды гор со снежными шапками
  buildClouds(group, updaters, rand)
  group.add(buildMountains(rand))

  // ---------------- указатели ----------------
  const makeSign = (text: string, s: number, lat: number, rotY: number, tint = '#7dffd6') => {
    const g = new THREE.Group()
    const p = W(s, lat)
    g.position.set(p.x, trailTerrain(p.x, p.z), p.z)
    const rot = rotY - th(s)
    g.rotation.y = rot
    for (const sx of [-1, 1]) box(0.2, 2.35, 0.2, 0x7a4a2c, sx * 1.2, 1.17, -0.2, g)
    box(3.2, 1.12, 0.14, 0x4a2a14, 0, 2.1, 0, g)
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.96, 0.983), new THREE.MeshBasicMaterial({ map: woodSignTexture(text, 512, 170, 66, tint) }))
    pl.position.set(0, 2.1, 0.085)
    g.add(pl)
    group.add(g)
    for (const sx of [-1, 1]) {
      const lx = sx * 1.2
      const lz = -0.2
      colliders.push({ type: 'cyl', x: p.x + lx * Math.cos(rot) + lz * Math.sin(rot), z: p.z - lx * Math.sin(rot) + lz * Math.cos(rot), r: 0.22, top: 1000, solid: true })
    }
  }
  makeSign('К ДОМУ ФИЛИНА ➜', 14, 4.0, -0.15, '#ffe9a8')
  makeSign('ОСТОРОЖНО: ВОДА!', 55, -4.3, 0.15, '#ffb0a0')

  // бревна на тропе
  for (const s of [22, 46]) {
    const p = W(s, 0)
    const gy = trailTerrain(p.x, p.z)
    const rot = -th(s)
    const lg = new THREE.Group()
    lg.position.set(p.x, gy, p.z)
    lg.rotation.y = rot
    group.add(lg)
    const log = mesh(new THREE.CylinderGeometry(0.5, 0.5, 6.6, 9), 0x8a5a36, 0, 0.4, 0, lg, { flat: true })
    log.rotation.z = Math.PI / 2
    for (const sx of [-1, 1]) {
      const cap = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 9), 0xe8c88a, sx * 3.3, 0.4, 0, lg, { flat: true })
      cap.rotation.z = Math.PI / 2
    }
    const c: Collider = { type: 'box', x: p.x, z: p.z, hw: 3.3, hd: 0.5, top: gy + 0.9, solid: true }
    if (Math.abs(rot) > 1e-3) c.rot = rot
    colliders.push(c)
  }

  // ---------------- скальные платформы ----------------
  // вид — кусок скалы (мшистая шапка + слоистая порода), а хождение — по плоской верхушке; коробка повёрнута по курсу тропы
  const platSpots: { x: number; y: number; z: number }[] = []
  const block = (o: { s: number; lat: number; w: number; d?: number; top: number; down?: number; thin?: boolean }) => {
    const d = o.d ?? o.w
    const down = o.down ?? 1.6
    const p = W(o.s, o.lat)
    const rot = -th(o.s)
    const g = buildRockBody(rand, { w: o.w, d, down })
    g.position.set(p.x, o.top, p.z)
    g.rotation.y = rot
    group.add(g)
    if (down > 4 && o.thin !== false) platSpots.push({ x: p.x, y: o.top + 1.9, z: p.z })
    const c: Collider = { type: 'box', x: p.x, z: p.z, hw: o.w / 2 + 0.05, hd: d / 2 + 0.05, top: o.top, solid: true }
    if (Math.abs(rot) > 1e-3) c.rot = rot
    if (o.thin !== false && down < 4) c.bottom = o.top - 1.4
    colliders.push(c)
    blockers.push({ x: p.x, z: p.z, r: Math.hypot(o.w, d) / 2 + 0.4 })
    return { g, c }
  }

  // --- часть 1: платформы над озером
  block({ s: 67.5, lat: 0, w: 4.4, top: 0, down: 7 })
  block({ s: 75, lat: -1.6, w: 3.8, top: 0, down: 7 })
  // единственная движущаяся платформа
  const MV = { s: 83, amp: 3.3, w: 3.8 }
  const mv = block({ s: MV.s, lat: 0, w: MV.w, top: 0, down: 1.6 })
  mv.g.userData.noMerge = true
  mv.c.carry = { dx: 0, dz: 0 }
  // направляющие «рельсы» поперёк озера
  {
    const p = W(MV.s, 0)
    const rg = new THREE.Group()
    rg.position.set(p.x, 0, p.z)
    rg.rotation.y = -th(MV.s)
    group.add(rg)
    box(MV.amp * 2 + MV.w + 1.4, 0.16, 0.3, 0x3a4a8a, 0, -1.2, 0, rg, { emissive: 0x59e0ff, ei: 0.3 })
    for (const sx of [-1, 1]) box(0.5, 1.4, 0.5, 0x3a4a8a, sx * (MV.amp + MV.w / 2 + 0.7), -0.6, 0, rg)
  }
  block({ s: 91.5, lat: 1.6, w: 3.8, top: 0, down: 7 })
  // остров с грибом
  const sprs = new MushroomSprings()
  const ISL_S = 100
  {
    const p = W(ISL_S, 0)
    const g = new THREE.Group()
    g.position.set(p.x, 0, p.z)
    g.add(buildRockBody(rand, { w: 7.2, down: 9, round: true, end: 0.4 }))
    group.add(g)
    colliders.push({ type: 'cyl', x: p.x, z: p.z, r: 3.6, top: 0, solid: true })
    blockers.push({ x: p.x, z: p.z, r: 4.6 })
    const m = spawnMushroom(group, colliders, p.x, 0, p.z)
    sprs.add(m.c, m.g)
  }
  // --- уступ с чекпоинтом
  const LEDGE = { s0: 106.2, s1: 118.5 }
  block({ s: (LEDGE.s0 + LEDGE.s1) / 2, lat: 0, w: 13, d: LEDGE.s1 - LEDGE.s0, top: 5, down: 11, thin: false })
  // --- подъём по платформам: над озером, потом над кронами леса
  const CLIMB_RAW: { s: number; lat: number; w: number; top: number }[] = [
    { s: 123.5, lat: -1.0, w: 4.0, top: 6.5 },
    { s: 130, lat: 1.0, w: 4.0, top: 8.0 },
    { s: 136.5, lat: 1.8, w: 3.8, top: 9.5 },
    { s: 143, lat: -0.8, w: 3.8, top: 11.0 },
    { s: 149.5, lat: 1.2, w: 3.6, top: 12.5 },
    { s: 156, lat: -0.8, w: 3.6, top: 14.0 },
    { s: 162.5, lat: -1.6, w: 3.6, top: 15.5 },
    { s: 169, lat: 0.6, w: 3.8, top: 17.0 },
    { s: 175.5, lat: -0.8, w: 3.8, top: 18.5 },
  ]
  const CLIMB = CLIMB_RAW
  for (const c of CLIMB) block({ ...c, down: c.top + (c.s < 150 ? 7 : 2.5) })
  // площадка с грибом
  const MP = { s: 184, top: 20, w: 7 }
  block({ s: MP.s, lat: 0, w: MP.w, top: MP.top, down: 22, thin: false })
  {
    const p = W(MP.s, 0)
    const m = spawnMushroom(group, colliders, p.x, MP.top, p.z)
    sprs.add(m.c, m.g)
  }
  // --- опушка на вершине: поверхность рисует рельеф (гора с лесом), здесь — только коллайдер
  {
    const len = GLADE_S1 - GLADE_S0
    const sc = (GLADE_S0 + GLADE_S1) / 2
    const p = W(sc, 0)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 9.5, hd: len / 2, top: GLADE_Y, solid: true })
    // тропинка из плиток, палисадник, деревья и прочие украшения — в trailDecor.ts
  }

  // ---------------- чекпоинты-роутеры ----------------
  const routers = new Map<number, ReturnType<typeof buildRouter>>()
  const addRouter = (i: number, s: number, lat: number, y: number) => {
    const r = buildRouter()
    const p = W(s, lat)
    const rot = -0.3 - th(s)
    r.g.position.set(p.x, y, p.z)
    r.g.rotation.y = rot
    group.add(r.g)
    routers.set(i, r)
    colliders.push({ type: 'box', x: p.x, z: p.z, hw: 1.1, hd: 0.7, rot, top: 1000, solid: true })
    updaters.push((t) => r.update(t))
  }
  const gy = (p: { x: number; z: number }) => trailTerrain(p.x, p.z)
  {
    const p = W(52, 3.9)
    addRouter(1, 52, 3.9, gy(p))
  }
  addRouter(2, 108, 3.6, 5)
  addRouter(3, 181.6, -2.6, MP.top)

  // ---------------- компьютеры ----------------
  // старт: слева от тропы, экран повёрнут к тропе (тропа в начале идёт строго вперёд)
  const sp0 = W(S_SPAWN, 0)
  const startComp = buildComputer({ title: 'ТРОПА ФИЛИНА', sign: null, sub: '', beam: 0.5 })
  startComp.g.position.set(sp0.x - 3.6, gy({ x: sp0.x - 3.6, z: sp0.z }), sp0.z)
  startComp.g.rotation.y = Math.PI / 2
  group.add(startComp.g)
  const startPad = new THREE.Vector3(sp0.x - 0.9, gy({ x: sp0.x - 0.9, z: sp0.z }), sp0.z)
  updaters.push((t, dt, f) => startComp.update(t, dt, Math.hypot(f.x - startPad.x, f.z - startPad.z) < 45))
  colliders.push({ type: 'box', x: sp0.x - 3.6, z: sp0.z, hw: 0.85, hd: 1.7, top: 1000, solid: true })
  colliders.push({ type: 'box', x: sp0.x - 3.6, z: sp0.z + 2.2, hw: 0.56, hd: 0.42, top: 1000, solid: true })

  // конец: появляется после мини-вирусов, рядом с домом
  const endComp = buildComputer({ title: 'ДЕРЕВНЯ', sign: 'В ДЕРЕВНЮ ➜', sub: '▶ ДОМОЙ', beam: 1 })
  const endBase = W(COMP_S, COMP_X)
  endComp.g.position.set(endBase.x, GLADE_Y, endBase.z)
  endComp.g.rotation.y = Math.PI // экраном к бегущему от дома герою
  endComp.g.visible = false
  group.add(endComp.g)
  const endPad = new THREE.Vector3(endBase.x, GLADE_Y, endBase.z - endComp.padOffset)
  let endAppear = -1
  let endOn = false
  const endColliders: Collider[] = [
    { type: 'box', x: endBase.x, z: endBase.z, hw: 1.7, hd: 0.85, top: -1000, solid: false },
    { type: 'box', x: endBase.x - 2.2, z: endBase.z, hw: 0.42, hd: 0.56, top: -1000, solid: false },
  ]
  colliders.push(...endColliders)
  let nowT = 0
  updaters.push((t, dt, f) => {
    if (!endOn) return
    endComp.update(t, dt, Math.hypot(f.x - endPad.x, f.z - endPad.z) < 60)
    if (endAppear >= 0) {
      const u = clamp((t - endAppear) / 0.9, 0, 1)
      const k = u < 1 ? 1 - Math.pow(1 - u, 3) + Math.sin(u * Math.PI) * 0.12 : 1
      endComp.g.scale.setScalar(Math.max(0.01, k))
      if (u >= 1) endAppear = -1
    }
  })

  // ---------------- дом Филина ----------------
  const hp = W(HOUSE_S, HOUSE_X)
  const house = buildOwlHouse()
  house.position.set(hp.x, GLADE_Y, hp.z)
  group.add(house)
  const houseDoor = house.userData.door as THREE.Group
  const houseBox = { x: hp.x, z: hp.z, hw: 4.2, hd: 3.7 }
  colliders.push({ type: 'box', x: hp.x, z: hp.z, hw: 4.2, hd: 3.7, top: 1000, solid: true })
  buildGladeDecor({ group, colliders, updaters, fader, rand, y: GLADE_Y, s0: GLADE_S0, house, hx: hp.x, hz: hp.z })
  // дом — прозрачная преграда: если он между камерой и героем (или камера внутри), плавно «растворяется»
  fader.add(house, { kind: 'box', x: hp.x, z: hp.z + 0.5, hw: 4.5, hd: 4.4, bottom: GLADE_Y, top: GLADE_Y + 12 }, 0.12)
  // тропинка к двери и указатель
  const doorFront = { x: hp.x, z: hp.z + 3.6 }

  // ---------------- интерьер и вирус в небе ----------------
  const interior = buildInterior()
  group.add(interior.group, interior.cake)
  let interiorOn = false
  let cakeAvail = true
  const giant = buildGiantVirus()
  giant.group.rotation.y = Math.PI
  const giantBase = new THREE.Vector3(-115, GLADE_Y + 52, 70)
  giant.group.position.copy(giantBase)
  group.add(giant.group)
  updaters.push((t) => {
    if (giant.group.visible) giant.update(t)
  })

  // ---------------- движущаяся платформа (ходит поперёк тропы) ----------------
  const mvBase = W(MV.s, 0)
  const mvR = { x: Math.cos(th(MV.s)), z: Math.sin(th(MV.s)) }
  const tick = (t: number) => {
    const k = Math.sin(t * 1.15) * MV.amp
    const nx = mvBase.x + mvR.x * k
    const nz = mvBase.z + mvR.z * k
    mv.c.carry!.dx = nx - mv.c.x
    mv.c.carry!.dz = nz - mv.c.z
    mv.c.x = nx
    mv.c.z = nz
    mv.g.position.x = nx
    mv.g.position.z = nz
  }
  tick(0)
  mv.c.carry!.dx = 0
  mv.c.carry!.dz = 0

  updaters.push((_t, dt) => sprs.update(dt))

  // ---------------- пакеты ----------------
  const bits: THREE.Vector3[] = []
  const addBit = (s: number, lat: number, y: number) => {
    const p = W(s, lat)
    bits.push(new THREE.Vector3(p.x, y, p.z))
  }
  for (let s = 2; s < 60; s += 4.2) for (let i = 0; i < 3; i++) addBit(s + i * 1.4, Math.sin(s * 0.3 + i) * 1.6, 1.1)
  for (const l of [22, 46]) [1.1, 2.0, 2.6, 2.0, 1.1].forEach((h, i) => addBit(l + 3.2 - i * 1.6, 0, h))
  addBit(67.5, 0, 1.3)
  addBit(71.2, -0.8, 2.6)
  addBit(75, -1.6, 1.3)
  addBit(79, 0, 2.6)
  addBit(83, 0, 1.3)
  addBit(87.5, 1, 2.6)
  addBit(91.5, 1.6, 1.3)
  addBit(95.9, 0.8, 2.8)
  for (let i = 0; i < 3; i++) addBit(98 + i * 2.2, 0, 7.2 - i * 0.2 + (i === 1 ? 1 : 0))
  for (let s = 109; s < 119; s += 3) addBit(s, s % 2 ? 1.5 : -1.5, 6.1)
  CLIMB.forEach((c, i) => {
    addBit(c.s, c.lat, c.top + 1.2)
    const n = CLIMB[i + 1]
    if (n) addBit((c.s + n.s) / 2, (c.lat + n.lat) / 2, (c.top + n.top) / 2 + 2.3)
  })
  for (let i = 0; i < 3; i++) addBit(185.5 + i * 2.2, 0, 27.5 + (i === 1 ? 1 : 0))
  for (let s = GLADE_S0 + 4; s < HOUSE_S - 8; s += 4.2) addBit(s, Math.sin(s * 0.2) * 0.5, GLADE_Y + 1.1)
  const packets = new PacketField(thinPackets(bits), 0, trailTerrain)
  group.add(packets.group)
  updaters.push((t, dt) => packets.update(t, dt))

  // ---------------- парящие островки, пыльца, бабочки, лес ----------------
  const scen: ScenCtx = { group, updaters, rand, terrain: trailTerrain }
  {
    const isl: { x: number; y: number; z: number; w: number }[] = []
    const addIsl = (s: number, lat: number, y: number, w: number) => {
      const p = W(s, lat)
      isl.push({ x: p.x, y, z: p.z, w })
    }
    addIsl(77, -19, 5, 4.4)
    addIsl(89, 21, 8, 5.2)
    addIsl(102, -25, 3.5, 6.0)
    addIsl(114, 22, 9.5, 4.0)
    addIsl(126, -21, 8, 4.8)
    for (let i = 0; i < 8; i++) {
      const s = 131 + i * 6.6
      addIsl(s, (i % 2 ? 1 : -1) * (15 + ((i * 5) % 8)), 8.5 + i * 1.5 + ((i * 7) % 5) - 2, 3.2 + ((i * 3) % 4) * 0.6)
    }
    addIsl(100, 46, 13, 9)
    addIsl(150, -40, 17, 10)
    addIsl(58, -34, 10, 8)
    buildIslets(scen, isl)
  }
  buildPollen(scen, 120)
  {
    const fly: { x: number; y: number; z: number }[] = []
    for (const s of [8, 20, 34, 50]) {
      const p = W(s, s % 16 === 4 ? 2.6 : -2.6)
      fly.push({ x: p.x, y: 1.7, z: p.z })
    }
    const shore = W(60, 3)
    fly.push({ x: shore.x, y: 1.6, z: shore.z })
    for (const sp of platSpots) fly.push(sp)
    for (const s of [205, 226, 244]) fly.push({ x: s % 2 ? 4.5 : -5, y: GLADE_Y + 1.7, z: -s })
    buildButterflies(scen, fly)
  }
  plantTrail(group, updaters, rand, trailBounds(), blockers, startPad)
  // река берёт начало на самом краю карты, тянется по всей лужайке мимо домика и падает с обрыва горы водопадом
  buildRiver(scen)

  // ---------------- обновление ----------------
  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    nowT = t
    for (const u of updaters) u(t, dt, focus)
  }
  const clampPlayer = (p: THREE.Vector3, v: THREE.Vector3) => {
    const q = trailProject(p.x, p.z, pj)
    const s = q.s
    const lat = q.lat
    const b = s < CORR_END - 2 ? 6.6 : 9.2
    let ns = s
    let nl = lat
    if (lat > b) nl = b
    else if (lat < -b) nl = -b
    const sMin = cliffWall ? CLIFF_WALL_S : S_MIN
    if (s < sMin) ns = sMin
    else if (s > TRAIL_END) ns = TRAIL_END
    if (ns === s && nl === lat) return
    const o = trailPose(ns)
    const rx = Math.cos(o.th)
    const rz = Math.sin(o.th)
    const fx = Math.sin(o.th)
    const fz = -Math.cos(o.th)
    const np = W(ns, nl)
    p.x = np.x
    p.z = np.z
    if (nl !== lat) {
      const sg = Math.sign(lat)
      const vo = (v.x * rx + v.z * rz) * sg
      if (vo > 0) {
        v.x -= rx * sg * vo
        v.z -= rz * sg * vo
      }
    }
    if (ns !== s) {
      const sg = s < sMin ? -1 : 1
      const vf = (v.x * fx + v.z * fz) * sg
      if (vf > 0) {
        v.x -= fx * sg * vf
        v.z -= fz * sg * vf
      }
    }
  }

  const face = (s: number) => Math.PI - th(s)
  const spawnAt = (s: number, lat: number, y?: number) => {
    const p = W(s, lat)
    return { x: p.x, y: y ?? gy(p) + 0.02, z: p.z, facing: face(s) }
  }
  const spawns = [
    { x: startPad.x, y: startPad.y + 0.02, z: startPad.z, facing: Math.PI },
    spawnAt(58, 0),
    spawnAt(110, 0, 5),
    spawnAt(181.5, 2.6, MP.top),
    { x: doorFront.x, y: GLADE_Y, z: doorFront.z + 8.6, facing: 0 },
  ]
  const homes = [new THREE.Vector3(-1.2, GLADE_Y, -233), new THREE.Vector3(3.8, GLADE_Y, -227), new THREE.Vector3(-5.8, GLADE_Y, -225)]

  const trail: TrailApi = {
    spawns,
    cpCheck: (p) => {
      const s = trailProject(p.x, p.z, pj).s
      if (s > 180 && p.y > MP.top - 1) return 3
      if (s > 104 && p.y > 4) return 2
      if (s > 54 && p.y > -1 && p.y < 2) return 1
      return 0
    },
    quakeAt: (p) => {
      const s = trailProject(p.x, p.z, pj).s
      return s > 110 && s < 117.5 && p.y > 4 && p.y < 7
    },
    dirAt: (p) => {
      const s = trailProject(p.x, p.z, pj).s
      return { x: Math.sin(th(s)), z: -Math.cos(th(s)) }
    },
    house: {
      x: hp.x,
      z: hp.z,
      y: GLADE_Y,
      near: (p) => p.y > GLADE_Y - 1 && Math.hypot(p.x - doorFront.x, p.z - (doorFront.z + 0.6)) < 2.8,
      doorStand: { x: doorFront.x, z: doorFront.z + 0.15 },
      exit: { x: doorFront.x, z: doorFront.z + 0.8 },
      start: { x: doorFront.x, z: doorFront.z + 8.6 },
      setDoor: (v) => {
        houseDoor.rotation.y = -v * 1.8
      },
      setSolid: (on) => fader.lock(house, on),
      box: houseBox,
    },
    interior: {
      show: (on) => {
        interiorOn = on
        interior.group.visible = on
        interior.cake.visible = on && cakeAvail
      },
      enter: IC.clone().add(new THREE.Vector3(-5.2, 0, 0.4)),
      stand: IC.clone().add(new THREE.Vector3(-1.3, 0, 1.0)),
      cake: IC.clone().add(new THREE.Vector3(0, 2.5, 0)),
      setCake: (v) => {
        cakeAvail = v
        interior.cake.visible = interiorOn && v
      },
      cakeGroup: interior.cake,
      at: (x, y, z) => IC.clone().add(new THREE.Vector3(x, y, z)),
    },
    giant: {
      show: (on) => {
        giant.group.visible = on
      },
      base: giantBase,
      group: giant.group,
    },
    endComputer: {
      show: (on, t) => {
        endOn = on
        endComp.g.visible = on
        for (const c of endColliders) {
          c.solid = on
          c.top = on ? 1000 : -1000
        }
        if (on) {
          endAppear = t
          endComp.g.scale.setScalar(0.01)
        }
      },
      pad: endPad,
    },
    arena: { l0: -8.6, l1: 8.6, s0: 210, s1: 271, avoid: houseBox },
    virusHomes: homes,
    setCamFlip: (on) => {
      camFlip = on
    },
    setCliffWall: (on) => {
      cliffWall = on
    },
    setThreat: (k) => {
      skyUniforms.top.value.copy(topCol).lerp(threatCol, k)
      skyUniforms.mid.value.copy(midCol).lerp(midThreat, k)
    },
  }

  return {
    id: 'trail',
    name: 'Тропа Филина',
    group,
    sky,
    colliders,
    update,
    terrain: trailTerrain,
    clampPlayer,
    waterY: TRAIL_WATER_Y,
    deathY: TRAIL_DEATH_Y,
    freeCam: false,
    // туман гуще к дальним горам: они тают в дымке, но не исчезают
    fog: { color: 0xdbe2ff, near: 90, far: 480 },
    // камера не «подъезжает» к герою из-за дома — дом сам становится прозрачным (см. fader)
    camBlockers: [],
    fader,
    spawnPoint: (i) => {
      const s = spawns[Math.min(i, spawns.length - 1)]
      return { x: s.x, z: s.z, facing: s.facing, y: s.y }
    },
    computerPos: endPad,
    setComputerOn: (on) => {
      endComp.setOn(on)
      startComp.setOn(false)
    },
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: (i) => routers.get(i)?.setActive(true, nowT),
    resetCheckpoints: () => routers.forEach((r) => r.setActive(false, nowT)),
    smashCrates: () => [],
    onEnter: () => {
      packets.reset()
      routers.forEach((r) => r.setActive(false, nowT))
      fader.reset()
    },
    // камера смотрит вдоль тропы и поворачивается вместе с ней (чуть забегая вперёд)
    camYawAt: (s, x, z) => (camFlip ? Math.PI : -th((x !== undefined && z !== undefined ? trailProject(x, z, pj).s : s) + 2)),
    progress: trailProgress,
    mergeChunk: 30,
    tick,
    onBounce: (c, power, px, pz) => sprs.kick(c, power, px, pz),
    trail,
  }
}

