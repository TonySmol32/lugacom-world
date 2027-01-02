import * as THREE from 'three'
import { box, mesh, rng } from './materials'
import { PacketField, glowTexture } from './packets'
import { buildComputer, canvasTexture, dataTexture, woodSignTexture, type Collider, type World } from './level'

// =====================================================================================
//  ЗЕЛЁНАЯ СЕТЬ — ГЛОБАЛЬНАЯ ЛОКАЦИЯ
//
//  Сюда Лугаком попадает через компьютер на ярмарке: «Выбор мира» → «Зелёная сеть»
//  (см. ui/WorldSelect.tsx, game/worlds.ts и Game.chooseWorld).
//
//  ┌──────────────────────────────────────────────────────────────────────────────┐
//  │  TODO: ПЕРВЫЙ БОЛЬШОЙ УРОВЕНЬ                                                │
//  │                                                                              │
//  │  Зелёная сеть — это «глобальная локация» (общая карта мира), а за ВРАТАМИ на │
//  │  севере (GATE ниже) будет ПЕРВЫЙ БОЛЬШОЙ УРОВЕНЬ игры: поиск следов вирусов,  │
//  │  зацепки, по которым можно выйти на мегавирус и спасти жителей ярмарки.      │
//  │                                                                              │
//  │  Сейчас это ЗАГЛУШКА: небольшая площадка с компьютером (вернуться на ярмарку)│
//  │  и вратами с табличкой «скоро». Когда будет готов большой уровень — заменить │
//  │  этот мир (или вырастить его из этого) и убрать табличку.                    │
//  └──────────────────────────────────────────────────────────────────────────────┘
// =====================================================================================

/** радиус площадки-заглушки */
const R = 62
/** компьютер-телепорт «назад на ярмарку» и площадка перед ним */
// (стол стоит сбоку от площадки, экраном к ней: камера за спиной героя ничем не загорожена)
const PAD = { x: 0, z: 27.3 }
const COMP = { x: PAD.x + 2.7, z: PAD.z, rot: -Math.PI / 2 }
/** врата первого большого уровня (TODO: здесь начинается первый большой уровень) */
export const GREEN_GATE = { x: 0, z: -46 }

/** схема платы: тёмно-зелёное поле, светящиеся дорожки, узлы и дорога к вратам */
function boardTexture(): THREE.CanvasTexture {
  const S = 1024
  const wx = (x: number) => ((x / R + 1) / 2) * S
  const wz = (z: number) => ((z / R + 1) / 2) * S
  return canvasTexture(S, S, (g) => {
    const bg = g.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2)
    bg.addColorStop(0, '#12533a')
    bg.addColorStop(1, '#0a2f27')
    g.fillStyle = bg
    g.fillRect(0, 0, S, S)
    // мелкая сетка
    g.strokeStyle = 'rgba(120,255,190,0.09)'
    g.lineWidth = 1
    for (let i = 0; i <= S; i += 16) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i, S)
      g.moveTo(0, i)
      g.lineTo(S, i)
      g.stroke()
    }
    const r = rng(11)
    // дорожки схемы: ломаные под прямыми углами
    g.lineCap = 'round'
    g.lineJoin = 'round'
    const trace = (pts: [number, number][], w: number, col: string) => {
      g.strokeStyle = col
      g.lineWidth = w
      g.beginPath()
      pts.forEach(([x, z], i) => (i ? g.lineTo(wx(x), wz(z)) : g.moveTo(wx(x), wz(z))))
      g.stroke()
    }
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2
      const d0 = 8 + r() * 44
      let x = Math.cos(a) * d0
      let z = Math.sin(a) * d0
      const pts: [number, number][] = [[x, z]]
      const n = 2 + Math.floor(r() * 3)
      for (let k = 0; k < n; k++) {
        const len = 5 + r() * 14
        if (k % 2 === 0) x += (r() > 0.5 ? 1 : -1) * len
        else z += (r() > 0.5 ? 1 : -1) * len
        pts.push([x, z])
      }
      trace(pts, 9, 'rgba(60,255,160,0.18)')
      trace(pts, 3.2, 'rgba(120,255,190,0.85)')
      const [ex, ez] = pts[pts.length - 1]
      g.fillStyle = '#0a2f27'
      g.strokeStyle = 'rgba(160,255,210,0.95)'
      g.lineWidth = 3
      g.beginPath()
      g.arc(wx(ex), wz(ez), 7, 0, Math.PI * 2)
      g.fill()
      g.stroke()
    }
    // кольца вокруг площадки с компьютером и в центре
    for (const [cx, cz, rr] of [[0, 0, 13], [0, 0, 30], [PAD.x, PAD.z, 6]] as const) {
      g.strokeStyle = 'rgba(160,255,210,0.55)'
      g.lineWidth = 4
      g.setLineDash([18, 12])
      g.beginPath()
      g.arc(wx(cx), wz(cz), (rr / R) * (S / 2), 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
    }
    // главная дорога: от компьютера к вратам первого большого уровня
    const rw = (S / 2 / R) * 5.2
    g.strokeStyle = 'rgba(40,220,130,0.22)'
    g.lineWidth = rw * 1.6
    g.beginPath()
    g.moveTo(wx(0), wz(PAD.z - 3))
    g.lineTo(wx(0), wz(GREEN_GATE.z + 4))
    g.stroke()
    g.strokeStyle = 'rgba(16,80,56,0.95)'
    g.lineWidth = rw
    g.beginPath()
    g.moveTo(wx(0), wz(PAD.z - 3))
    g.lineTo(wx(0), wz(GREEN_GATE.z + 4))
    g.stroke()
    g.strokeStyle = 'rgba(170,255,210,0.9)'
    g.lineWidth = 3
    g.setLineDash([22, 22])
    g.beginPath()
    g.moveTo(wx(0), wz(PAD.z - 3))
    g.lineTo(wx(0), wz(GREEN_GATE.z + 4))
    g.stroke()
    g.setLineDash([])
    for (const sx of [-1, 1]) {
      g.strokeStyle = 'rgba(120,255,190,0.95)'
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(wx(sx * 2.6), wz(PAD.z - 3))
      g.lineTo(wx(sx * 2.6), wz(GREEN_GATE.z + 4))
      g.stroke()
    }
    // обод площадки
    g.strokeStyle = 'rgba(150,255,200,0.9)'
    g.lineWidth = 10
    g.beginPath()
    g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2)
    g.stroke()
  })
}

/** вихрь в проёме врат */
function portalTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 6, 128, 128, 126)
    gr.addColorStop(0, 'rgba(230,255,240,0.95)')
    gr.addColorStop(0.5, 'rgba(90,255,170,0.55)')
    gr.addColorStop(1, 'rgba(20,160,90,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, 256, 256)
    g.translate(128, 128)
    g.lineCap = 'round'
    for (let i = 0; i < 5; i++) {
      g.rotate((Math.PI * 2) / 5)
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.85)' : 'rgba(120,255,190,0.9)'
      g.lineWidth = 7
      g.beginPath()
      g.arc(0, 0, 40 + i * 14, 0, Math.PI * 1.15)
      g.stroke()
    }
  })
}

export function buildGreenNet(): World {
  const group = new THREE.Group()
  const colliders: Collider[] = []
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = []
  const rand = rng(77)
  const ground = () => 0

  // ---------------- небо ----------------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x0a7a63) },
        mid: { value: new THREE.Color(0x52e0a0) },
        bot: { value: new THREE.Color(0xd9ffe9) },
      },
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

  // ---------------- «море данных» вокруг площадки ----------------
  const seaTex = dataTexture(70)
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x3ce8a0, map: seaTex, emissive: 0x0a8a55, emissiveIntensity: 0.8, transparent: true, opacity: 0.92 }),
  )
  sea.position.y = -7
  sea.receiveShadow = true
  group.add(sea)
  updaters.push((t, _dt, f) => {
    seaTex.offset.set(t * 0.004 + f.x / (1400 / 70), t * 0.02 - f.z / (1400 / 70))
    sea.position.x = f.x
    sea.position.z = f.z
  })

  // ---------------- площадка-плата ----------------
  const floorTex = boardTexture()
  floorTex.anisotropy = 8
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(R, 72).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xffffff, map: floorTex, emissive: 0xffffff, emissiveMap: floorTex, emissiveIntensity: 0.6 }),
  )
  floor.receiveShadow = true
  group.add(floor)
  // боковая стенка «плиты», чтобы она не была бумажной
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.86, 6, 72, 1, true), new THREE.MeshLambertMaterial({ color: 0x0f5a3f, emissive: 0x0a6a44, emissiveIntensity: 0.7, side: THREE.DoubleSide }))
  rim.position.y = -3
  group.add(rim)

  // ---------------- компьютер: назад на ярмарку ----------------
  const comp = buildComputer({ title: 'ЗЕЛЁНАЯ СЕТЬ', sign: null, sub: '▶ НА ЯРМАРКУ', beam: 0.7 })
  comp.g.position.set(COMP.x, 0, COMP.z)
  comp.g.rotation.y = COMP.rot
  group.add(comp.g)
  colliders.push({ type: 'box', x: COMP.x, z: COMP.z, hw: 1.7, hd: 0.85, rot: COMP.rot, top: 1000, solid: true })
  colliders.push({ type: 'box', x: COMP.x, z: COMP.z + 2.2, hw: 0.45, hd: 0.6, rot: COMP.rot, top: 1000, solid: true })
  updaters.push((t, dt, f) => comp.update(t, dt, Math.hypot(f.x - PAD.x, f.z - PAD.z) < 45))

  // ---------------- табличка у входа ----------------
  {
    const g = new THREE.Group()
    g.position.set(-9, 0, 22)
    g.rotation.y = 0.35
    for (const sx of [-1, 1]) box(0.18, 2.6, 0.18, 0x7a4a2c, sx * 1.5, 1.3, -0.2, g)
    box(4.0, 1.7, 0.14, 0x0a2f27, 0, 2.3, 0, g, { plain: true })
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.5), new THREE.MeshBasicMaterial({ map: woodSignTexture('ЗЕЛЁНАЯ СЕТЬ', 720, 300, 110, '#a6ffce', '#0a4a34'), toneMapped: false }))
    pl.position.set(0, 2.3, 0.085)
    g.add(pl)
    group.add(g)
    colliders.push({ type: 'cyl', x: -9, z: 22, r: 1.2, top: 1000, solid: true })
  }

  // ---------------- ВРАТА: здесь будет ПЕРВЫЙ БОЛЬШОЙ УРОВЕНЬ ----------------
  // TODO: ПЕРВЫЙ БОЛЬШОЙ УРОВЕНЬ — за этими вратами. Пока — просто табличка «скоро».
  {
    const g = new THREE.Group()
    g.position.set(GREEN_GATE.x, 0, GREEN_GATE.z)
    for (const sx of [-1, 1]) {
      box(1.8, 10, 1.8, 0x1d6b4a, sx * 6.2, 5, 0, g)
      box(2.2, 0.6, 2.2, 0x0f3f2d, sx * 6.2, 0.3, 0, g)
      box(0.5, 8.4, 0.5, 0x7dffb8, sx * 6.2, 5.2, 0.95, g, { plain: true, emissive: 0x2fff90, ei: 1 })
      mesh(new THREE.OctahedronGeometry(0.9, 0), 0xa6ffce, sx * 6.2, 11, 0, g, { flat: true, emissive: 0x2fff90, ei: 0.9 })
    }
    box(15, 1.6, 1.8, 0x1d6b4a, 0, 10.2, 0, g)
    box(15.2, 0.3, 2.0, 0x7dffb8, 0, 9.3, 0, g, { plain: true, emissive: 0x2fff90, ei: 1 })
    const board = box(11.2, 1.9, 0.3, 0x0a2f27, 0, 12.6, 0, g, { plain: true })
    board.castShadow = false
    const txt = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 1.6), new THREE.MeshBasicMaterial({ map: woodSignTexture('СКОРО: ПЕРВЫЙ БОЛЬШОЙ УРОВЕНЬ', 1400, 210, 100, '#ffe14a', '#0a4a34'), toneMapped: false }))
    txt.position.set(0, 12.6, 0.17)
    g.add(txt)
    const txtBack = txt.clone()
    txtBack.position.z = -0.17
    txtBack.rotation.y = Math.PI
    g.add(txtBack)
    for (const sx of [-1, 1]) box(0.14, 2.4, 0.14, 0x1d6b4a, sx * 4.6, 11.4, 0, g)
    // вихрь в проёме
    const portal = new THREE.Mesh(
      new THREE.CircleGeometry(4.6, 40),
      new THREE.MeshBasicMaterial({ map: portalTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    )
    portal.position.set(0, 4.7, 0)
    g.add(portal)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x7dffb8, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }))
    halo.scale.set(16, 16, 1)
    halo.position.set(0, 4.8, 0)
    g.add(halo)
    updaters.push((t) => {
      portal.rotation.z = t * 0.7
      halo.material.opacity = 0.4 + 0.15 * Math.sin(t * 2)
    })
    group.add(g)
    // столбы и невидимая «плёнка» в проёме — дальше врат пока пути нет
    for (const sx of [-1, 1]) colliders.push({ type: 'box', x: GREEN_GATE.x + sx * 6.2, z: GREEN_GATE.z, hw: 1.1, hd: 1.1, top: 1000, solid: true })
    colliders.push({ type: 'box', x: GREEN_GATE.x, z: GREEN_GATE.z, hw: 5.4, hd: 0.6, top: 1000, solid: true })
  }

  // ---------------- «деревья данных» по краю площадки ----------------
  const treeSpots: { x: number; z: number }[] = []
  for (let i = 0; i < 70 && treeSpots.length < 30; i++) {
    const a = rand() * Math.PI * 2
    const d = 24 + rand() * (R - 30)
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    if (Math.abs(x) < 7 && z < PAD.z + 6 && z > GREEN_GATE.z - 4) continue // дорога к вратам
    if (Math.hypot(x - PAD.x, z - COMP.z) < 10) continue // компьютер
    if (Math.hypot(x + 9, z - 22) < 5) continue // табличка
    if (Math.hypot(x - GREEN_GATE.x, z - GREEN_GATE.z) < 14) continue // врата
    if (treeSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue
    treeSpots.push({ x, z })
  }
  for (const p of treeSpots) {
    const g = new THREE.Group()
    g.position.set(p.x, 0, p.z)
    const h = 3.2 + rand() * 2
    box(0.8, h, 0.8, 0x1d5a3a, 0, h / 2, 0, g)
    const cols = [0x2fe07a, 0x54f0a0, 0x1fc46a]
    for (let k = 0; k < 3; k++) {
      const s = 2.3 - k * 0.55
      const o = mesh(new THREE.OctahedronGeometry(s, 0), cols[k], 0, h + 0.6 + k * 1.3, 0, g, { flat: true, emissive: 0x139a4c, ei: 0.35 })
      o.rotation.y = rand() * 3
    }
    group.add(g)
    colliders.push({ type: 'cyl', x: p.x, z: p.z, r: 0.75, top: 1000, solid: true })
  }

  // ---------------- потоки данных (световые столбы) ----------------
  const beams: THREE.MeshBasicMaterial[] = []
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3
    const d = 34 + (i % 3) * 9
    const m = new THREE.MeshBasicMaterial({ color: 0x7dffb8, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 40, 16, 1, true), m)
    b.position.set(Math.cos(a) * d, 20, Math.sin(a) * d)
    if (Math.abs(b.position.x) < 8 && b.position.z < PAD.z) b.position.x += 12
    group.add(b)
    beams.push(m)
  }
  updaters.push((t) => beams.forEach((m, i) => (m.opacity = 0.12 + 0.1 * Math.sin(t * 1.6 + i * 1.3))))

  // ---------------- пакеты данных: «хлебные крошки» вдоль дороги и по кольцам ----------------
  const pts: THREE.Vector3[] = []
  for (let z = PAD.z - 5; z > GREEN_GATE.z + 6; z -= 4.5) pts.push(new THREE.Vector3(((z / 4.5) % 2 ? 1 : -1) * 1.3, 1.1, z))
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2
    pts.push(new THREE.Vector3(Math.cos(a) * 13, 1.1, Math.sin(a) * 13))
  }
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + 0.15
    const x = Math.cos(a) * 30
    const z = Math.sin(a) * 30
    if (Math.abs(x) < 4 && z < PAD.z + 2 && z > GREEN_GATE.z) continue
    if (treeSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 2.5)) continue
    pts.push(new THREE.Vector3(x, 1.1, z))
  }
  const packets = new PacketField(pts, 0, ground)
  packets.respawnAfter = 75
  group.add(packets.group)
  updaters.push((t, dt) => packets.update(t, dt))

  const update = (t: number, dt: number, focus: THREE.Vector3) => {
    for (const u of updaters) u(t, dt, focus)
  }
  const clampPlayer = (p: THREE.Vector3, v: THREE.Vector3) => {
    const lim = R - 1.6
    const d = Math.hypot(p.x, p.z)
    if (d <= lim) return
    const nx = p.x / d
    const nz = p.z / d
    p.x = nx * lim
    p.z = nz * lim
    const vn = v.x * nx + v.z * nz
    if (vn > 0) {
      v.x -= vn * nx
      v.z -= vn * nz
    }
  }

  return {
    id: 'greennet',
    name: 'Зелёная сеть',
    group,
    sky,
    colliders,
    update,
    terrain: ground,
    clampPlayer,
    waterY: -999,
    deathY: -60,
    freeCam: true,
    fog: { color: 0xc9f7dd, near: 80, far: 330 },
    camBlockers: [],
    // прибываем на площадку перед компьютером и смотрим в сторону врат
    spawnPoint: () => ({ x: PAD.x, z: PAD.z, facing: Math.PI }),
    computerPos: new THREE.Vector3(PAD.x, 0, PAD.z),
    setComputerOn: (on: boolean) => comp.setOn(on),
    bitsTotal: packets.total,
    collectBits: (p) => packets.collect(p),
    resetBits: () => packets.reset(),
    activateCheckpoint: () => {},
    resetCheckpoints: () => {},
    smashCrates: () => [],
    onEnter: () => packets.reset(),
  }
}
