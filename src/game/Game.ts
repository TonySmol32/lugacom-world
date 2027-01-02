import * as THREE from 'three'
import { createRaccoon, animateRaccoon, type RaccoonRig } from './raccoon'
import { createAnimal, type AnimalRig } from './animals'
import { CHECKPOINTS, FINISH_S, GOAL, HOUSE_DOOR, buildWorld, pathYaw, toWorld, type Collider, type CrateHit, type LevelId, type World } from './level'
import { buildFair } from './fair'
import { buildTrail, GLADE_Y, TRAIL_END } from './trail'
import { PixelFx, raccoonCloud } from './pixelFx'
import { VIRUS, VirusMob, type ArenaBounds } from './virus'
import { optimizeWorld } from './optimize'
import { buildGreenNet } from './greenNet'
import { isWorldUnlocked, type WorldId } from './worlds'
import { Q, applyTier, qualityIsAuto, refineTier } from './quality'
import { ABD_AFTER, ABD_HOME, ABD_SHOUTS, COMPUTER_TOAST, GREEN_ARRIVE, INTRO_LINES, KESH_AGAIN, NPCS, OWL_AGAIN, OWL_TRUTH, owlLines, TRAIL_CAKE_FOUND, TRAIL_CAKE_TAKEN, TRAIL_INTRO, TRAIL_MINIS, TRAIL_QUAKE, TRAIL_QUAKE2, TRAIL_SKY, type Line, type NpcDef, type OwlTag } from './dialogs'
import { Particles } from './particles'
import { PORTAL_TILT, PORTAL_Y, buildCakeProp, buildPortalFx, type PortalFx } from './abduction'
import { rad } from './fairLayout'
import { GameAudio, MUSIC_BASE } from './audio'
import { clamp, lerp, lerpAngle, makeTextSprite } from './materials'
import { Haptics, PadInput, type InputMode, type PadStyle } from './input'
import { loadSave, resetSave, writeSave, type SaveData } from './save'
import { defaultSettings, loadSettings, type Settings } from './settings'

export interface DialogState {
  name: string
  species: string
  color: string
  shown: string
  full: string
  done: boolean
  page: number
  pages: number
  me: boolean
  /** короткий выкрик в катсцене: сам исчезает, листать не нужно */
  auto?: boolean
}

export interface ProgressState {
  /** собрано пакетов на этом уровне / сколько всего лежит (постоянных) */
  bits: number
  total: number
  /** прохождение учебного уровня, % */
  pct: number
  /** ОБЩИЙ счётчик пакетов данных (валюта для магазинов) */
  packets: number
  level: LevelId
  levelName: string
  /** площадь опустела (после тропы Филина) */
  empty?: boolean
}

export interface PromptState {
  text: string
  kind: 'talk' | 'use'
  icon?: 'computer'
}

/** Квест Филина для плашки на экране */
export interface QuestState {
  stage: 0 | 1 | 2
  keys: [boolean, boolean, boolean]
  title: string
  hint: string
}

/** Маркер цели на экране: куда идти (Филин, компьютер) */
export interface MarkerState {
  /** позиция в пикселях контейнера (если цель за краем экрана — у самого края) */
  x: number
  y: number
  onScreen: boolean
  /** куда повернуть стрелку, градусы (0 — вправо) */
  angle: number
  /** расстояние до цели, м */
  dist: number
  label: string
}

export interface GameCallbacks {
  onDialog: (s: DialogState | null) => void
  onPrompt: (p: PromptState | null) => void
  onProgress: (p: ProgressState) => void
  /** состояние квеста (null — на этом уровне квеста нет) */
  onQuest?: (q: QuestState | null) => void
  /** маркер цели на экране (null — прятать) */
  onMarker?: (m: MarkerState | null) => void
  onToast: (msg: string, ms?: number) => void
  /** затемнение экрана при переходах между уровнями */
  onFade: (alpha: number, ms: number) => void
  /** плашка с названием уровня */
  onLevelTitle: (title: string, sub: string) => void
  onLock?: (locked: boolean) => void
  /** вышли в главное меню (кнопка / Esc / Start) */
  onExit?: () => void
  /** изменился способ управления (клавиатура / геймпад / касания) */
  onInputMode?: (mode: InputMode, style: PadStyle) => void
  /** геймпад в главном меню: навигация и подтверждение */
  onMenuNav?: (nav: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back') => void
  /** компьютер на ярмарке: открыть / закрыть окно «Выбор мира» (игра на это время стоит на паузе) */
  onWorldSelect?: (open: boolean) => void
  /** началась / закончилась катсцена (HUD прячется, появляются чёрные полосы) */
  onCutscene?: (active: boolean) => void
  /** чёрный занавес поверх экрана: 0 — прозрачный, 1 — полностью чёрный */
  onCurtain?: (alpha: number, ms: number) => void
  /** жизни героя (синие сердечки); null — прятать */
  onHearts?: (h: { hp: number; max: number } | null) => void
  /** текущая цель уровня */
  onObjective?: (o: ObjectiveState | null) => void
  /** героя ударило током */
  onDamage?: () => void
}

/** Цель уровня «Тропа Филина» для плашки на экране */
export interface ObjectiveState {
  title: string
  hint: string
  count?: { n: number; of: number }
}

/** Сценка уровня «Тропа Филина» (землетрясение, дом, вирусы) */
interface Seq {
  id: 'quake' | 'house' | 'abduct'
  t: number
  /** физика героя работает (он стоит на земле); иначе им рулит сценарий */
  phys: boolean
  skip: () => void
  update?: (dt: number) => void
  /** высота пола (для сценок без физики) */
  floorY: number
  walk?: { x: number; z: number; speed: number; done: () => void }
  /** прыжок за тортом: время с начала, -1 — нет */
  hop: number
  hopY: number
  alarmUntil: number
}

/** Состояние сюжетного уровня */
interface TrailState {
  quakeDone: boolean
  houseDone: boolean
  killed: number
  hp: number
}

/** Состояние вступительной катсцены */
interface Cutscene {
  t: number
  /** номер текущей реплики (-1 — ещё молчит) */
  line: number
  lineT: number
  skipping: boolean
  doorSnd: boolean
  talkStarted: boolean
  /** расстояние от двери (вдоль фасада) до Лугакома */
  dist: number
  /** высота пола в доме */
  floorY: number
  /** прыжок «ой!»: время с начала, -1 — нет */
  hopT: number
  alarmT: number
  snap: boolean
  /** камера в режиме «облёта» вокруг Лугакома: азимут, радиус, высота над ним */
  orbit: { az: number; r: number; h: number } | null
  /** куда смотрит Лугаком в конце (на пакеты) */
  faceYaw: number
}

// тайминги катсцены, секунды
const CUT = {
  door: 1.3, // дверь начинает открываться
  walk0: 1.95, // Лугаком выходит
  walk1: 3.55,
  look0: 3.85, // осматривается
  look1: 6.0,
  talk: 6.3, // первая реплика
  startDist: 2.9, // внутри дома
  endDist: 7.2, // где остановился
}

interface NpcRuntime {
  def: NpcDef
  rig: AnimalRig
  pos: THREE.Vector3
  talked: boolean
  plate: THREE.Sprite
  /** подсказки зайчика-учителя (по устройствам) */
  bubbles: Map<string, THREE.Sprite[]>
  /** болтовня жителей ярмарки */
  chat: THREE.Sprite[] | null
  chatPh: number
  hopT: number
  hopY: number
  yaw: number
  walkT: number
  walkCyc: number
  speed: number
  moveYaw: number
  /** унесён порталом в катсцене: жизнью управляет режиссёр сцены */
  abd?: boolean
}

interface DialogRun {
  npc: NpcRuntime | null
  lines: Line[]
  idx: number
  chars: number
  acc: number
  /** что случится по окончании разговора (квест Филина) */
  tag?: OwlTag
  /** что сделать, когда реплики закончились (сценки) */
  onEnd?: () => void
}

/** направление солнца и базис его «камеры» — для привязки теней к сетке текселей */
const SUN_OFF = new THREE.Vector3(32, 52, 24)
const SUN_L = SUN_OFF.clone().normalize()
const SUN_RIGHT = new THREE.Vector3(0, 1, 0).cross(SUN_L).normalize()
const SUN_UP = SUN_L.clone().cross(SUN_RIGHT).normalize()
interface WildSlot {
  spot: { x: number; y: number; z: number; zone: number }
  mob: VirusMob | null
  arena: ArenaBounds
  dead: boolean
}
const STEP = 0.4
/** длительность вращения-удара на земле, с */
const SPIN_T = 0.5
const PR = 0.42
const detectTouch = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window)

/** как называется кнопка прыжка на текущем устройстве */
function jumpName(mode: InputMode, style: PadStyle) {
  if (mode === 'keyboard') return 'ПРОБЕЛ'
  if (mode === 'gamepad') return style === 'ps' ? '✕' : 'A'
  return 'ПРЫЖОК'
}
function bubbleTexts(mode: InputMode, style: PadStyle) {
  return ['Прыгай, Лугаком!', `Жми ${jumpName(mode, style)} — и вверх!`, 'Держи дольше — выше!']
}

// ---------------------------------------------------------------- катсцена «Похищение»
/** тайминги сцены, с (время сцены, а не реальное: оно стоит на диалогах и замедляется в прыжке) */
const AB = {
  TH: PORTAL_TILT,
  walk0: 0.5,
  walk1: 5.4,
  dlg1: 5.6,
  close0: 5.95,
  dark0: 6.6,
  alarm: 8.5,
  drop: 8.85,
  open0: 9.0,
  open1: 13.0,
  virus0: 11.4,
  virus1: 15.2,
  wide0: 13.3,
  suck0: 13.4,
  lift0: 14.0,
  run0: 14.4,
  klik: 15.15,
  jump0: 15.25,
  jump1: 16.1,
  blow1: 17.7,
  prop0: 18.3,
  low1: 19.6,
  vanish: 20.6,
  collapse: 23.8,
  stand0: 23.6,
  stand1: 25.0,
  flash: 25.2,
  final0: 26.0,
  final1: 33.0,
  strikes: [8.9, 9.7, 10.5, 11.2, 12.3, 13.0, 14.5, 15.6, 17.0, 18.6, 20.2, 22.1, 23.4],
}
const STORM = {
  top: new THREE.Color(0x1d0a44),
  mid: new THREE.Color(0x6a2c9c),
  bot: new THREE.Color(0xc06ad8),
  flash: new THREE.Color(0xe8d8ff),
  hemi: new THREE.Color(0x9a7cd0),
  fog: new THREE.Color(0x3a2060),
}
/** торт в руках: над головой (радость) и у груди (разговор) — в локальных координатах героя */
const CAKE_UP = new THREE.Vector3(0, 2.5, 0.05)
const CAKE_HOLD = new THREE.Vector3(0, 0.8, 0.66)
const sm01 = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a), 0, 1)
  return u * u * (3 - 2 * u)
}

interface AbdNpc {
  n: NpcRuntime
  /** место в кольце вокруг сцены */
  ox: number
  oz: number
  base: number
  /** когда начинает подниматься; подъём: y = a1·τ + a2·τ² */
  t0: number
  a1: number
  a2: number
  spin: number
  ph: number
  gone: boolean
  orig: { x: number; y: number; z: number }
}
interface AbdCam {
  pos: THREE.Vector3
  look: THREE.Vector3
  fov: number
  roll: number
}
interface Abd {
  t: number
  rt: number
  ts: number
  fx: PortalFx
  cake: THREE.Group
  npcs: AbdNpc[]
  klik: AbdNpc | null
  cues: Set<string>
  dark: number
  cakeMode: 'hand' | 'fall' | 'splat'
  cakeVy: number
  tilt: number
  reach: number
  shake: number
  flashA: number
  lastStrike: number
  vanishSfx: number
  snap: boolean
  shot: number
  cam: AbdCam
  want: AbdCam & { soft: number }
  saved: { fog: THREE.Color; hemi: THREE.Color; sky: { top: THREE.Color; mid: THREE.Color; bot: THREE.Color } }
  L: THREE.Vector3
  Q: THREE.Vector3
  J: THREE.Vector3
  R: THREE.Vector3
  done: boolean
  rtFinal: number
}

export class Game {
  private container: HTMLElement
  private cb: GameCallbacks
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private world!: World
  private level: LevelId
  private worlds: Partial<Record<LevelId, World>> = {}
  private npcLists: Partial<Record<LevelId, NpcRuntime[]>> = {}
  private npcGroups: Partial<Record<LevelId, THREE.Group>> = {}
  private rig: RaccoonRig
  private particles = new Particles(900)
  private sun: THREE.DirectionalLight
  private hemi!: THREE.HemisphereLight
  audio = new GameAudio()
  private last = performance.now()
  private time = 0
  /** когда в последний раз показали «ящик не поддаётся» */
  private lockedCrateAt = -99
  private raf = 0
  private disposed = false
  // катсцена «Похищение»
  private abd: Abd | null = null
  private portalFx: PortalFx | null = null
  private flashQuad: THREE.Mesh | null = null
  private fovOverride: number | null = null
  private shoutUntil = 0

  // состояние
  mode: 'title' | 'play' = 'title'
  private pos = new THREE.Vector3()
  private vel = new THREE.Vector3()
  private facing = Math.PI
  private grounded = true
  private lastGrounded = 0
  private lastLand = -10
  private chain = 0
  private jumping = false
  private pounding = false
  private poundT = 0
  private flip = 0
  private flipping = false
  private spin = 0
  private squash = 1
  private squashV = 0
  private idleT = 0
  private dustT = 0
  private introTurn = 0
  private introFace = Math.PI
  private markerKey = ''
  private inWater = false
  private airT = 0

  // сохранение и прогресс
  private save: SaveData
  /** пакеты, собранные в обучении: попадают в общий счётчик, когда уровень пройден */
  private pending = 0
  private levelBits = 0
  /** идёт забег по лесу после новой игры (не завершён) — «Продолжить» вернёт игрока на то же место */
  private session = false
  private cut: Cutscene | null = null
  private cutAnim = { speed: 0, look: 0, lookUp: 0, alarmed: false, cheering: false, grounded: true, vy: 0 }
  private alarm: THREE.Sprite | null = null
  private doorOpenV = 0
  /** плавный возврат камеры после катсцены, секунды */
  private camEase = 0
  private settings: Settings = defaultSettings()
  private menuShift = 0
  private menuShiftTarget = 0
  private menuShiftY = 0
  private menuShiftYTarget = 0
  private checkpoint = 0
  private lastPct = -1
  /** открыто окно «Выбор мира» (компьютер на ярмарке) */
  private worldSel = false
  private teleporting: { t0: number } | null = null
  private arriveAt = -1
  private digitize = 0
  private tpT = 0
  private snapCam = false

  // пиксели, атака, уровень «Тропа Филина»
  private standing: Collider | null = null
  private dead: { kind: 'water' | 'shock'; t: number; phase: 0 | 1 } | null = null
  private playerFx = new PixelFx(raccoonCloud())
  private atk = { t: -1, hit: new Set<VirusMob>() }
  private atkCd = 0
  private atkAngle = 0
  private spinRing!: THREE.Mesh
  private knock = { x: 0, z: 0 }
  private hurtT = 0
  private blinking = false
  private seq: Seq | null = null
  private sceneCam: { pos: THREE.Vector3; look: THREE.Vector3; kp: number; kl: number; snap: boolean } | null = null
  private quake = 0
  private quakeTarget = 0
  private quakeDust = 0
  private tr: TrailState | null = null
  private viruses: VirusMob[] = []
  /** Зелёная сеть: здоровье героя, побеждённые вирусы и «гнёзда» (вирус создаётся, когда герой подходит близко) */
  private wild: { hp: number; killed: number; slots: WildSlot[] } | null = null
  private giantT = 0

  // спринт
  private sprintTouch = false
  private sprintPad = false
  private sprintK = 0
  private baseFov = 58

  // камера разговора: «двойной план» — оба собеседника в кадре
  private dlgK = 0
  private dlgNpc: NpcRuntime | null = null
  private dlgSide = 1
  private lastQuestKey = ''
  private fadePts: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]

  // ввод
  private keys = new Set<string>()
  private stick = { x: 0, y: 0 }
  private jumpAt = -10
  private jumpHeld = false
  private interactQueued = false
  private poundQueued = false

  // камера
  private camYaw = 1
  private camOff = 0
  debugCam: { yaw: number; pitch: number; dist: number } | null = null
  private camIdle = 0
  private camPitch = 0.4
  private camDist = 5.4
  private camDistTarget = 5.4
  private camFocus = new THREE.Vector3()
  private shake = 0
  private camPointer: number | null = null
  private lastPX = 0
  private lastPY = 0
  private locked = false
  private mouseN = { x: 0, y: 0, active: false }
  private ro: ResizeObserver | null = null

  // геймпад, вибрация, способ управления
  private pad = new PadInput()
  haptics = new Haptics(this.pad)
  inputMode: InputMode = detectTouch() ? 'touch' : 'keyboard'
  private padMove = { x: 0, y: 0 }
  private padJump = false
  private padStyleSent: PadStyle = 'xbox'

  // диалог
  private dialog: DialogRun | null = null
  private promptKey = ''
  private scheduled: { t: number; fn: () => void }[] = []

  private get npcs(): NpcRuntime[] {
    return this.npcLists[this.level] ?? []
  }

  constructor(container: HTMLElement, cb: GameCallbacks) {
    this.container = container
    this.cb = cb
    this.save = loadSave()
    this.level = this.save.tutorialDone ? 'fair' : 'forest'

    this.renderer = new THREE.WebGLRenderer({ antialias: Q.antialias, powerPreference: 'high-performance', stencil: false })
    // уточняем уровень качества по названию видеокарты (слабые мобильные GPU и программный рендер → «низкое»)
    try {
      const gl = this.renderer.getContext()
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
      const t = refineTier(Q.tier, gpu, qualityIsAuto())
      if (t !== Q.tier) applyTier(t)
      if (location.search.includes('debug')) console.info(`[quality] ${Q.tier} · ${gpu}`)
    } catch {
      /* расширение недоступно */
    }
    this.renderer.setPixelRatio(this.targetPixelRatio())
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = Q.shadows
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.style.touchAction = 'none'
    this.renderer.domElement.style.display = 'block'
    container.appendChild(this.renderer.domElement)

    // near 0.1 → 0.25: буфер глубины в 3 раза точнее — плоские детали (таблички, платформы) не «сыпятся»
    this.camera = new THREE.PerspectiveCamera(58, container.clientWidth / container.clientHeight, 0.25, 760)

    // свет
    this.hemi = new THREE.HemisphereLight(0xc9e6ff, 0x7bbf7a, 1.45)
    this.scene.add(this.hemi, this.camera)
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize)
    const sc = this.sun.shadow.camera
    sc.left = -Q.shadowArea
    sc.right = Q.shadowArea
    sc.top = Q.shadowArea
    sc.bottom = -Q.shadowArea
    sc.near = 1
    sc.far = 150
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.05
    this.scene.add(this.sun, this.sun.target)

    this.scene.add(this.particles.mesh)
    this.scene.add(this.playerFx.mesh)
    this.spinRing = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xbffcff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    )
    this.spinRing.visible = false
    this.scene.add(this.spinRing)

    this.rig = createRaccoon()
    this.rig.root.scale.setScalar(0.85)
    // наклон героя (падение назад в катсцене) — вокруг его собственной оси X, а не мировой
    this.rig.root.rotation.order = 'YXZ'
    this.scene.add(this.rig.root)

    this.applyLevel(this.level)
    this.placeAtSpawn(0)
    this.resetCamera()
    this.emitProgress(true)

    window.addEventListener('resize', this.onResize)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    window.addEventListener('gamepadconnected', this.onPadConnect)
    window.addEventListener('gamepaddisconnected', this.onPadDisconnect)
    window.addEventListener('pointerdown', this.onAnyPointer, { capture: true, passive: true })
    const el = this.renderer.domElement
    el.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.onPointerUp)
    document.addEventListener('pointerlockchange', this.onLockChange)
    document.documentElement.addEventListener('mouseleave', this.onMouseLeave)
    el.addEventListener('wheel', this.onWheel, { passive: true })
    el.addEventListener('contextmenu', this.onContext)
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.onResize())
      this.ro.observe(container)
    }
    this.onResize()

    this.haptics.mode = this.inputMode
    this.applySettings(loadSettings())
    this.cb.onInputMode?.(this.inputMode, this.pad.style)
    if (location.search.includes('debug')) (window as unknown as { __game: Game }).__game = this
    this.raf = requestAnimationFrame(this.loop)
  }

  // ---------------------------------------------------------------- уровни
  /** мир строится при первом заходе */
  private getWorld(id: LevelId): World {
    let w = this.worlds[id]
    if (w) return w
    w = id === 'forest' ? buildWorld() : id === 'fair' ? buildFair() : id === 'trail' ? buildTrail() : buildGreenNet()
    // тысячи мелких мешей → десятки крупных (главный выигрыш по draw call'ам на телефонах)
    if (!location.search.includes('nomerge')) {
      const st = optimizeWorld(w)
      if (location.search.includes('debug')) console.info(`[optimize] ${id}: ${st.meshesBefore} → ${st.meshesAfter} мешей за ${st.ms.toFixed(0)} мс`)
    }
    this.worlds[id] = w
    w.group.visible = false
    this.scene.add(w.group)
    const ng = new THREE.Group()
    ng.visible = false
    this.scene.add(ng)
    this.npcGroups[id] = ng
    this.npcLists[id] = this.buildNpcs(id, w, ng)
    return w
  }

  private applyLevel(id: LevelId) {
    this.level = id
    this.world = this.getWorld(id)
    for (const k of Object.keys(this.worlds) as LevelId[]) {
      this.worlds[k]!.group.visible = k === id
      this.npcGroups[k]!.visible = k === id
    }
    const f = this.world.fog
    this.scene.fog = new THREE.Fog(f.color, f.near, f.far)
    this.world.onEnter()
    // после тропы Филина на площади нет ни палаток, ни зверей
    this.world.setEmpty?.(id === 'fair' && this.save.abducted)
    this.syncQuest()
  }

  private resetCamera() {
    const free = this.world.freeCam
    // на ярмарке камера встаёт за спину герою: в начале он смотрит на компьютер, с которого прибыл
    this.camYaw = free ? this.facing + Math.PI : this.world.camYawAt ? this.world.camYawAt(-this.pos.z, this.pos.x, this.pos.z) : 1
    this.camOff = free ? this.camYaw : 0
    this.camPitch = free ? 0.4 : 0.36
    this.camDistTarget = free ? 9.4 : 8.8
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.snapCam = true
  }

  private switchLevel(id: LevelId) {
    if (this.level === 'trail' && id !== 'trail') this.clearTrail()
    if (this.level === 'greennet' && id !== 'greennet') this.clearWild()
    this.applyLevel(id)
    this.checkpoint = 0
    this.levelBits = 0
    this.scheduled = []
    this.dialog = null
    this.cb.onDialog(null)
    this.placeAtSpawn(0)
    this.resetCamera()
    this.emitProgress(true)
    if (id === 'greennet') this.initWild()
  }

  // ---------------------------------------------------------------- API
  /** есть ли сохранённый прогресс (пройдено обучение) */
  get hasSave() {
    return this.save.tutorialDone
  }
  /** можно ли нажать «Продолжить»: есть сохранение или идёт забег по лесу */
  get canContinue() {
    return this.save.tutorialDone || this.session
  }
  get packetsTotal() {
    return this.save.packets + this.pending
  }
  get levelId(): LevelId {
    return this.level
  }
  get levelName() {
    return this.world.name
  }
  get inCutscene() {
    return !!this.cut
  }

  /** общая часть запуска из меню */
  private beginPlay(lock: boolean) {
    this.mode = 'play'
    this.audio.init()
    this.keys.clear()
    this.stick.x = 0
    this.stick.y = 0
    this.interactQueued = false
    this.poundQueued = false
    this.jumpAt = -10
    this.jumpHeld = false
    if (lock) this.requestLock()
    const free = this.world.freeCam
    this.camDistTarget = free ? 9.4 : 8.8
    this.camPitch = free ? 0.4 : 0.36
    // на ярмарке камера встаёт за спину герою (в начале — лицом к компьютеру)
    this.camOff = free ? this.facing + Math.PI : 0
    this.introTurn = 0
  }

  /** «Продолжить»: ярмарка из сохранения или забег по лесу с того места, где вышли в меню */
  continueGame() {
    if (this.mode === 'play' || !this.canContinue) return
    const sp = this.world.spawnPoint(this.checkpoint)
    this.beginPlay(true)
    // у точки появления поворачиваем енота лицом вперёд, посреди уровня — не трогаем
    this.introTurn = Math.hypot(this.pos.x - sp.x, this.pos.z - sp.z) < 2 ? 1.1 : 0
    if (this.level === 'fair' && this.save.cake && !this.save.abducted) {
      this.startAbduction()
    } else if (this.level === 'fair') {
      this.cb.onLevelTitle(this.world.name, 'Площадь праздника')
      this.cb.onToast(this.fairHint(), 5200)
    } else {
      this.cb.onToast(`Беги вперёд по лесу к компьютеру! ${this.jumpHint()}`, 4200)
    }
  }

  /** полный сброс: сохранение стирается, обучающий уровень начинается заново */
  private resetEverything() {
    this.abortCutscene()
    this.save = resetSave()
    this.pending = 0
    this.session = false
    this.teleporting = null
    this.arriveAt = -1
    this.digitize = 0
    this.cb.onFade(0, 0)
    if (this.level !== 'forest') this.switchLevel('forest')
    // лес мог остаться «собранным» после прошлого прохождения — возвращаем пакеты, чекпоинты и дверь на места
    this.resetForest()
  }

  /** новая игра: сброс сохранения → катсцена → обучающий уровень */
  newGame() {
    if (this.mode === 'play') return
    this.resetEverything()
    this.beginPlay(false)
    this.startIntro()
  }

  /** стереть прогресс (из настроек), остаёмся в меню */
  wipeProgress() {
    if (this.mode === 'play') return
    this.resetEverything()
    this.emitProgress(true)
  }

  /** перезапуск учебного уровня (пакеты, не засчитанные в общий счёт, пропадают) */
  private resetForest() {
    this.world.resetCheckpoints()
    this.world.setComputerOn(false)
    this.world.resetBits()
    this.world.setDoorOpen?.(0)
    this.doorOpenV = 0
    this.levelBits = 0
    this.pending = 0
    this.session = false
    this.checkpoint = 0
    this.scheduled = []
    this.teleporting = null
    this.arriveAt = -1
    this.digitize = 0
    this.dialog = null
    this.cb.onDialog(null)
    this.cb.onFade(0, 0)
    for (const n of this.npcs) n.talked = false
    this.placeAtSpawn(0)
    this.rig.root.visible = true
    this.resetCamera()
    this.introTurn = 0.6
    this.audio.setMusicLevel(MUSIC_BASE)
    this.emitProgress(true)
  }

  /** выйти в главное меню. Забег по лесу замирает (его можно продолжить), на ярмарке всё остаётся как есть */
  exitToMenu() {
    if (this.mode !== 'play') return
    this.mode = 'title'
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.()
    this.keys.clear()
    this.stick.x = 0
    this.stick.y = 0
    this.jumpHeld = false
    this.haptics.stop()
    if (this.teleporting) {
      // прервали телепорт — возвращаем всё на место
      this.teleporting = null
      this.digitize = 0
      this.world.setComputerOn(false)
      this.cb.onFade(0, 0)
      this.scheduled = []
    }
    this.dialog = null
    this.cb.onDialog(null)
    this.closeWorldSelect(true)
    if (this.abd) this.finishAbduction(true, true)
    this.abortDead()
    if (this.level === 'greennet') {
      // Зелёная сеть пока заглушка: «Продолжить» вернёт на ярмарку, к компьютеру
      this.switchLevel('fair')
      this.world.setComputerOn(false)
    }
    if (this.level === 'trail') {
      // сюжетный уровень не «замораживаем»: вернёмся на ярмарку, к компьютеру
      this.switchLevel('fair')
      this.world.setComputerOn(false)
    }
    if (this.cut) {
      // не досмотрели катсцену — начинаем с чистого листа
      this.abortCutscene()
      this.resetForest()
    } else if (this.level === 'forest' && !this.session) this.resetForest()
    this.introTurn = 0
    this.promptKey = ''
    this.cb.onPrompt(null)
    this.markerKey = ''
    this.cb.onMarker?.(null)
    this.cb.onExit?.()
  }

  /** настройки: громкость, вибрация, чувствительность камеры */
  applySettings(s: Settings) {
    const wasVib = this.settings.vibration
    this.settings = { ...s }
    this.audio.setMusicVolume(s.music)
    this.audio.setSfxVolume(s.sfx)
    this.haptics.enabled = s.vibration
    if (!s.vibration) this.haptics.stop()
    else if (!wasVib) this.haptics.talk()
  }

  /** на сколько (долей ширины экрана) сдвинуть сцену вправо, пока открыто меню — чтобы персонаж не прятался за кнопками */
  setMenuLayout(shiftX: number, shiftY = 0) {
    this.menuShiftTarget = shiftX
    this.menuShiftYTarget = shiftY
  }

  // ---------------------------------------------------------------- катсцена
  private ensureAlarm() {
    if (!this.alarm) {
      const sp = makeTextSprite('!', { color: '#ffffff', bg: '#e0453a', border: '#ffffff', size: 84 })
      sp.scale.multiplyScalar(0.75)
      sp.userData.bx = sp.scale.x
      sp.userData.by = sp.scale.y
      sp.visible = false
      this.scene.add(sp)
      this.alarm = sp
    }
    return this.alarm
  }

  /** вступление: Лугаком выходит из домика, осматривается и говорит */
  private startIntro() {
    const H = HOUSE_DOOR
    const floorY = this.world.terrain(H.center.x, H.center.z) + 0.64
    // куда он в итоге смотрит: на первые пакеты на тропе
    const target = toWorld(19, 3.5)
    const e = H.at(CUT.endDist, 0)
    this.cut = {
      t: 0,
      line: -1,
      lineT: 0,
      skipping: false,
      doorSnd: false,
      talkStarted: false,
      dist: CUT.startDist,
      floorY,
      hopT: -1,
      alarmT: 0,
      snap: true,
      orbit: null,
      faceYaw: Math.atan2(target.x - e.x, target.z - e.z),
    }
    this.scheduled = []
    this.dialog = null
    this.cb.onDialog(null)
    this.world.setDoorOpen?.(0)
    this.doorOpenV = 0
    this.rig.root.visible = false
    const w = H.at(CUT.startDist, 0)
    this.pos.set(w.x, floorY, w.z)
    this.vel.set(0, 0, 0)
    this.facing = H.yaw
    this.cb.onCutscene?.(true)
    this.cb.onCurtain?.(1, 0)
    this.scheduled.push({ t: this.time + 0.35, fn: () => this.cb.onCurtain?.(0, 1500) })
    this.scheduled.push({ t: this.time + 1.2, fn: () => this.cb.onLevelTitle(this.world.name, 'Утро у домика Лугакома') })
  }

  /** пропустить катсцену: короткое затемнение и сразу в игру */
  skipCutscene() {
    if (this.seq) {
      if (this.seqSkipping) return
      this.seqSkipping = true
      this.cb.onCurtain?.(1, 260)
      this.scheduled.length = 0
      this.after(0.3, () => {
        this.seqSkipping = false
        const q = this.seq
        if (!q) return
        this.dialog = null
        this.cb.onDialog(null)
        this.scheduled.length = 0
        q.skip()
        this.cb.onCurtain?.(0, 500)
      })
      return
    }
    const c = this.cut
    if (!c || c.skipping) return
    c.skipping = true
    this.cb.onCurtain?.(1, 260)
    this.scheduled.push({
      t: this.time + 0.3,
      fn: () => {
        if (!this.cut) return
        this.dialog = null
        this.cb.onDialog(null)
        this.finishIntro(true)
        this.cb.onCurtain?.(0, 500)
      },
    })
  }

  /** катсцена прервана (выход в меню / сброс) — ничего не оставляем */
  private abortCutscene() {
    if (!this.cut) return
    this.cut = null
    this.cutAnim = { speed: 0, look: 0, lookUp: 0, alarmed: false, cheering: false, grounded: true, vy: 0 }
    if (this.alarm) this.alarm.visible = false
    this.rig.root.visible = true
    this.cb.onCutscene?.(false)
    this.cb.onCurtain?.(0, 0)
  }

  private finishIntro(skipped: boolean) {
    const c = this.cut
    if (!c) return
    const e = HOUSE_DOOR.at(CUT.endDist, 0)
    this.pos.set(e.x, this.world.terrain(e.x, e.z), e.z)
    this.vel.set(0, 0, 0)
    this.grounded = true
    this.facing = c.faceYaw
    this.cut = null
    this.cutAnim = { speed: 0, look: 0, lookUp: 0, alarmed: false, cheering: false, grounded: true, vy: 0 }
    if (this.alarm) this.alarm.visible = false
    this.rig.root.visible = true
    this.session = true
    this.camEase = 1.6
    this.camOff = 0
    this.camPitch = 0.36
    this.camDistTarget = 8.8
    if (skipped) {
      this.doorOpenV = 1
      this.world.setDoorOpen?.(1)
    }
    // дверь закрывается за спиной
    this.scheduled.push({ t: this.time + 2.2, fn: () => (this.doorClosing = true) })
    this.cb.onCutscene?.(false)
    this.requestLock()
    this.cb.onToast(`Беги по тропе, собирай пакеты ◆ и добирайся до компьютера! ${this.jumpHint()}`, 5200)
  }
  private doorClosing = false

  private startCutDialog() {
    this.dialog = { npc: null, lines: INTRO_LINES, idx: 0, chars: 0, acc: 0 }
    this.audio.talkStart()
    this.haptics.talk()
    this.cutLineStart(0)
    this.emitDialog()
  }

  private cutLineStart(i: number) {
    const c = this.cut
    if (!c) return
    c.line = i
    c.lineT = 0
    if (i === 1) {
      c.hopT = 0
      c.alarmT = 0
      this.audio.gasp()
      this.haptics.bounce()
    }
  }

  private updateCutscene(dt: number) {
    const c = this.cut!
    c.t += dt
    c.lineT += dt
    const t = c.t
    const A = this.cutAnim
    const H = HOUSE_DOOR
    const sm = (x: number) => {
      const u = clamp(x, 0, 1)
      return u * u * (3 - 2 * u)
    }

    // ---- дверь
    if (t >= CUT.door && !c.doorSnd) {
      c.doorSnd = true
      this.audio.door()
    }
    const dv = clamp((t - CUT.door) / 1.15, 0, 1)
    this.doorOpenV = dv * dv * (3 - 2 * dv)
    this.world.setDoorOpen?.(this.doorOpenV)

    // ---- выходит из дома
    let rate = 0
    if (t < CUT.walk0) c.dist = CUT.startDist
    else {
      const u = clamp((t - CUT.walk0) / (CUT.walk1 - CUT.walk0), 0, 1)
      c.dist = lerp(CUT.startDist, CUT.endDist, u * (2 - u))
      rate = ((CUT.endDist - CUT.startDist) * 2 * (1 - u)) / (CUT.walk1 - CUT.walk0)
    }
    this.rig.root.visible = t >= CUT.walk0 - 0.1
    const w = H.at(c.dist, 0)
    const ground = this.world.terrain(w.x, w.z)
    const kk = clamp((4.9 - c.dist) / 0.7, 0, 1)
    let y = ground + (Math.max(ground, c.floorY) - ground) * (kk * kk * (3 - 2 * kk))

    // ---- прыжок «ой!»
    let hop = 0
    if (c.hopT >= 0) {
      c.hopT += dt
      const u = c.hopT / 0.5
      if (u < 1) hop = Math.sin(u * Math.PI) * 0.55
      else c.hopT = -1
    }
    this.pos.set(w.x, y + hop, w.z)
    this.vel.set(0, 0, 0)
    this.grounded = hop <= 0.001
    A.grounded = this.grounded
    A.vy = c.hopT >= 0 ? Math.cos((c.hopT / 0.5) * Math.PI) * 6 : 0
    y = this.pos.y

    // ---- взгляд и поворот
    let want = H.yaw
    let look = 0
    let k = 9
    if (c.line < 0 && t >= CUT.look0 && t < CUT.look1) {
      const u = (t - CUT.look0) / (CUT.look1 - CUT.look0)
      const v = u < 0.25 ? sm(u / 0.25) : u < 0.65 ? lerp(1, -1, sm((u - 0.25) / 0.4)) : lerp(-1, 0, sm((u - 0.65) / 0.35))
      want = H.yaw + v * 0.9
      look = v * 0.55
    } else if (c.line < 0 && t >= CUT.look1) {
      want = Math.atan2(this.camera.position.x - w.x, this.camera.position.z - w.z)
      k = 5
    } else if (c.line === 0) {
      want = Math.atan2(this.camera.position.x - w.x, this.camera.position.z - w.z)
      k = 5
    } else if (c.line >= 1) {
      want = c.faceYaw
      k = c.line === 1 ? 7 : 4
    }
    this.facing = lerpAngle(this.facing, want, 1 - Math.exp(-k * dt))

    A.speed = clamp(rate / 8.4, 0, 1)
    A.look = lerp(A.look, look, 1 - Math.exp(-10 * dt))
    A.lookUp = c.line === 0 ? -0.12 : 0
    A.cheering = c.line === 0 && c.lineT < 2.6
    A.alarmed = c.line === 1 && c.lineT < 1.7

    // ---- пыль из-под лап
    if (rate > 1) {
      this.dustT -= dt
      if (this.dustT <= 0) {
        this.dustT = 0.15
        this.particles.emit(w.x, y + 0.1, w.z, (Math.random() - 0.5) * 0.8, 0.8, (Math.random() - 0.5) * 0.8, 0.4, 0.2, 0xf3ecd2, -1)
      }
    }

    // ---- знак «!» над головой
    const al = this.ensureAlarm()
    if (c.line === 1 && c.lineT < 1.7) {
      c.alarmT += dt
      const pop = clamp(c.alarmT / 0.18, 0, 1)
      al.visible = true
      al.position.set(this.pos.x, y + 2.35 + Math.sin(c.alarmT * 12) * 0.05, this.pos.z)
      const sc = 0.4 + 0.6 * pop + Math.sin(pop * Math.PI) * 0.35
      al.scale.set(al.userData.bx * sc, al.userData.by * sc, 1)
    } else al.visible = false

    // ---- первая реплика
    if (!c.talkStarted && t >= CUT.talk && !c.skipping) {
      c.talkStarted = true
      this.startCutDialog()
    }
  }

  /** режиссёрская камера катсцены */
  private updateCutCamera(dt: number) {
    const c = this.cut!
    const cam = this.camera
    const H = HOUSE_DOOR
    const P = this.pos
    const t = c.t
    const want = new THREE.Vector3()
    const foc = new THREE.Vector3()
    let kp = 2.6
    const kf = 3.4
    let orbit = true
    if (c.line < 0 && t < CUT.walk0 + 0.9) {
      // кадр 1: общий план домика с медленным наездом
      orbit = false
      const u = clamp(t / 3.6, 0, 1)
      const p = H.at(lerp(16.5, 13.2, u), lerp(6.4, 4.4, u))
      want.set(p.x, c.floorY + lerp(2.8, 2.3, u), p.z)
      const f = H.at(3.3, 0)
      foc.set(f.x, c.floorY + 1.4, f.z)
    } else if (c.line < 0) {
      // кадр 2: вышел и осматривается
      const p = H.at(12.6, 3.6)
      want.set(p.x, P.y + 2.1, p.z)
      foc.set(P.x, P.y + 1.15, P.z)
    } else if (c.line === 0) {
      // кадр 3: средний план — говорит (взгляд ниже головы, чтобы окно диалога не закрывало героя)
      const p = H.at(c.dist + 4.6, 1.4)
      want.set(p.x, P.y + 1.6, p.z)
      foc.set(P.x, P.y + 0.4, P.z)
    } else {
      // кадр 4: из-за плеча — смотрит вдоль тропы, где лежат пакеты
      const dx = Math.sin(c.faceYaw)
      const dz = Math.cos(c.faceYaw)
      const back = 5.2 - Math.min(c.lineT, 4) * 0.2
      want.set(P.x - dx * back - dz * 1.6, P.y + 2.2, P.z - dz * back + dx * 1.6)
      foc.set(P.x + dx * 4.5, P.y + 0.5, P.z + dz * 4.5)
      kp = 1.9
    }
    const floor = Math.max(this.world.terrain(want.x, want.z), this.world.waterY + 0.4) + 0.8
    if (want.y < floor) want.y = floor
    if (c.snap) {
      c.snap = false
      c.orbit = null
      cam.position.copy(want)
      this.camFocus.copy(foc)
    } else if (!orbit) {
      c.orbit = null
      cam.position.lerp(want, 1 - Math.exp(-kp * dt))
      this.camFocus.lerp(foc, 1 - Math.exp(-kf * dt))
    } else {
      // камера облетает Лугакома по дуге, а не летит по прямой (иначе проходила бы сквозь него)
      if (!c.orbit) {
        const cx = cam.position.x - P.x
        const cz = cam.position.z - P.z
        c.orbit = { az: Math.atan2(cx, cz), r: Math.hypot(cx, cz), h: cam.position.y - P.y }
      }
      const o = c.orbit
      const k = 1 - Math.exp(-kp * dt)
      const wx = want.x - P.x
      const wz = want.z - P.z
      o.az = lerpAngle(o.az, Math.atan2(wx, wz), k)
      o.r = lerp(o.r, Math.hypot(wx, wz), k)
      o.h = lerp(o.h, want.y - P.y, k)
      cam.position.set(P.x + Math.sin(o.az) * o.r, P.y + o.h, P.z + Math.cos(o.az) * o.r)
      if (cam.position.y < floor) cam.position.y = floor
      this.camFocus.lerp(foc, 1 - Math.exp(-kf * dt))
    }
    cam.lookAt(this.camFocus)
    this.camDist = cam.position.distanceTo(this.camFocus)
  }

  setVibration(on: boolean) {
    this.haptics.enabled = on
    if (!on) this.haptics.stop()
    else this.haptics.talk()
  }
  private jumpHint() {
    if (this.inputMode === 'keyboard') return 'Пробел — прыжок'
    if (this.inputMode === 'gamepad') return `${jumpName('gamepad', this.pad.style)} — прыжок`
    return 'кнопка ПРЫЖОК'
  }
  /** подставляет в реплики название кнопки прыжка под текущее устройство */
  private fmt(t: string) {
    const m = this.inputMode
    const j = jumpName(m, this.pad.style)
    return t
      .replace('{JUMP}', m === 'keyboard' ? j : `кнопку ${j}`)
      .replace('{PACKETS}', String(this.save.packets + this.pending))
  }
  private setInputMode(m: InputMode) {
    if (m === this.inputMode && this.padStyleSent === this.pad.style) return
    const changed = m !== this.inputMode
    this.inputMode = m
    this.haptics.mode = m
    this.padStyleSent = this.pad.style
    this.cb.onInputMode?.(m, this.pad.style)
    if (changed && this.dialog) this.emitDialog()
  }
  private onPadConnect = () => {
    this.setInputMode('gamepad')
    this.cb.onToast('Геймпад подключён 🎮', 2200)
  }
  private onPadDisconnect = () => {
    if (!this.pad.current() && this.inputMode === 'gamepad') {
      this.setInputMode(detectTouch() ? 'touch' : 'keyboard')
      this.cb.onToast('Геймпад отключён', 2200)
    }
  }
  private onAnyPointer = (e: PointerEvent) => {
    if (e.pointerType === 'touch') this.setInputMode('touch')
    else if (e.pointerType === 'mouse') this.setInputMode('keyboard')
  }
  /** опрос геймпада: движение, прыжок, камера, меню */
  private pollPad(dt: number) {
    const f = this.pad.poll()
    this.padMove.x = 0
    this.padMove.y = 0
    if (!f.connected) {
      this.sprintPad = false
      if (this.padJump) {
        this.padJump = false
        this.setJump(false)
      }
      return
    }
    if (f.activity) this.setInputMode('gamepad')
    else if (this.padStyleSent !== this.pad.style && this.inputMode === 'gamepad') this.setInputMode('gamepad')
    if (this.mode === 'title' || this.worldSel) {
      this.padJump = f.jumpHeld
      if (f.navY < 0) this.cb.onMenuNav?.('up')
      else if (f.navY > 0) this.cb.onMenuNav?.('down')
      if (f.navX < 0) this.cb.onMenuNav?.('left')
      else if (f.navX > 0) this.cb.onMenuNav?.('right')
      if (f.confirmPressed) this.cb.onMenuNav?.('confirm')
      if (f.backPressed) this.cb.onMenuNav?.('back')
      return
    }
    if (f.menuPressed) {
      this.exitToMenu()
      return
    }
    // в катсцене B — пропустить
    if (this.cut || this.seq) {
      if (f.poundPressed) this.skipCutscene()
      if (f.jumpHeld !== this.padJump) {
        this.padJump = f.jumpHeld
        this.setJump(f.jumpHeld)
      }
      if (f.talkPressed) this.interactQueued = true
      return
    }
    this.padMove.x = f.mx
    this.padMove.y = f.my
    this.sprintPad = f.sprintHeld
    if (f.jumpHeld !== this.padJump) {
      this.padJump = f.jumpHeld
      this.setJump(f.jumpHeld)
    }
    if (f.poundPressed) this.poundQueued = true
    if (f.talkPressed) this.interactQueued = true
    if (f.cx || f.cy) this.rotateCamera(f.cx * 2.4 * dt, f.cy * 1.5 * dt)
    if (f.camRot) this.addCamOff(f.camRot * dt * 2)
  }
  setStick(x: number, y: number) {
    this.stick.x = x
    this.stick.y = y
  }
  setJump(down: boolean) {
    if (down && !this.jumpHeld) this.jumpAt = this.time
    this.jumpHeld = down
  }
  interact() {
    this.interactQueued = true
  }
  pound() {
    this.poundQueued = true
  }
  /** спринт с экранной кнопки */
  setSprint(on: boolean) {
    this.sprintTouch = on
  }
  rotateCamera(dx: number, dy: number) {
    // во время разговора камера сама ставит кадр на двоих
    if (this.dialog?.npc && this.world.freeCam) return
    const k = this.settings.camSens
    this.addCamOff(-dx * k)
    this.camPitch = clamp(this.camPitch + dy * k, -0.05, 1.25)
  }
  setMuted(m: boolean) {
    this.audio.setMuted(m)
  }
  /** для отладки: телепорт по уровню */
  debugTeleport(s: number, lat = 0, y?: number) {
    const w = toWorld(s, lat)
    this.pos.set(w.x, y ?? this.world.terrain(w.x, w.z), w.z)
    this.vel.set(0, 0, 0)
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
  }

  /** для отладки: встать в точку мира */
  debugAt(x: number, y: number, z: number, facing?: number) {
    this.pos.set(x, y, z)
    this.vel.set(0, 0, 0)
    if (facing !== undefined) this.facing = facing
    this.camFocus.set(x, y + 1.2, z)
    this.snapCam = true
  }
  /** для отладки: войти на сюжетный уровень */
  debugTrail() {
    this.switchLevel('trail')
    this.initTrail()
  }
  debugState() {
    return { level: this.level, pos: this.pos.toArray().map((v) => +v.toFixed(2)), hp: this.tr?.hp, killed: this.tr?.killed, seq: this.seq?.id ?? null, dead: !!this.dead, cp: this.checkpoint, viruses: this.viruses.map((v) => v.state) }
  }
  debugScene(n: 'quake' | 'house') {
    if (n === 'quake') this.startQuakeScene()
    else this.startHouseScene()
  }
  debugViruses() {
    return this.viruses
  }
  advance(n: 'dialog') {
    if (n === 'dialog') this.interactQueued = true
  }

  /** для отладки: перейти на уровень */
  debugLevel(id: LevelId) {
    this.switchLevel(id)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    window.removeEventListener('gamepadconnected', this.onPadConnect)
    window.removeEventListener('gamepaddisconnected', this.onPadDisconnect)
    window.removeEventListener('pointerdown', this.onAnyPointer, { capture: true })
    this.haptics.stop()
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.onPointerUp)
    document.removeEventListener('pointerlockchange', this.onLockChange)
    document.documentElement.removeEventListener('mouseleave', this.onMouseLeave)
    this.ro?.disconnect()
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.()
    this.audio.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  // ---------------------------------------------------------------- события
  private onResize = () => {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setPixelRatio(this.targetPixelRatio())
    this.renderer.setSize(w, h)
    const aspect = w / h
    this.camera.aspect = aspect
    // на узких (портретных) экранах расширяем угол обзора, чтобы всё помещалось
    this.baseFov = aspect >= 1.3 ? 58 : clamp(58 + (1.3 - aspect) * 34, 58, 82)
    this.camera.fov = this.baseFov + 6 * this.sprintK
    this.camera.updateProjectionMatrix()
    this.viewShiftApplied = NaN
    this.applyView()
  }
  private viewShiftApplied = 0
  /** смещение изображения (в меню: вправо и/или вверх) через view offset камеры */
  private applyView() {
    const sx = Math.abs(this.menuShift) < 0.002 ? 0 : this.menuShift
    const sy = Math.abs(this.menuShiftY) < 0.002 ? 0 : this.menuShiftY
    const key = sx * 1000 + sy
    if (key === this.viewShiftApplied) return
    this.viewShiftApplied = key
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    if (sx === 0 && sy === 0) this.camera.clearViewOffset()
    else this.camera.setViewOffset(w, h, -sx * w, sy * h, w, h)
  }
  private requestLock() {
    if (this.mode !== 'play') return
    const el = this.renderer.domElement
    if (!el.requestPointerLock || document.pointerLockElement === el) return
    try {
      const r = el.requestPointerLock() as unknown as Promise<void> | undefined
      r?.catch?.(() => {})
    } catch {
      /* ignore */
    }
  }
  private onLockChange = () => {
    const was = this.locked
    this.locked = document.pointerLockElement === this.renderer.domElement
    this.cb.onLock?.(this.locked)
    // Esc при захваченном курсоре браузер «съедает» — считаем это выходом в меню
    if (was && !this.locked && this.mode === 'play' && !this.worldSel && document.hasFocus() && !document.hidden) this.exitToMenu()
  }
  private onMouseLeave = () => {
    this.mouseN.active = false
  }
  private onContext = (e: Event) => e.preventDefault()
  private onKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    // окно «Выбор мира» само слушает клавиши (стрелки, Enter, Esc)
    if (this.worldSel) return
    if (e.code === 'Escape') {
      if (this.mode === 'play') {
        e.preventDefault()
        // в катсцене Esc пропускает её, в игре — выход в меню
        if (this.cut || this.seq) this.skipCutscene()
        else this.exitToMenu()
      }
      return
    }
    if (e.repeat) return
    this.setInputMode('keyboard')
    this.keys.add(e.code)
    if (e.code === 'Space') this.setJump(true)
    if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'KeyF') this.interactQueued = true
    if (e.code === 'KeyX' || e.code === 'KeyC') this.poundQueued = true
  }
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
    if (e.code === 'Space') this.setJump(false)
  }
  private onBlur = () => {
    this.keys.clear()
    this.jumpHeld = false
  }
  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      // мышь: камера управляется движением без нажатия (захват курсора)
      if (this.mode === 'play' && !this.locked && !this.cut && !this.seq) this.requestLock()
      return
    }
    // касание: свободный палец крутит камеру
    if (this.camPointer === null) {
      this.camPointer = e.pointerId
      this.lastPX = e.clientX
      this.lastPY = e.clientY
    }
  }
  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      if (this.locked) {
        if (this.mode === 'play' && !this.cut && !this.seq) this.rotateCamera(e.movementX * 0.0032, e.movementY * 0.0026)
      } else {
        const r = this.container.getBoundingClientRect()
        this.mouseN.active = e.target === this.renderer.domElement
        this.mouseN.x = ((e.clientX - r.left) / r.width - 0.5) * 2
        this.mouseN.y = ((e.clientY - r.top) / r.height - 0.5) * 2
      }
      return
    }
    if (e.pointerId !== this.camPointer) return
    const dx = e.clientX - this.lastPX
    const dy = e.clientY - this.lastPY
    this.lastPX = e.clientX
    this.lastPY = e.clientY
    if (this.mode === 'play' && !this.cut && !this.seq) this.rotateCamera(dx * 0.006, dy * 0.0045)
  }
  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.camPointer) this.camPointer = null
  }
  private onWheel = (e: WheelEvent) => {
    if (this.mode !== 'play' || this.cut) return
    this.camDistTarget = clamp(this.camDistTarget + e.deltaY * 0.01, 5, 16)
  }

  // ---------------------------------------------------------------- NPC
  private buildNpcs(id: LevelId, world: World, group: THREE.Group): NpcRuntime[] {
    const list: NpcRuntime[] = []
    for (const def of NPCS) {
      if (def.level !== id) continue
      const rig = createAnimal(def.kind, def.outfit)
      if (def.scale) {
        rig.root.scale.multiplyScalar(def.scale)
        rig.height *= def.scale
      }
      let x = def.x
      let z = def.z
      if (def.walk) {
        x = def.walk.cx + def.walk.rx * Math.cos(def.walk.ph)
        z = def.walk.cz + def.walk.rz * Math.sin(def.walk.ph)
      }
      const gy = def.y ?? world.terrain(x, z)
      rig.root.position.set(x, gy, z)
      rig.root.rotation.y = def.face
      group.add(rig.root)

      const plate = makeTextSprite(`${def.species} ${def.name}`, { color: def.color, bg: 'rgba(20,16,60,0.78)', border: def.color, size: 40 })
      plate.scale.multiplyScalar(1.3)
      plate.position.set(x, gy + rig.height + 0.45, z)
      group.add(plate)

      list.push({
        def,
        rig,
        pos: new THREE.Vector3(x, gy, z),
        talked: false,
        plate,
        bubbles: new Map(),
        chat: null,
        chatPh: Math.random() * 12,
        hopT: Math.random() * 3,
        hopY: 0,
        yaw: def.face,
        walkT: 0,
        walkCyc: 0,
        speed: 0,
        moveYaw: def.face,
      })
    }
    return list
  }

  /** реплики-пузыри над зайчиком-учителем: «ПРОБЕЛ» / «A» / «ПРЫЖОК» — по текущему устройству */
  private bubbleSet(n: NpcRuntime): THREE.Sprite[] {
    const key = this.inputMode === 'gamepad' ? `gamepad:${this.pad.style}` : this.inputMode
    let set = n.bubbles.get(key)
    if (!set) {
      set = bubbleTexts(this.inputMode, this.pad.style).map((txt) => {
        const b = makeTextSprite(txt, { color: '#2b2090', bg: 'rgba(255,255,255,0.96)', border: '#ffc83a', size: 46 })
        b.scale.multiplyScalar(1.7)
        b.visible = false
        this.npcGroups[this.level]!.add(b)
        return b
      })
      n.bubbles.set(key, set)
    }
    return set
  }

  /** болтовня жителей ярмарки: короткие пузыри над головой */
  private chatSet(n: NpcRuntime): THREE.Sprite[] {
    if (!n.chat) {
      n.chat = (n.def.chatter ?? []).map((txt) => {
        const b = makeTextSprite(txt, { color: '#2b2090', bg: 'rgba(255,255,255,0.96)', border: n.def.color, size: 40 })
        b.scale.multiplyScalar(1.1)
        b.visible = false
        this.npcGroups[this.level]!.add(b)
        return b
      })
    }
    return n.chat
  }

  private emitProgress(force = false) {
    const pct =
      this.level === 'forest'
        ? Math.floor((clamp(-this.pos.z, 0, FINISH_S) / FINISH_S) * 100)
        : this.level === 'trail'
          ? this.tr?.houseDone
            ? 100
            : this.world.progress
              ? Math.floor(this.world.progress(this.pos.x, this.pos.z) * 100)
              : Math.floor((clamp(-this.pos.z, 0, TRAIL_END) / TRAIL_END) * 100)
          : 0
    if (!force && pct === this.lastPct && !this._bitsDirty) return
    this._bitsDirty = false
    this.lastPct = pct
    this.cb.onProgress({
      bits: this.levelBits,
      total: this.world.bitsTotal,
      pct,
      packets: this.save.packets + this.pending,
      level: this.level,
      levelName: this.world.name,
      empty: this.level === 'fair' && this.save.abducted,
    })
  }
  private _bitsDirty = false

  private updateNpcs(dt: number) {
    const t = this.time
    const play = this.mode === 'play'
    let nearest: NpcRuntime | null = null
    let nd = 99
    const chatters: { n: NpcRuntime; d: number }[] = []
    const k10 = 1 - Math.exp(-10 * dt)
    for (const n of this.npcs) {
      const def = n.def
      const rig = n.rig
      const talkingToMe = this.dialog?.npc === n

      // катсцена «Похищение»: жителями управляет режиссёр
      if (n.abd) continue

      // после похищения на площади остался только сам Филин
      if (this.level === 'fair' && this.save.abducted && def.id !== 'owl-boss') {
        if (rig.root.visible) rig.root.visible = false
        n.plate.visible = false
        n.chat?.forEach((b) => (b.visible = false))
        n.bubbles.forEach((set) => set.forEach((b) => (b.visible = false)))
        continue
      }

      // прогулка по маршруту (во время разговора стоит)
      let moving = 0
      if (def.walk && !talkingToMe) {
        const w = def.walk
        n.walkT += dt
        const ph = w.ph + n.walkT * w.w
        const nx = w.cx + w.rx * Math.cos(ph)
        const nz = w.cz + w.rz * Math.sin(ph)
        const vx = (nx - n.pos.x) / Math.max(dt, 1e-4)
        const vz = (nz - n.pos.z) / Math.max(dt, 1e-4)
        n.pos.x = nx
        n.pos.z = nz
        moving = Math.hypot(vx, vz)
        if (moving > 0.25) n.moveYaw = Math.atan2(vx, vz)
      }
      n.speed = lerp(n.speed, moving, 1 - Math.exp(-8 * dt))

      const dx = this.pos.x - n.pos.x
      const dz = this.pos.z - n.pos.z
      const d = Math.hypot(dx, dz)
      // далёкие жители не рисуются и не анимируются — это десятки draw call'ов
      const far = d > 64 && !talkingToMe
      if (rig.root.visible === far) rig.root.visible = !far
      if (far) {
        rig.root.position.set(n.pos.x, n.pos.y, n.pos.z)
        n.plate.visible = false
        n.chat?.forEach((b) => (b.visible = false))
        n.bubbles.forEach((set) => set.forEach((b) => (b.visible = false)))
        continue
      }
      if (Math.abs(this.pos.y - n.pos.y) < 3 && d < (def.range ?? 3.6) && d < nd && play && !this.teleporting && !this.cut && !this.seq) {
        nearest = n
        nd = d
      }
      // поворот: по ходу движения / к игроку
      const want = Math.atan2(dx, dz)
      if (def.walk && n.speed > 0.4) n.yaw = lerpAngle(n.yaw, n.moveYaw, 1 - Math.exp(-8 * dt))
      else if (d < 14 || talkingToMe) n.yaw = lerpAngle(n.yaw, want, 1 - Math.exp(-6 * dt))
      else n.yaw = lerpAngle(n.yaw, def.face, 1 - Math.exp(-2 * dt))
      rig.root.rotation.y = n.yaw

      // прыжки
      let hy = 0
      let sq = 1
      if (def.hops) {
        n.hopT += dt
        const period = 2.2
        const u = (n.hopT % period) / 0.55
        if (u < 1 && !talkingToMe) {
          hy = Math.sin(u * Math.PI) * 0.7
          sq = 1 + Math.sin(u * Math.PI) * 0.1
        } else if (u < 1.35 && u >= 1) {
          sq = 1 - Math.sin(((u - 1) / 0.35) * Math.PI) * 0.12
        }
      }
      // шаги
      n.walkCyc += dt * n.speed * 3.4
      const sk = Math.min(1, n.speed / 1.4)
      const sw = Math.sin(n.walkCyc) * sk * 0.75
      if (rig.legs.length === 2) {
        rig.legs[0].rotation.x = sw
        rig.legs[1].rotation.x = -sw
      }
      hy += Math.abs(Math.sin(n.walkCyc)) * 0.07 * sk
      n.hopY = hy
      rig.root.position.set(n.pos.x, n.pos.y + hy, n.pos.z)
      const breathe = Math.sin(t * 2 + n.pos.x) * 0.015
      rig.body.scale.set(1 / Math.sqrt(sq + breathe), sq + breathe, 1 / Math.sqrt(sq + breathe))

      // голова следит
      const rel0 = want - n.yaw
      const rel = Math.atan2(Math.sin(rel0), Math.cos(rel0))
      const hty = d < 14 ? clamp(rel, -0.8, 0.8) : 0
      const htx = d < 14 ? clamp((this.pos.y + 1 - (n.pos.y + rig.height * 0.8)) * 0.1, -0.3, 0.3) : 0
      rig.head.rotation.y = lerp(rig.head.rotation.y, hty, 1 - Math.exp(-8 * dt))
      rig.head.rotation.x = lerp(rig.head.rotation.x, htx, 1 - Math.exp(-8 * dt))

      // руки: зайчик-учитель зовёт и машет, остальные — размахивают при ходьбе и жестикулируют в разговоре
      const calling = def.id === 'rabbit' && d < 16
      const tzR = calling ? -(2.4 + Math.sin(t * 9 + n.pos.x) * 0.3) : -0.16
      const tzL = talkingToMe ? 0.7 + Math.sin(t * 6) * 0.2 : calling ? 2.2 + Math.sin(t * 9 + 1) * 0.3 : 0.16
      rig.armR.rotation.z = lerp(rig.armR.rotation.z, tzR, k10)
      rig.armL.rotation.z = lerp(rig.armL.rotation.z, tzL, k10)
      rig.armR.rotation.x = lerp(rig.armR.rotation.x, -sw * 0.9, k10)
      rig.armL.rotation.x = lerp(rig.armL.rotation.x, sw * 0.9, k10)
      if (rig.tail) rig.tail.rotation.z = Math.sin(t * 2.5 + n.pos.z) * 0.15

      // подписи
      const topY = n.pos.y + hy + rig.height
      n.plate.position.set(n.pos.x, topY + 0.35, n.pos.z)
      const pm = n.plate.material as THREE.SpriteMaterial
      // табличка тает, когда камера вплотную (иначе она закрывает пол-экрана)
      pm.opacity = clamp((16 - d) / 4, 0, 1) * clamp((n.plate.position.distanceTo(this.camera.position) - 2) / 3, 0, 1)
      n.plate.visible = pm.opacity > 0.02 && play
      // реплика-пузырь над зайчиком-учителем
      if (def.id === 'rabbit') {
        const showB = play && !this.dialog && d < 22
        const cur = this.bubbleSet(n)
        const bi = Math.floor(t / 2.4) % cur.length
        n.bubbles.forEach((set) => set.forEach((b) => (b.visible = false)))
        if (showB) {
          const b = cur[bi]
          b.visible = true
          b.position.set(n.pos.x, topY + 1.25 + Math.sin(t * 4) * 0.06, n.pos.z)
        }
      } else if (def.chatter && play && !this.dialog && !this.teleporting && d < 15) {
        chatters.push({ n, d })
      } else if (n.chat) {
        n.chat.forEach((b) => (b.visible = false))
      }
    }
    // болтовня: одновременно не больше трёх пузырей — у ближайших жителей
    chatters.sort((a, b) => a.d - b.d)
    chatters.forEach(({ n }, i) => {
      const set = this.chatSet(n)
      set.forEach((b) => (b.visible = false))
      if (i >= 3 || set.length === 0) return
      const per = 3.4
      const u = (t + n.chatPh) % (per * set.length)
      const bi = Math.floor(u / per)
      if (u - bi * per < 2.7) {
        const b = set[bi]
        b.visible = true
        const topY = n.pos.y + n.hopY + n.rig.height
        b.position.set(n.pos.x, topY + 1.15 + Math.sin(t * 3 + n.chatPh) * 0.05, n.pos.z)
      }
    })
    return nearest
  }

  // ---------------------------------------------------------------- диалоги
  private emitDialog() {
    const d = this.dialog
    if (!d) {
      this.cb.onDialog(null)
      return
    }
    const line = d.lines[d.idx]
    const text = this.fmt(line.t)
    const npc = d.npc?.def
    const who = line.who
    const me = !who && (!!line.me || !npc)
    this.cb.onDialog({
      name: who ? who.name : me ? 'Лугаком' : npc!.name,
      species: who ? who.species : me ? 'Енот' : npc!.species,
      color: who ? who.color : me ? '#7fb0ff' : npc!.color,
      shown: text.slice(0, d.chars),
      full: text,
      done: d.chars >= text.length,
      page: d.idx + 1,
      pages: d.lines.length,
      me,
    })
  }

  private startDialog(n: NpcRuntime) {
    let lines = n.def.lines
    let tag: OwlTag | undefined
    if (n.def.id === 'kesh' && this.save.keshTold) lines = KESH_AGAIN
    if (n.def.id === 'owl-boss') {
      if (this.save.abducted) {
        lines = this.save.owlTold ? OWL_AGAIN : OWL_TRUTH
        tag = this.save.owlTold ? 'again' : 'truth'
      } else {
        const o = owlLines(this.save.quest, this.save.keys)
        lines = o.lines
        tag = o.tag
      }
    }
    // камера встанет сбоку — с той стороны линии «герой — собеседник», где она уже стоит
    const dx = n.pos.x - this.pos.x
    const dz = n.pos.z - this.pos.z
    const dl = Math.hypot(dx, dz) || 1
    const side = (Math.sin(this.camYaw) * (-dz / dl) + Math.cos(this.camYaw) * (dx / dl)) >= 0 ? 1 : -1
    this.dlgSide = side
    this.dialog = { npc: n, lines, idx: 0, chars: 0, acc: 0, tag }
    this.audio.talkStart()
    this.haptics.talk()
    this.cb.onPrompt(null)
    this.promptKey = ''
    this.emitDialog()
  }

  private advanceDialog() {
    const d = this.dialog
    if (!d) return
    const line = d.lines[d.idx]
    const text = this.fmt(line.t)
    if (d.chars < text.length) {
      d.chars = text.length
      this.emitDialog()
      return
    }
    d.idx++
    d.chars = 0
    d.acc = 0
    if (d.idx >= d.lines.length) {
      this.endDialog()
    } else {
      this.audio.talkStart()
      this.cutLineStart(d.idx)
      this.emitDialog()
    }
  }

  private endDialog() {
    const n = this.dialog!.npc
    const tag = this.dialog!.tag
    const onEnd = this.dialog!.onEnd
    this.dialog = null
    this.cb.onDialog(null)
    this.audio.star()
    if (tag) this.onOwlTalkEnd(tag)
    if (n && n.def.id === 'kesh' && !this.save.keshTold) {
      this.save.keshTold = true
      writeSave(this.save)
      this.setWildObjective()
      this.after(0.6, () => this.cb.onToast('Цель: найти лягушку Пинг. Дорога на восток ведёт к Озеру Пикселей 🐸', 5200))
    }
    if (n) {
      n.talked = true
      this.particles.burst(n.pos.x, n.pos.y + n.rig.height + 0.6, n.pos.z, 22, 4, [0xffe14a, 0xfff6a0, 0xffffff, 0xff9ad2], 0.2, 1.0, 4, -6)
    } else if (onEnd) {
      onEnd()
    } else if (this.cut) {
      this.finishIntro(false)
    } else if (this.level === 'forest') {
      this.cb.onToast(`Беги вперёд по лесу к компьютеру! ${this.jumpHint()}`, 4200)
    }
  }

  // ---------------------------------------------------------------- физика
  groundAt(x: number, z: number, feetY: number): { h: number; c: Collider | null } {
    let h = this.world.terrain(x, z)
    let best: Collider | null = null
    for (const c of this.world.colliders) {
      if (c.top > feetY + STEP + 3 && !c.profile) continue
      let top = c.top
      let inside = false
      if (c.type === 'cyl') {
        const d = Math.hypot(x - c.x, z - c.z)
        inside = d <= c.r! + 0.05
        if (inside && c.profile) top = c.profile(Math.min(d, c.r!))
      } else if (c.rot) {
        const dx = x - c.x
        const dz = z - c.z
        const cs = Math.cos(c.rot)
        const sn = Math.sin(c.rot)
        inside = Math.abs(dx * cs - dz * sn) <= c.hw! + 0.05 && Math.abs(dx * sn + dz * cs) <= c.hd! + 0.05
      } else {
        inside = Math.abs(x - c.x) <= c.hw! + 0.05 && Math.abs(z - c.z) <= c.hd! + 0.05
      }
      if (!inside) continue
      if (top > feetY + STEP) continue
      if (top > h || (top === h && c.bounce)) {
        h = top
        best = c
      }
    }
    return { h, c: best }
  }

  private resolveSolids() {
    const p = this.pos
    const v = this.vel
    for (const c of this.world.colliders) {
      if (!c.solid) continue
      let top = c.top
      if (c.type === 'cyl' && c.profile) top = c.profile(Math.min(Math.hypot(p.x - c.x, p.z - c.z), c.r!))
      if (p.y >= top - STEP) continue
      if (c.bottom !== undefined && p.y + 1.7 < c.bottom) continue
      let nx = 0
      let nz = 0
      let hit = false
      if (c.type === 'cyl') {
        const dx = p.x - c.x
        const dz = p.z - c.z
        const d = Math.hypot(dx, dz)
        const m = c.r! + PR
        if (d < m) {
          nx = d > 1e-4 ? dx / d : 1
          nz = d > 1e-4 ? dz / d : 0
          p.x = c.x + nx * m
          p.z = c.z + nz * m
          hit = true
        }
      } else {
        const hw = c.hw!
        const hd = c.hd!
        // повёрнутая коробка: считаем в её локальных координатах
        const cs = c.rot ? Math.cos(c.rot) : 1
        const sn = c.rot ? Math.sin(c.rot) : 0
        const ox = p.x - c.x
        const oz = p.z - c.z
        const lx = ox * cs - oz * sn
        const lz = ox * sn + oz * cs
        const cx = clamp(lx, -hw, hw)
        const cz = clamp(lz, -hd, hd)
        const dx = lx - cx
        const dz = lz - cz
        const d = Math.hypot(dx, dz)
        if (d < PR) {
          hit = true
          let nlx = 0
          let nlz = 0
          let newLx = lx
          let newLz = lz
          if (d > 1e-4) {
            nlx = dx / d
            nlz = dz / d
            newLx = cx + nlx * PR
            newLz = cz + nlz * PR
          } else {
            const px = hw - Math.abs(lx)
            const pz = hd - Math.abs(lz)
            if (px < pz) {
              nlx = Math.sign(lx) || 1
              newLx = nlx * (hw + PR)
            } else {
              nlz = Math.sign(lz) || 1
              newLz = nlz * (hd + PR)
            }
          }
          p.x = c.x + newLx * cs + newLz * sn
          p.z = c.z - newLx * sn + newLz * cs
          nx = nlx * cs + nlz * sn
          nz = -nlx * sn + nlz * cs
        }
      }
      if (hit) {
        const vn = v.x * nx + v.z * nz
        if (vn < 0) {
          v.x -= vn * nx
          v.z -= vn * nz
        }
      }
    }
  }

  private placeAtSpawn(i: number) {
    const sp = this.world.spawnPoint(i)
    this.pos.set(sp.x, sp.y ?? this.world.terrain(sp.x, sp.z), sp.z)
    this.vel.set(0, 0, 0)
    this.knock.x = this.knock.z = 0
    this.standing = null
    this.inWater = false
    this.atk.t = -1
    this.grounded = true
    this.pounding = false
    this.flip = 0
    this.flipping = false
    this.spin = 0
    this.chain = 0
    this.facing = sp.facing
    this.introFace = sp.facing
  }

  // ---------------------------------------------------------------- пиксели: рассыпаться и собраться
  /** упал в воду / потерял все жизни: рассыпается на пиксели, а затем собирается у берега (чекпоинта) */
  private startDissolve(kind: 'water' | 'shock') {
    if (this.dead || this.mode !== 'play') return
    const p = this.pos
    const water = kind === 'water'
    this.dead = { kind, t: 0, phase: 0 }
    this.rig.root.visible = false
    this.vel.set(0, 0, 0)
    this.knock.x = this.knock.z = 0
    this.pounding = false
    this.flipping = false
    this.atk.t = -1
    this.atkAngle = 0
    this.spinRing.visible = false
    const origin = new THREE.Vector3(p.x, water ? Math.max(p.y, this.world.waterY - 0.05) : p.y, p.z)
    this.playerFx.scatter(origin, this.facing, {
      water: water ? this.world.waterY : null,
      floorY: p.y,
      power: water ? 3.4 : 5.6,
      up: water ? 6.5 : 5,
      scale: 0.85,
    })
    this.audio.pixels(false)
    this.cb.onToast(water ? 'Бульк! Лугаком рассыпался на пиксели…' : 'Лугаком рассыпался на пиксели…', 2000)
  }

  private updateDead(dt: number) {
    const d = this.dead!
    d.t += dt
    if (d.phase === 0) {
      if (d.t > (d.kind === 'water' ? 1.2 : 1.0)) {
        d.phase = 1
        d.t = 0
        this.placeAtSpawn(this.checkpoint)
        this.onRespawnPlaced()
        this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
        this.snapCam = true
        this.playerFx.onDone = () => {
          this.dead = null
          this.rig.root.visible = true
          this.squash = 0.6
          this.squashV = 0
          this.hurtT = this.hpState() ? 1.2 : 0
          this.audio.star()
          this.haptics.checkpoint()
          this.particles.burst(this.pos.x, this.pos.y + 0.9, this.pos.z, 24, 4, [0x59e0ff, 0xffffff, 0x9fffd8], 0.16, 0.7, 3.5, -3)
        }
        this.playerFx.gather(new THREE.Vector3(this.pos.x, this.pos.y, this.pos.z), this.facing, 1.25, { scale: 0.85 })
        this.audio.pixels(true)
      }
    }
  }

  private abortDead() {
    if (!this.dead) return
    this.dead = null
    this.playerFx.onDone = null
    this.playerFx.cancel()
    this.rig.root.visible = true
  }

  /** герой собрался на новом месте: в сюжетном уровне возвращаем здоровье, вирусы отдыхают */
  private onRespawnPlaced() {
    const st = this.hpState()
    if (!st) return
    st.hp = 3
    this.cb.onHearts?.({ hp: 3, max: 3 })
    for (const v of this.viruses) v.reset()
  }

  // ---------------------------------------------------------------- вращение-удар
  private startSpin() {
    this.atk.t = 0
    this.atk.hit.clear()
    this.audio.spin()
    this.haptics.bounce()
    const p = this.pos
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2
      this.particles.emit(p.x + Math.cos(a) * 0.5, p.y + 0.5, p.z + Math.sin(a) * 0.5, Math.cos(a) * 4.5, 0.4, Math.sin(a) * 4.5, 0.35, 0.14, i % 2 ? 0xffffff : 0xbffcff, 0)
    }
  }

  private spinHits() {
    const p = this.pos
    for (const v of this.viruses) {
      if (!v.alive || v.state === 'spawn' || this.atk.hit.has(v)) continue
      if (Math.hypot(v.x - p.x, v.z - p.z) < 2.5 && Math.abs(v.y + 0.7 - (p.y + 0.6)) < 2.1) {
        this.atk.hit.add(v)
        this.hitVirus(v, 1, 7)
      }
    }
    // обычный удар разбивает и ящики вокруг героя (не только удар вниз с прыжка)
    const crates = this.world.spinCrates?.(p)
    if (crates && crates.length) this.onCratesBroken(crates)
  }

  /** приземление с ударом вниз: ударная волна по вирусам рядом */
  private poundViruses() {
    const p = this.pos
    for (const v of this.viruses) {
      if (!v.alive || v.state === 'spawn') continue
      if (Math.hypot(v.x - p.x, v.z - p.z) < 2.8 && Math.abs(v.y - p.y) < 2.4) this.hitVirus(v, 2, 9)
    }
  }

  private hitVirus(v: VirusMob, dmg: number, push: number) {
    const killed = v.hurt(dmg, this.pos.x, this.pos.z, push)
    this.particles.burst(v.x, v.y + 0.8, v.z, 12, 4, [0xffffff, 0xff7ad9, 0xc97aff], 0.18, 0.5, 3, -6)
    this.haptics.pound()
    this.shake = Math.max(this.shake, killed ? 0.5 : 0.3)
    if (killed) this.onVirusKilled(v)
  }

  private stepPlayer(dt: number) {
    const p = this.pos
    const v = this.vel
    const now = this.time
    const canControl = this.mode === 'play' && !this.dialog && !this.teleporting && !this.seq && !this.dead
    const k = this.keys

    // ---- вращение-удар на земле
    if (this.atkCd > 0) this.atkCd -= dt
    if (this.atk.t >= 0) {
      this.atk.t += dt
      const u = this.atk.t / SPIN_T
      if (u >= 1) {
        this.atk.t = -1
        this.atkAngle = 0
        this.atkCd = 0.08
      } else {
        // два быстрых оборота с замедлением в конце (заканчиваем лицом вперёд)
        this.atkAngle = (1 - Math.pow(1 - u, 2.4)) * Math.PI * 4
        if (u > 0.08 && u < 0.86) this.spinHits()
      }
    }

    let ix = 0
    let iz = 0
    if (canControl) {
      ix = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.stick.x + this.padMove.x
      iz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + this.stick.y + this.padMove.y
    }
    const il = Math.hypot(ix, iz)
    if (il > 1) {
      ix /= il
      iz /= il
    }
    const sy = Math.sin(this.camYaw)
    const cy = Math.cos(this.camYaw)
    let wx = -sy * iz + cy * ix
    let wz = -cy * iz - sy * ix
    const hasIn = Math.hypot(wx, wz) > 0.05
    // спринт: Shift (удерживать) / кнопка на экране / RT и L3 на геймпаде
    const sprinting = canControl && hasIn && !this.pounding && (k.has('ShiftLeft') || k.has('ShiftRight') || this.sprintTouch || this.sprintPad)
    this.sprintK += ((sprinting ? 1 : 0) - this.sprintK) * (1 - Math.exp(-7 * dt))
    const maxSp = 8.4 * (1 + 0.62 * this.sprintK)
    const acc = (this.grounded ? (hasIn ? 52 : 40) : hasIn ? 24 : 3) * dt * (1 + 0.7 * this.sprintK)
    if (this.pounding) {
      v.x = 0
      v.z = 0
    } else {
      v.x += clamp(wx * maxSp - v.x, -acc, acc)
      v.z += clamp(wz * maxSp - v.z, -acc, acc)
    }

    const hs = Math.hypot(v.x, v.z)
    if (this.introTurn > 0) {
      this.introTurn -= dt
      this.facing = lerpAngle(this.facing, this.introFace, 1 - Math.exp(-6 * dt))
    } else if (hs > 0.6 && !this.pounding && canControl) {
      this.facing = lerpAngle(this.facing, Math.atan2(v.x, v.z), 1 - Math.exp(-16 * dt))
    }

    // ---- прыжок
    if (canControl && !this.pounding && this.jumpAt > now - 0.13 && (this.grounded || now - this.lastGrounded < 0.1)) {
      // двойной прыжок: второй подряд прыжок — выше и с сальто
      if (now - this.lastLand < 0.24 && this.chain > 0) this.chain = this.chain >= 2 ? 1 : this.chain + 1
      else this.chain = 1
      v.y = [11.6, 15.8][this.chain - 1]
      this.grounded = false
      this.jumping = true
      this.jumpAt = -10
      this.flipping = this.chain === 2
      this.flip = 0
      this.squashV = 6
      this.audio.jump(this.chain === 2 ? 3 : 1)
      this.haptics.jump(this.chain)
      this.particles.burst(p.x, p.y + 0.1, p.z, 6, 2.2, 0xffffff, 0.2, 0.45, 0.8, -2)
    }
    if (!this.jumpHeld && this.jumping && v.y > 5.5 && !this.pounding) {
      v.y = 5.5
      this.jumping = false
    }

    // ---- кнопка удара: в прыжке — удар вниз, на земле — вращение
    if (this.poundQueued && canControl && !this.pounding) {
      if (!this.grounded && p.y - this.groundAt(p.x, p.z, p.y).h > 0.9) {
        this.pounding = true
        this.poundT = 0
        v.y = 0
        this.flipping = false
        this.flip = 0
        this.atk.t = -1
        this.atkAngle = 0
      } else if (this.atk.t < 0 && this.atkCd <= 0) this.startSpin()
    }
    this.poundQueued = false

    // ---- горизонтальное движение
    p.x += (v.x + this.knock.x) * dt
    p.z += (v.z + this.knock.z) * dt
    const kk = Math.exp(-5 * dt)
    this.knock.x *= kk
    this.knock.z *= kk
    this.resolveSolids()

    // ---- границы уровня
    this.world.clampPlayer(p, v)

    // ---- вертикаль
    let g = this.groundAt(p.x, p.z, p.y)
    if (this.grounded) {
      if (p.y - g.h > 0.6) {
        this.grounded = false
        this.lastGrounded = now
      } else {
        p.y = g.h
        v.y = 0
        this.lastGrounded = now
        this.standing = g.c
      }
    }
    if (!this.grounded) {
      this.standing = null
      this.airT += dt
      if (this.pounding) {
        this.poundT += dt
        this.spin += dt * 26
        if (this.poundT > 0.22) v.y = -40
        else v.y = 0
      } else {
        v.y -= (v.y > 0 ? 30 : 42) * dt
        v.y = Math.max(v.y, -46)
      }
      const prevY = p.y
      p.y += v.y * dt
      g = this.groundAt(p.x, p.z, prevY)
      if (v.y <= 0 && p.y <= g.h) {
        p.y = g.h
        this.land(g.c, v.y)
      } else if (v.y > 0 && p.y < g.h) {
        p.y = g.h
      }
      if (this.flipping) {
        this.flip += dt * ((Math.PI * 2) / 0.72)
        if (this.flip >= Math.PI * 2) {
          this.flip = 0
          this.flipping = false
        }
      }
    }

    // вода (река)
    if (p.y < this.world.waterY && !this.inWater) {
      this.inWater = true
      this.particles.burst(p.x, this.world.waterY + 0.1, p.z, 22, 3.5, [0x8feaff, 0xffffff], 0.22, 0.8, 6)
      this.audio.splash()
      this.haptics.splash()
      // упал в воду — рассыпаемся на пиксели, а потом собираемся у берега
      this.startDissolve('water')
      return
    } else if (p.y > this.world.waterY + 0.4) this.inWater = false
    if (p.y < this.world.deathY) this.startDissolve('water')

    // пыль при беге
    if (this.grounded && hs > 5.2) {
      this.dustT -= dt
      if (this.dustT <= 0) {
        this.dustT = 0.13 / (1 + this.sprintK)
        this.particles.emit(p.x - v.x * 0.05, p.y + 0.1, p.z - v.z * 0.05, (Math.random() - 0.5) * 0.8, 0.8, (Math.random() - 0.5) * 0.8, 0.4, 0.22, 0xf3ecd2, -1)
      }
    }
    // обнуление «спина» после приземления
    if (!this.pounding && this.grounded) this.spin = lerp(this.spin, 0, 0.5)
  }

  private land(c: Collider | null, impactVy: number) {
    const p = this.pos
    const v = this.vel
    const now = this.time
    const wasPound = this.pounding
    if (wasPound) {
      const hits = this.world.smashCrates(p, c)
      if (hits.length) this.onCratesBroken(hits)
      this.poundViruses()
    }
    this.standing = c
    this.grounded = true
    this.jumping = false
    this.flipping = false
    this.flip = 0
    this.pounding = false
    this.spin = 0
    this.lastLand = now
    this.lastGrounded = now
    if (c && c.bounce) {
      // гриб приседает, отталкивает героя и пружинит
      this.world.onBounce?.(c, wasPound ? 1.35 : 1, p.x, p.z)
      this.particles.burst(c.x, p.y + 0.5, c.z, 10, 2.4, [0xffe14a, 0xff9ad2, 0xffffff], 0.14, 0.8, 2.2, -2)
      v.y = wasPound ? c.bounce * 1.25 : c.bounce
      this.grounded = false
      this.jumping = false
      this.chain = 0
      this.squash = 0.6
      this.squashV = 0
      this.audio.bounce()
      this.haptics.bounce()
      this.particles.burst(p.x, p.y + 0.1, p.z, 18, 4, [0xff7ac0, 0xffe14a, 0xffffff], 0.22, 0.7, 4)
      return
    }
    v.y = 0
    if (wasPound) {
      this.audio.pound()
      this.haptics.pound()
      this.shake = 0.5
      this.chain = 0
      this.squash = 0.55
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2
        this.particles.emit(p.x, p.y + 0.15, p.z, Math.cos(a) * 6, 1 + Math.random(), Math.sin(a) * 6, 0.55, 0.3, 0xf3ecd2, -3)
      }
    } else if (impactVy < -8) {
      this.audio.land()
      this.haptics.land(-impactVy)
      this.squash = clamp(1 + impactVy * 0.012, 0.7, 1)
      this.particles.burst(p.x, p.y + 0.1, p.z, 8, 2.6, 0xf3ecd2, 0.2, 0.45, 0.6, -2)
    }
    this.squashV = 0
    if (Math.hypot(v.x, v.z) < 1.5) this.chain = 0
  }

  // ---------------------------------------------------------------- ящики
  private onCratesBroken(hits: CrateHit[]) {
    const real = hits.filter((h) => !h.locked)
    if (!real.length) {
      // вращение длится несколько кадров — не спамим подсказкой
      if (this.time - this.lockedCrateAt < 4) return
      this.lockedCrateAt = this.time
      this.audio.bit()
      this.cb.onToast('Этот ящик пока не поддаётся… Может, Филин на холме знает, в чём дело?', 3800)
      return
    }
    for (const h of real) {
      this.particles.burst(h.x, h.y + 0.5, h.z, 30, 5.5, [0xc28d54, 0x8a5a2c, 0xe0b070, 0x6b4423], 0.24, 0.95, 5.5, -16)
      this.particles.burst(h.x, h.y + 0.7, h.z, 14, 4, h.key ? [0xffd84a, 0xfff2a0, 0xffffff] : [0x59e0ff, 0xffffff, 0x9fffd8], 0.15, 0.7, 4.5, -6)
    }
    this.audio.crate()
    this.haptics.pound()
    this.shake = Math.max(this.shake, 0.6)
    if (real.some((h) => h.key)) {
      this.audio.star()
      this.cb.onToast('Из ящика выпал золотой ключ! Подбери его 🗝️', 3200)
    } else if (!this.save.crateHint) {
      // уведомление «Ящик разбит!» — только в самый первый раз, дальше игрок и так знает
      this.save.crateHint = true
      writeSave(this.save)
      this.cb.onToast(`Ящик разбит! Из него посыпались пакеты данных: +${real.reduce((s, h) => s + h.n, 0)} ◆ рядом`, 2600)
    }
  }

  // ---------------------------------------------------------------- квест Филина
  /** передать миру этап квеста и собранные ключи, обновить плашку на экране */
  private syncQuest() {
    const q = this.world?.quest
    if (!q) {
      if (this.lastQuestKey !== 'none') {
        this.lastQuestKey = 'none'
        this.cb.onQuest?.(null)
      }
      return
    }
    q.sync(this.save.quest, this.save.keys, this.save.abducted, this.save.owlTold)
    this.emitQuest()
  }

  private emitQuest() {
    const stage = this.save.quest
    const m = this.save.keys
    const keys: [boolean, boolean, boolean] = [!!(m & 1), !!(m & 2), !!(m & 4)]
    const n = keys.filter(Boolean).length
    let title: string
    let hint: string
    if (this.save.abducted && this.save.owlTold) {
      title = 'Найди зацепки'
      hint = 'Мегавирус унёс всех в небо. Подойди к компьютеру у входа и выбери мир — Зелёная сеть. Собирай ключи: Филин сделает новые пароли'
    } else if (this.save.abducted) {
      title = 'Поговори с Филином'
      hint = 'Куда все пропали? Его домик на холме, на севере — иди к маркеру'
    } else if (stage === 0) {
      title = 'Загляни к Филину'
      hint = 'Деревянная лестница за ярмаркой, на севере, ведёт к его домику'
    } else if (stage === 1 && n < 3) {
      title = `Найди 3 ключа: ${n}/3`
      hint = 'Они спрятаны где-то на ярмарке и вокруг неё. Исследуй всё вокруг!'
    } else if (stage === 1) {
      title = 'Все ключи собраны!'
      hint = 'Отнеси их Филину — иди к маркеру, его домик на холме'
    } else {
      title = 'Путь открыт!'
      hint = 'Вернись к компьютеру у входа — он перенесёт тебя к дому Филина'
    }
    const key = `${stage}|${m}|${this.save.abducted ? 1 : 0}|${this.save.owlTold ? 1 : 0}`
    if (key === this.lastQuestKey) return
    this.lastQuestKey = key
    this.cb.onQuest?.({ stage, keys, title, hint })
  }

  private onKeysCollected(ids: number[]) {
    const q = this.world.quest!
    for (const i of ids) {
      this.save.keys |= 1 << i
      const p = q.keyPos(i)
      this.particles.burst(p.x, p.y, p.z, 28, 5, [0xffd84a, 0xfff2a0, 0xffffff], 0.22, 0.9, 4, -3)
    }
    writeSave(this.save)
    this.audio.star()
    this.haptics.checkpoint()
    const n = [1, 2, 4].filter((b) => this.save.keys & b).length
    this.syncQuest()
    if (n >= 3) {
      this.cb.onToast('Все три ключа у тебя! 🗝️🗝️🗝️ Скорее к Филину — над его домиком горит маркер!', 5200)
    } else this.cb.onToast(`Ключ найден! 🗝️ Собрано ${n} из 3`, 3000)
  }

  /** разговор с Филином закончился: двигаем квест дальше */
  private onOwlTalkEnd(tag: OwlTag) {
    if (tag === 'intro') {
      this.save.quest = 1
      writeSave(this.save)
      this.syncQuest()
      this.cb.onToast('Квест: найди три ключа на ярмарке! 🗝️', 4200)
    } else if (tag === 'truth') {
      this.save.owlTold = true
      writeSave(this.save)
      this.syncQuest()
      this.audio.star()
      this.haptics.checkpoint()
      this.cb.onToast('Компьютер у входа теперь открывает миры! Пока доступна только Зелёная сеть 🌿', 6200)
      this.after(1.2, () => this.cb.onLevelTitle('Спасти друзей', 'Отправляйся в Зелёную сеть'))
    } else if (tag === 'again') {
      this.audio.star()
    } else if (tag === 'finish') {
      this.save.quest = 2
      writeSave(this.save)
      this.syncQuest()
      const pp = this.world.computerPos
      this.particles.burst(pp.x, pp.y + 1.6, pp.z, 60, 7, [0x59e0ff, 0x9fffd8, 0xffffff, 0xb48cff], 0.22, 1.3, 5, -2)
      this.audio.teleport()
      this.haptics.finish()
      this.cb.onToast('Компьютер, через который ты пришёл, включён! Он ждёт тебя у входа на ярмарку ✨', 5200)
    }
  }

  /** маркер цели на экране: к Филину (в начале и когда собраны все ключи) или к компьютеру (когда путь открыт) */
  private updateMarker() {
    let target: THREE.Vector3 | null = null
    let label = ''
    const q = this.world.quest
    if (this.mode === 'play' && !this.cut && !this.seq && !this.teleporting && !this.worldSel && this.level === 'fair' && q) {
      const st = this.save.quest
      if ((this.save.abducted && !this.save.owlTold) || (!this.save.abducted && (st === 0 || (st === 1 && this.save.keys === 7)))) {
        target = q.owlPos.clone()
        target.y += 4.4
        label = 'Филин Бубо'
      } else if (st >= 2 && (!this.save.abducted || this.save.owlTold)) {
        // путь открыт: компьютер у входа (до похищения — к дому Филина, после рассказа Филина — выбор мира)
        target = this.world.computerPos.clone()
        target.y += 3.6
        label = 'Компьютер'
      }
    }
    if (this.mode === 'play' && !this.cut && !this.seq && !this.teleporting && !this.dead && !this.dialog && this.level === 'greennet' && this.wild && !this.save.keshTold) {
      const k = this.npcLists.greennet?.find((q) => q.def.id === 'kesh')
      if (k) {
        target = new THREE.Vector3(k.pos.x, k.pos.y + k.rig.height + 1.8, k.pos.z)
        label = 'Ёж Кеш'
      }
    }
    const tr = this.tr
    if (this.mode === 'play' && !this.cut && !this.seq && !this.teleporting && !this.dead && this.level === 'trail' && tr && this.world.trail) {
      if (!tr.houseDone) {
        const H = this.world.trail.house
        target = new THREE.Vector3(H.x, H.y + 9.5, H.z)
        label = 'Дом Филина'
      } else if (tr.killed >= 3) {
        target = this.world.computerPos.clone()
        target.y += 3.6
        label = 'Компьютер'
      }
    }
    if (!target) {
      if (this.markerKey !== '') {
        this.markerKey = ''
        this.cb.onMarker?.(null)
      }
      return
    }
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    this.camera.updateMatrixWorld()
    const dist = Math.round(Math.hypot(target.x - this.pos.x, target.z - this.pos.z))
    const v = target.clone().project(this.camera)
    const behind = v.z > 1
    let nx = behind ? -v.x : v.x
    let ny = behind ? -v.y : v.y
    const onScreen = !behind && Math.abs(nx) < 0.9 && Math.abs(ny) < 0.82
    if (!onScreen) {
      const k = Math.max(Math.abs(nx) / 0.9, Math.abs(ny) / 0.82, 1e-4)
      nx /= k
      ny /= k
    }
    const x = Math.round((nx * 0.5 + 0.5) * w)
    const y = Math.round((-ny * 0.5 + 0.5) * h)
    const angle = Math.round((Math.atan2(-ny * h, nx * w) * 180) / Math.PI)
    // рядом с целью маркер не нужен
    if (dist < 6 && ((this.level === 'fair' && this.save.quest >= 2) || this.level === 'trail' || this.level === 'greennet')) {
      if (this.markerKey !== '') {
        this.markerKey = ''
        this.cb.onMarker?.(null)
      }
      return
    }
    const key = `${label}|${x}|${y}|${onScreen}|${angle}|${dist}`
    if (key === this.markerKey) return
    this.markerKey = key
    this.cb.onMarker?.({ x, y, onScreen, angle, dist, label })
  }

  /** подсказка «что делать дальше» на ярмарке */
  private fairHint() {
    const st = this.save.quest
    if (this.save.abducted) return this.save.owlTold ? 'Мегавирус унёс всех в небо. Компьютер у входа открывает миры — отправляйся в Зелёную сеть и ищи зацепки!' : 'На площади пусто… Куда все делись? Поговори с Филином — его домик на холме, на севере.'
    if (st === 0) return 'Ярмарка ещё не началась. Собирай пакеты данных, а загляни к Филину — его домик на холме на севере!'
    if (st === 1) return this.save.keys === 7 ? 'Все ключи собраны — неси их Филину!' : 'Найди три ключа для Филина — они спрятаны где-то на ярмарке.'
    return 'Компьютер у входа включён — он перенесёт тебя к дому Филина.'
  }

  /** компьютер на ярмарке: после квеста — дорога дальше, до квеста — закрыт */
  private useFairComputer() {
    if (this.save.abducted && this.save.owlTold) {
      // Филин всё рассказал: компьютер открывает окно «Выбор мира»
      this.openWorldSelect()
      return
    }
    if (this.save.abducted) {
      const cp = this.world.computerPos
      this.audio.gasp()
      this.particles.burst(cp.x, cp.y + 1.6, cp.z, 14, 3, [0x59e0ff, 0xffffff], 0.16, 0.8, 3, -3)
      this.cb.onToast('Компьютер молчит: сигнала нет. Сначала поговори с Филином!', 3600)
      return
    }
    if (this.save.quest >= 2) {
      this.startTeleport('trail')
      return
    }
    const pp = this.world.computerPos
    this.audio.gasp()
    this.particles.burst(pp.x, pp.y + 1.6, pp.z, 14, 3, [0x59e0ff, 0xffffff], 0.16, 0.8, 3, -3)
    this.cb.onToast(
      this.save.quest === 0 ? 'Компьютер не отвечает. Попроси совета у Филина — его домик на холме, на севере.' : 'Компьютер просит пароль. Найди три ключа и отнеси их Филину!',
      3800,
    )
  }

  // ---------------------------------------------------------------- телепорт
  private startTeleport(dest: 'fair' | 'trail' | 'village' | 'green' | 'home' = 'fair') {
    this.teleporting = { t0: this.time }
    this.world.setComputerOn(true)
    this.audio.teleport()
    this.haptics.finish()
    this.cb.onPrompt(null)
    this.promptKey = ''
    const toast: Record<typeof dest, string> = {
      fair: COMPUTER_TOAST,
      trail: 'Компьютер включён! Переносимся к тропе Филина…',
      village: 'Компьютер включён! Возвращаемся в деревню…',
      green: 'Вход в Зелёную сеть… Держись за пакеты данных!',
      home: 'Компьютер включён! Возвращаемся на ярмарку…',
    }
    this.cb.onToast(toast[dest], 2400)
    this.scheduled.push({ t: this.time + 0.95, fn: () => this.cb.onFade(1, 450) })
    const arrive = { fair: () => this.arriveAtFair(), trail: () => this.arriveAtTrail(), village: () => this.arriveAtVillage(), green: () => this.arriveAtGreenNet(), home: () => this.arriveBackAtFair() }
    this.scheduled.push({ t: this.time + 1.5, fn: arrive[dest] })
  }

  /** компьютер ярмарки → тропа к дому Филина */
  private arriveAtTrail() {
    if (!this.teleporting) return
    this.teleporting = null
    this.world.setComputerOn(false)
    this.switchLevel('trail')
    this.initTrail()
    this.arriveAt = this.time
    this.digitize = 1
    this.introTurn = 0.8
    this.audio.star()
    this.cb.onFade(0, 900)
    this.cb.onLevelTitle(this.world.name, 'Добеги до дома на горе!')
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      this.particles.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, Math.cos(a) * 3, 2 + Math.random() * 4, Math.sin(a) * 3, 1, 0.16, i % 2 ? 0x59e0ff : 0xffffff, -2)
    }
    this.after(1.9, () =>
      this.say(TRAIL_INTRO, () => {
        this.cb.onToast(`Беги по тропе к горе! ${this.jumpHint()}`, 4200)
      }),
    )
  }

  /** компьютер на вершине → обратно в деревню: там нас ждёт катсцена «Похищение» */
  private arriveAtVillage() {
    if (!this.teleporting) return
    this.teleporting = null
    this.world.setComputerOn(false)
    this.save.cake = true
    writeSave(this.save)
    this.switchLevel('fair')
    this.startAbduction()
  }

  // ---------------------------------------------------------------- выбор мира (компьютер на ярмарке)
  /** окно «Выбор мира»: игра стоит, курсор свободен для кликов */
  private openWorldSelect() {
    if (this.worldSel) return
    this.worldSel = true
    this.keys.clear()
    this.stick.x = this.stick.y = 0
    this.padMove.x = this.padMove.y = 0
    this.jumpHeld = false
    this.poundQueued = false
    this.sprintTouch = false
    this.vel.x = this.vel.z = 0
    this.promptKey = ''
    this.cb.onPrompt(null)
    this.markerKey = ''
    this.cb.onMarker?.(null)
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.()
    this.audio.star()
    this.haptics.checkpoint()
    this.cb.onWorldSelect?.(true)
  }

  /** закрыть окно выбора мира (Esc / «назад»); quiet — без звука и без возврата курсора (выход в меню) */
  closeWorldSelect(quiet = false) {
    if (!this.worldSel) return
    this.worldSel = false
    this.cb.onWorldSelect?.(false)
    if (!quiet) this.requestLock()
  }

  /** игрок выбрал мир в окне. Открыт только «Зелёная сеть»; остальные пока закрыты (нужны ключи → новые пароли Филина) */
  chooseWorld(id: WorldId) {
    if (!this.worldSel) return
    if (!isWorldUnlocked(id)) {
      this.audio.gasp()
      this.cb.onToast('Этот мир закрыт: Филин забыл пароль. Собирай ключи — и он сделает новые! 🗝️', 3600)
      return
    }
    this.worldSel = false
    this.cb.onWorldSelect?.(false)
    this.requestLock()
    if (id === 'greennet') this.startTeleport('green')
  }

  /** компьютер ярмарки → Зелёная сеть (глобальная локация) */
  private arriveAtGreenNet() {
    if (!this.teleporting) return
    this.teleporting = null
    this.world.setComputerOn(false)
    const first = !this.save.greenNet
    this.save.greenNet = true
    writeSave(this.save)
    this.switchLevel('greennet')
    this.arriveAt = this.time
    this.digitize = 1
    this.introTurn = 0.8
    this.audio.star()
    this.cb.onFade(0, 900)
    this.cb.onLevelTitle(this.world.name, 'Глобальная локация')
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      this.particles.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, Math.cos(a) * 3, 2 + Math.random() * 4, Math.sin(a) * 3, 1, 0.16, i % 2 ? 0x59ffb0 : 0xffffff, -2)
    }
    // прибытие: первый раз — реплики героя, дальше — напоминание о цели (см. KESH_LINES в dialogs.ts)
    if (first) this.after(1.9, () => this.say(GREEN_ARRIVE, () => this.cb.onToast('Подойди к Ежу Кешу у костра и нажми E — он расскажет, что здесь случилось', 5200)))
    else this.after(3.2, () => this.cb.onToast(this.save.keshTold ? 'Найди лягушку Пинг: в последний раз её видели у Озера Пикселей 🐸' : 'Поговори с Ежом Кешем у костра', 4800))
  }

  /** компьютер Зелёной сети → обратно на ярмарку */
  private arriveBackAtFair() {
    if (!this.teleporting) return
    this.teleporting = null
    this.world.setComputerOn(false)
    this.switchLevel('fair')
    this.world.setComputerOn(false)
    this.arriveAt = this.time
    this.digitize = 1
    this.introTurn = 0.8
    this.audio.star()
    this.cb.onFade(0, 900)
    this.cb.onLevelTitle(this.world.name, 'Площадь праздника')
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      this.particles.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, Math.cos(a) * 3, 2 + Math.random() * 4, Math.sin(a) * 3, 1, 0.16, i % 2 ? 0x59e0ff : 0xffffff, -2)
    }
    this.after(3.2, () => this.cb.onToast(this.fairHint(), 5200))
  }

  private arriveAtFair() {
    if (!this.teleporting) return
    // пакеты из обучения попадают в общий счётчик, обучение отмечено как пройденное
    this.save.packets += this.pending
    this.pending = 0
    this.save.tutorialDone = true
    this.session = false
    writeSave(this.save)
    this.teleporting = null
    this.world.setComputerOn(false)
    this.switchLevel('fair')
    this.arriveAt = this.time
    this.digitize = 1
    this.introTurn = 0.8
    this.audio.star()
    this.cb.onFade(0, 900)
    this.cb.onLevelTitle(this.world.name, 'Площадь праздника')
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      this.particles.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, Math.cos(a) * 3, 2 + Math.random() * 4, Math.sin(a) * 3, 1, 0.16, i % 2 ? 0x59e0ff : 0xffffff, -2)
    }
    this.scheduled.push({
      t: this.time + 3.2,
      fn: () => this.cb.onToast('Ярмарка ещё не началась. Загляни к Филину — его домик на холме за ярмаркой, на севере!', 5600),
    })
  }

  // ---------------------------------------------------------------- уровень «Тропа Филина»
  private seqSkipping = false
  private doorV = 0
  private doorTw: { t: number; from: number; to: number; dur: number } | null = null
  private threatK = 0
  private threatTarget = 0

  private virusHooks = {
    ground: (x: number, z: number, y: number) => this.groundAt(x, z, y).h,
    zap: (v: VirusMob) => this.onVirusZap(v),
    died: () => {},
    sfx: {
      charge: () => this.audio.charge(),
      zap: () => this.audio.zap(),
      pop: () => this.audio.pop(),
      hit: () => this.audio.hit(),
      pixels: (up: boolean) => this.audio.pixels(up),
    },
  }

  private after(sec: number, fn: () => void) {
    this.scheduled.push({ t: this.time + sec, fn })
  }
  private curtain(alpha: number, ms: number) {
    this.cb.onCurtain?.(alpha, ms)
  }
  /** реплики героя в сценке; onEnd — когда дочитали */
  private say(lines: Line[], onEnd?: () => void) {
    this.dialog = { npc: null, lines, idx: 0, chars: 0, acc: 0, onEnd }
    this.audio.talkStart()
    this.haptics.talk()
    this.cb.onPrompt(null)
    this.promptKey = ''
    this.emitDialog()
  }
  private attackHint() {
    if (this.inputMode === 'keyboard') return 'X / C — удар: вращение на земле, удар вниз в прыжке.'
    if (this.inputMode === 'gamepad') return `${this.pad.style === 'ps' ? '○' : 'B'} — удар: вращение на земле, удар вниз в прыжке.`
    return 'Кнопка УДАР: вращение на земле, удар вниз в прыжке.'
  }

  private camShot(px: number, py: number, pz: number, lx: number, ly: number, lz: number, kp = 2.4, kl = 3.2, snap = false) {
    if (!this.sceneCam) this.sceneCam = { pos: new THREE.Vector3(px, py, pz), look: new THREE.Vector3(lx, ly, lz), kp, kl, snap: false }
    const c = this.sceneCam
    c.pos.set(px, py, pz)
    c.look.set(lx, ly, lz)
    c.kp = kp
    c.kl = kl
    if (snap) c.snap = true
  }

  private updateSceneCamera(dt: number) {
    const c = this.sceneCam!
    const cam = this.camera
    if (c.snap) {
      c.snap = false
      cam.position.copy(c.pos)
      this.camFocus.copy(c.look)
    } else {
      cam.position.lerp(c.pos, 1 - Math.exp(-c.kp * dt))
      this.camFocus.lerp(c.look, 1 - Math.exp(-c.kl * dt))
    }
    cam.lookAt(this.camFocus)
    this.camDist = cam.position.distanceTo(this.camFocus)
    // в сюжетных сценах у дома Филина он тоже прозрачнеет, если камера за ним / внутри
    if (this.level === 'trail') this.updateFader(dt)
  }

  private beginSeq(id: Seq['id'], phys: boolean, floorY: number, skip: () => void) {
    this.seq = { id, t: 0, phys, skip, floorY, hop: -1, hopY: 0, alarmUntil: -1 }
    this.cutAnim = { speed: 0, look: 0, lookUp: 0, alarmed: false, cheering: false, grounded: true, vy: 0 }
    this.keys.clear()
    this.stick.x = this.stick.y = 0
    this.jumpHeld = false
    this.jumpAt = -10
    this.poundQueued = false
    this.interactQueued = false
    this.sprintTouch = false
    this.cb.onCutscene?.(true)
    this.cb.onPrompt(null)
    this.promptKey = ''
    this.markerKey = ''
    this.cb.onMarker?.(null)
  }

  private endSeq() {
    this.seq = null
    this.sceneCam = null
    this.cutAnim = { speed: 0, look: 0, lookUp: 0, alarmed: false, cheering: false, grounded: true, vy: 0 }
    if (this.alarm) this.alarm.visible = false
    this.cb.onCutscene?.(false)
    this.camEase = 1.8
    this.camOff = 0
    this.camPitch = 0.36
    this.camDistTarget = 8.8
    this.requestLock()
  }

  private walkTo(x: number, z: number, speed: number, done: () => void) {
    if (this.seq) this.seq.walk = { x, z, speed, done }
  }

  /** покадровый сценарий: ходьба, прыжок за тортом, «!» над головой */
  private updateSeq(dt: number) {
    const q = this.seq!
    q.t += dt
    if (q.id === 'abduct') {
      this.updateAbduct(dt)
      return
    }
    const A = this.cutAnim
    const w = q.walk
    let speed = 0
    if (w) {
      const dx = w.x - this.pos.x
      const dz = w.z - this.pos.z
      const d = Math.hypot(dx, dz)
      if (d < 0.1) {
        q.walk = undefined
        w.done()
      } else {
        const st = Math.min(d, w.speed * dt)
        this.pos.x += (dx / d) * st
        this.pos.z += (dz / d) * st
        this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-12 * dt))
        speed = clamp(w.speed / 8.4, 0, 1)
        this.dustT -= dt
        if (this.dustT <= 0 && w.speed > 3) {
          this.dustT = 0.16
          this.particles.emit(this.pos.x, this.pos.y + 0.1, this.pos.z, (Math.random() - 0.5) * 0.8, 0.8, (Math.random() - 0.5) * 0.8, 0.4, 0.2, 0xf3ecd2, -1)
        }
      }
    }
    if (!q.phys) {
      let hy = 0
      if (q.hop >= 0) {
        q.hop += dt
        const u = q.hop / 0.85
        if (u < 1) hy = Math.sin(u * Math.PI) * q.hopY
        else q.hop = -1
      }
      this.pos.y = q.floorY + hy
      this.vel.set(0, 0, 0)
      A.grounded = hy <= 0.001
      A.vy = q.hop >= 0 ? Math.cos((q.hop / 0.85) * Math.PI) * 6 : 0
      A.speed = speed
    } else if (q.id === 'quake') {
      // осматривается по сторонам
      const u = q.t
      A.look = u > 0.6 && u < 2.3 ? Math.sin((u - 0.6) * 3.4) * 0.75 : 0
    }
    // знак «!»
    const al = this.ensureAlarm()
    if (this.time < q.alarmUntil) {
      const pop = clamp(1 - (q.alarmUntil - this.time) / 1.6 + 0.2, 0, 1)
      al.visible = true
      al.position.set(this.pos.x, this.pos.y + 2.35 + Math.sin(q.t * 12) * 0.05, this.pos.z)
      const sc = 0.4 + 0.6 * Math.min(1, pop * 6) + Math.sin(Math.min(1, pop * 6) * Math.PI) * 0.35
      al.scale.set(al.userData.bx * sc, al.userData.by * sc, 1)
    } else al.visible = false
    // торт в доме: парит, вращается, искрится
    const T = this.world.trail
    if (T && q.id === 'house' && T.interior.cakeGroup.visible) {
      const cg = T.interior.cakeGroup
      if (this.cakeFly < 0) {
        cg.rotation.y += dt * 1.4
        cg.position.y = T.interior.cake.y + Math.sin(q.t * 1.6) * 0.14
        this.cakeSpark -= dt
        if (this.cakeSpark <= 0) {
          this.cakeSpark = 0.07
          const a = Math.random() * Math.PI * 2
          const r = 0.9 + Math.random() * 0.9
          this.particles.emit(cg.position.x + Math.cos(a) * r, cg.position.y + 0.4 + Math.random() * 1.4, cg.position.z + Math.sin(a) * r, 0, 0.6 + Math.random(), 0, 1.1, 0.09, Math.random() < 0.5 ? 0xffffff : 0xffc2dc, 0)
        }
      } else {
        // торт улетает в руки герою и исчезает
        this.cakeFly += dt
        const u = clamp(this.cakeFly / 0.4, 0, 1)
        const tgt = new THREE.Vector3(this.pos.x, this.pos.y + 1.7, this.pos.z)
        cg.position.lerp(tgt, 1 - Math.exp(-14 * dt))
        cg.scale.setScalar(Math.max(0.001, 1 - u))
        cg.rotation.y += dt * 9
        if (u >= 1) {
          this.cakeFly = -1
          cg.visible = false
          cg.scale.setScalar(1)
          this.audio.star()
          this.haptics.checkpoint()
          this.particles.burst(this.pos.x, this.pos.y + 1.7, this.pos.z, 34, 5, [0xffc2dc, 0xffffff, 0xffe14a, 0xff8fc0], 0.2, 0.9, 4, -3)
          this.cb.onToast('🎂 Торт у Лугакома!', 2600)
        }
      }
    }
    // дверь
    if (this.doorTw) {
      const d = this.doorTw
      d.t += dt
      const u = clamp(d.t / d.dur, 0, 1)
      this.doorV = lerp(d.from, d.to, u * u * (3 - 2 * u))
      T?.house.setDoor(this.doorV)
      if (u >= 1) this.doorTw = null
    }
  }
  private cakeFly = -1
  private cakeSpark = 0

  private setDoorTo(to: number, dur: number) {
    this.doorTw = { t: 0, from: this.doorV, to, dur }
  }

  /** землетрясение: дрожь камеры, пыль, гул */
  private updateQuake(dt: number) {
    this.quake += (this.quakeTarget - this.quake) * (1 - Math.exp(-(this.quakeTarget > this.quake ? 6 : 2.2) * dt))
    if (this.quakeTarget === 0 && this.quake < 0.01) this.quake = 0
    if (this.quake > 0.25 && this.mode === 'play') {
      this.quakeDust -= dt
      if (this.quakeDust <= 0) {
        this.quakeDust = 0.035
        const p = this.pos
        for (let i = 0; i < 2; i++)
          this.particles.emit(p.x + (Math.random() - 0.5) * 18, p.y + 5 + Math.random() * 5, p.z + (Math.random() - 0.8) * 16, 0, -1, 0, 1.7, 0.13 + Math.random() * 0.22, Math.random() < 0.5 ? 0x9a8a78 : 0xcdbd9e, -5)
      }
    }
  }

  // ---------- вход на уровень и выход
  private initTrail() {
    const T = this.world.trail!
    this.clearViruses()
    this.tr = { quakeDone: false, houseDone: false, killed: 0, hp: 3 }
    this.hurtT = 0
    this.seq = null
    this.sceneCam = null
    this.quake = this.quakeTarget = 0
    this.doorV = 0
    this.doorTw = null
    this.cakeFly = -1
    this.threatK = this.threatTarget = 0
    this.giantT = 0
    T.house.setSolid(false)
    T.interior.show(false)
    T.interior.setCake(true)
    T.giant.show(false)
    T.endComputer.show(false, 0)
    T.setThreat(0)
    T.setCamFlip(false)
    T.setCliffWall(false)
    T.house.setDoor(0)
    this.viruses = T.virusHomes.map((h) => {
      const v = new VirusMob(h, this.virusHooks)
      v.addTo(this.world.group)
      this.world.colliders.push(v.collider)
      return v
    })
    this.cb.onHearts?.(null)
    this.setObjective()
  }

  private clearViruses() {
    for (const v of this.viruses) v.dispose()
    this.viruses = []
    for (const w of Object.values(this.worlds)) if (w) w.colliders = w.colliders.filter((c) => !c.mob)
  }

  private clearTrail() {
    this.clearViruses()
    this.tr = null
    this.seq = null
    this.sceneCam = null
    this.quake = this.quakeTarget = 0
    this.doorTw = null
    this.abortDead()
    this.scheduled.length = 0
    this.hurtT = 0
    this.atk.t = -1
    this.cb.onHearts?.(null)
    this.cb.onObjective?.(null)
    this.cb.onCutscene?.(false)
    this.cb.onCurtain?.(0, 0)
    this.cb.onDialog(null)
    this.dialog = null
    if (this.alarm) this.alarm.visible = false
    const T = this.worlds.trail?.trail
    if (T) {
      T.interior.show(false)
      T.giant.show(false)
      T.setThreat(0)
      T.setCamFlip(false)
      T.setCliffWall(false)
    }
    this.rig.root.visible = true
  }

  private setObjective() {
    const tr = this.tr
    if (!tr) {
      this.cb.onObjective?.(null)
      return
    }
    if (!tr.houseDone) {
      this.cb.onObjective?.({
        title: 'Добраться до дома Филина',
        hint: tr.quakeDone ? 'Прыгай по платформам вверх — дом стоит на вершине горы!' : 'Дом Филина на горе, в конце тропы. Скорее!',
      })
    } else if (tr.killed < 3) {
      this.cb.onObjective?.({ title: 'Победи мини-вирусов', hint: `Когда вирус краснеет — отбегай! ${this.attackHint()} На них даже можно стоять.`, count: { n: tr.killed, of: 3 } })
    } else {
      this.cb.onObjective?.({ title: 'Беги к компьютеру!', hint: 'Он перенесёт тебя обратно в деревню.' })
    }
  }

  // ---------- триггеры сюжета и вирусы
  private updateTrailFlow(dt: number) {
    const T = this.world.trail
    if (!T || this.level !== 'trail') return
    const tr = this.tr
    const P = this.pos
    const ok = this.mode === 'play' && !this.dead && !this.seq
    for (const v of this.viruses) v.update(dt, this.time, P, ok, T.arena)
    // вирус в небе: плывёт, небо темнеет
    if (T.giant.group.visible) {
      this.giantT += dt
      T.giant.group.position.set(T.giant.base.x + this.giantT * 4.5, T.giant.base.y + Math.sin(this.giantT * 0.3) * 2, T.giant.base.z + this.giantT * 1.6)
    }
    if (Math.abs(this.threatK - this.threatTarget) > 0.002) {
      this.threatK += (this.threatTarget - this.threatK) * (1 - Math.exp(-0.9 * dt))
      T.setThreat(this.threatK)
    }
    if (this.doorTw && !this.seq) {
      this.doorTw.t += dt
      const u = clamp(this.doorTw.t / this.doorTw.dur, 0, 1)
      this.doorV = lerp(this.doorTw.from, this.doorTw.to, u)
      T.house.setDoor(this.doorV)
      if (u >= 1) this.doorTw = null
    }
    if (this.mode !== 'play' || !tr || this.seq || this.dialog || this.teleporting || this.dead || !this.grounded) return
    if (!tr.quakeDone && T.quakeAt(P)) this.startQuakeScene()
    else if (!tr.houseDone && T.house.near(P)) this.startHouseScene()
  }

  // ---------- сцена 1: землетрясение на уступе
  private startQuakeScene() {
    const tr = this.tr!
    tr.quakeDone = true
    this.beginSeq('quake', true, this.pos.y, () => this.endQuakeScene())
    this.vel.x = this.vel.z = 0
    this.quakeTarget = 1
    this.audio.rumble(7)
    this.haptics.pound()
    this.after(0.5, () => {
      if (!this.seq) return
      this.seq.alarmUntil = this.time + 1.7
      this.cutAnim.alarmed = true
      this.audio.gasp()
      this.haptics.bounce()
    })
    this.after(2.2, () =>
      this.say(TRAIL_QUAKE, () => {
        this.cutAnim.alarmed = false
        // камера поднимается и показывает гору с дорожкой из платформ
        const P = this.pos
        const D = this.world.trail!.dirAt(P)
        // камера уходит за спину и чуть вбок, поднимается и смотрит вдоль тропы — на гору с дорожкой из платформ
        this.camShot(P.x - D.x * 9 + D.z * 4.6, P.y + 2.4, P.z - D.z * 9 - D.x * 4.6, P.x + D.x * 75 - D.z, P.y + 20, P.z + D.z * 75 + D.x, 1.1, 1.3)
        this.after(3.0, () => (this.quakeTarget = 0))
        this.after(4.4, () => this.endQuakeScene())
      }),
    )
  }

  private endQuakeScene() {
    this.quakeTarget = 0
    this.endSeq()
    this.setObjective()
    this.cb.onToast(`Поднимайся по платформам на гору! ${this.jumpHint()}`, 4600)
  }

  // ---------- сцена 2: дом Филина, торт, землетрясение, вирус в небе, мини-вирусы
  private startHouseScene() {
    const T = this.world.trail!
    const H = T.house
    this.beginSeq('house', false, H.y, () => this.finishHouseScene(true))
    // камера сбоку, но дом в это время не должен быть прозрачным (ни на входе, ни у двери)
    H.setSolid(true)
    this.vel.set(0, 0, 0)
    this.camShot(H.doorStand.x + 6, H.y + 3.2, H.doorStand.z + 10, H.doorStand.x, H.y + 2.3, H.doorStand.z, 2.2, 3)
    this.walkTo(H.doorStand.x, H.doorStand.z + 0.4, 4.4, () => {
      this.setDoorTo(1, 1.0)
      this.audio.door()
      this.after(1.0, () => this.walkTo(H.doorStand.x, H.doorStand.z - 1.3, 3.4, () => {}))
      this.after(1.55, () => this.curtain(1, 350))
      this.after(2.1, () => this.enterInterior())
    })
  }

  private enterInterior() {
    const T = this.world.trail!
    const I = T.interior
    const q = this.seq
    if (!q) return
    I.show(true)
    I.setCake(true)
    I.cakeGroup.position.copy(I.cake)
    I.cakeGroup.scale.setScalar(1)
    this.cakeFly = -1
    q.floorY = I.enter.y
    this.pos.copy(I.enter)
    this.facing = Math.PI / 2
    // комната закрыта стенами и потолком: камера стоит ВНУТРИ, сбоку — в передней части комнаты,
    // в кадре дверь, герой, торт и потолок (ничего не прозрачное)
    this.camShot(...I.at(5.0, 3.0, 4.6).toArray(), ...I.at(-3.0, 1.9, 0.4).toArray(), 2, 2, true)
    this.curtain(0, 500)
    this.after(0.9, () => {
      this.camShot(...I.at(4.6, 3.0, 4.6).toArray(), ...I.at(-1.0, 1.8, 0.2).toArray(), 0.8, 1.6)
      this.walkTo(I.stand.x, I.stand.z, 2.8, () => this.cakeMoment())
    })
  }

  private cakeMoment() {
    const I = this.world.trail!.interior
    const q = this.seq
    if (!q) return
    this.facing = Math.atan2(I.cake.x - this.pos.x, I.cake.z - this.pos.z)
    this.cutAnim.lookUp = -0.4
    this.cutAnim.cheering = false
    this.say(TRAIL_CAKE_FOUND, () => {
      // прыжок за тортом
      q.hop = 0
      q.hopY = 1.95
      this.audio.jump(1)
      this.after(0.4, () => {
        this.cakeFly = 0
      })
      this.after(1.3, () => {
        this.cutAnim.lookUp = 0
        this.say(TRAIL_CAKE_TAKEN, () => this.houseQuake())
      })
    })
  }

  private houseQuake() {
    const q = this.seq
    if (!q) return
    this.quakeTarget = 1
    this.audio.rumble(5)
    q.alarmUntil = this.time + 1.7
    this.cutAnim.alarmed = true
    this.audio.gasp()
    this.haptics.pound()
    this.after(1.0, () =>
      this.say(TRAIL_QUAKE2, () => {
        this.cutAnim.alarmed = false
        this.curtain(1, 350)
        this.after(0.55, () => this.exitHouse())
      }),
    )
  }

  private exitHouse() {
    const T = this.world.trail!
    const H = T.house
    const q = this.seq
    if (!q) return
    T.interior.show(false)
    q.floorY = H.y
    this.pos.set(H.exit.x, H.y, H.exit.z)
    this.facing = 0
    this.doorV = 1
    T.house.setDoor(1)
    this.setDoorTo(1, 0.01)
    this.quakeTarget = 0.3
    this.after(1.6, () => (this.quakeTarget = 0))
    this.cutAnim.lookUp = -0.3
    const P = this.pos
    this.camShot(P.x + 5.2, P.y + 1.9, P.z - 0.4, P.x, P.y + 1.2, P.z, 3, 4, true)
    this.curtain(0, 600)
    T.giant.show(true)
    this.giantT = 0
    this.threatTarget = 1
    this.audio.rumble(3)
    // камера уходит от героя к небу — там огромный вирус
    this.after(1.1, () => {
      const g = T.giant.group.position
      this.camShot(P.x + 5.2, P.y + 2.1, P.z - 0.4, g.x * 0.85 + P.x * 0.15, g.y - 8, g.z * 0.85, 1.5, 1.0)
      q.alarmUntil = this.time + 1.7
      this.cutAnim.alarmed = true
      this.audio.gasp()
    })
    this.after(3.4, () => this.say(TRAIL_SKY, () => this.spawnMinis()))
  }

  private spawnMinis() {
    const T = this.world.trail!
    const H = T.house
    this.cutAnim.alarmed = false
    this.cutAnim.lookUp = 0
    this.camShot(H.exit.x + 8.5, H.y + 5.2, H.exit.z - 5, 0.5, H.y + 0.8, -238, 1.6, 2.2)
    this.viruses.forEach((v, i) => {
      this.after(0.3 + i * 0.55, () => v.spawnIn())
    })
    this.after(3.4, () => this.say(TRAIL_MINIS, () => this.finishHouseScene(false)))
  }

  private finishHouseScene(skipped: boolean) {
    const tr = this.tr
    const T = this.world.trail
    if (!tr || !T) return
    const H = T.house
    tr.houseDone = true
    H.setSolid(false)
    T.interior.show(false)
    T.interior.setCake(false)
    T.giant.show(true)
    this.threatTarget = 1
    this.threatK = Math.max(this.threatK, skipped ? 1 : 0)
    T.setThreat(this.threatK)
    this.quake = this.quakeTarget = 0
    this.pos.set(H.start.x, H.y, H.start.z)
    this.vel.set(0, 0, 0)
    this.facing = 0
    this.grounded = true
    this.standing = null
    this.doorTw = null
    this.doorV = 1
    H.setDoor(1)
    this.after(2.5, () => this.setDoorTo(0, 1.2))
    for (const v of this.viruses) if (skipped || v.state === 'hidden') v.appearNow()
    T.endComputer.show(true, this.time)
    this.audio.teleport()
    this.particles.burst(this.world.computerPos.x, this.world.computerPos.y + 1.6, this.world.computerPos.z, 50, 6, [0x59e0ff, 0x9fffd8, 0xffffff, 0xb48cff], 0.22, 1.2, 5, -2)
    this.save.cake = true
    writeSave(this.save)
    this.checkpoint = 4
    tr.hp = 3
    this.hurtT = 0
    this.cb.onHearts?.({ hp: 3, max: 3 })
    this.endSeq()
    // камера разворачивается: дальше герой бежит назад по опушке — к вирусам и компьютеру
    T.setCamFlip(true)
    // торт взят: с края обрыва больше не спрыгнуть — невидимая стена
    T.setCliffWall(true)
    this.camYaw = Math.PI
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.snapCam = true
    this.setObjective()
    this.cb.onToast('Появился компьютер! Победи 3 мини-вирусов и беги к нему 💻', 5200)
  }

  // ---------------------------------------------------------------- катсцена «Похищение»
  // Деревня собралась на площади встречать Лугакома с тортом. Небо темнеет, над площадью раскрывается
  // гигантский спиральный портал, из него выплывает мегавирус, воронка поднимает жителей в небо.
  // Лугаком бросается спасать Клика, но не успевает. Портал схлопывается, площадь пуста.
  // Режиссёр — чистая функция времени abd.t (оно замирает во время диалогов и замедляется в слоу-мо).

  private getPortalFx(): PortalFx {
    if (!this.portalFx) {
      this.portalFx = buildPortalFx()
      this.scene.add(this.portalFx.group)
      const q = new THREE.Mesh(
        new THREE.PlaneGeometry(9, 5),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }),
      )
      q.position.z = -0.6
      q.renderOrder = 999
      q.frustumCulled = false
      q.visible = false
      this.camera.add(q)
      this.flashQuad = q
    }
    return this.portalFx
  }

  private startAbduction() {
    const fx = this.getPortalFx()
    const list = this.npcs.filter((n) => n.def.id !== 'owl-boss')
    list.sort((a, b) => (a.def.id === 'klik' ? -1 : b.def.id === 'klik' ? 1 : 0))
    const N = list.length
    const npcs: AbdNpc[] = list.map((n, i) => {
      // кольцо вокруг сцены; с южной стороны — проход для Лугакома
      const ang = rad(210 + (i / Math.max(1, N - 1)) * 300)
      const r = i === 0 ? 8.6 : i % 2 ? 11.2 : 8.6
      const ox = Math.sin(ang) * r
      const oz = -Math.cos(ang) * r
      return {
        n,
        ox,
        oz,
        base: n.rig.root.scale.x,
        t0: 0,
        a1: 0.6 + Math.random() * 0.5,
        a2: 8 + Math.random() * 3,
        spin: i % 2 ? 1 : -1,
        ph: Math.random() * 6.28,
        gone: false,
        orig: { x: n.pos.x, y: n.pos.y, z: n.pos.z },
      }
    })
    // порядок вознесения: Клика — в нужный момент, остальные вперемешку друг за другом
    const rest = npcs.filter((a) => a.n.def.id !== 'klik')
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[rest[i], rest[j]] = [rest[j], rest[i]]
    }
    rest.forEach((a, j) => (a.t0 = AB.lift0 + j * 0.27))
    const klik = npcs.find((a) => a.n.def.id === 'klik') ?? null
    if (klik) {
      klik.t0 = AB.klik
      klik.a1 = 0.9
      klik.a2 = 15.3
    }
    for (const a of npcs) {
      const n = a.n
      n.abd = true
      n.plate.visible = false
      n.chat?.forEach((b) => (b.visible = false))
      n.bubbles.forEach((set) => set.forEach((b) => (b.visible = false)))
      const g = this.world.terrain(a.ox, a.oz)
      n.rig.root.visible = true
      n.rig.root.rotation.order = 'YXZ'
      n.rig.root.position.set(a.ox, g, a.oz)
      n.yaw = Math.atan2(0 - a.ox, 16 - a.oz)
      n.rig.root.rotation.set(0, n.yaw, 0)
    }
    const cake = buildCakeProp()
    cake.scale.setScalar(0.42)
    this.rig.root.add(cake)
    const sky = (this.world.sky.material as THREE.ShaderMaterial).uniforms
    const fogC = new THREE.Color(this.world.fog.color)
    this.abd = {
      t: 0,
      rt: 0,
      ts: 1,
      fx,
      cake,
      npcs,
      klik,
      cues: new Set(),
      dark: 0,
      cakeMode: 'hand',
      cakeVy: 0,
      tilt: 0,
      reach: 0,
      shake: 0,
      flashA: 0,
      lastStrike: -1,
      vanishSfx: 0,
      rtFinal: 0,
      snap: true,
      shot: -1,
      cam: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55, roll: 0 },
      want: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55, roll: 0, soft: 12 },
      saved: {
        fog: fogC,
        hemi: this.hemi.color.clone(),
        sky: { top: sky.top.value.clone(), mid: sky.mid.value.clone(), bot: sky.bot.value.clone() },
      },
      L: new THREE.Vector3(0, 0, 26),
      Q: new THREE.Vector3(),
      J: new THREE.Vector3(),
      R: new THREE.Vector3(),
      done: false,
    }
    this.world.showPackets?.(false)
    fx.group.visible = true
    fx.setOpen(0)
    fx.setPower(0)
    fx.setVirus(0, 0)
    fx.setShock(-1)
    // точки траектории героя
    const a = this.abd
    const K = klik ? new THREE.Vector3(klik.ox, 0, klik.oz) : new THREE.Vector3(-4.3, 0, 7.4)
    const S = new THREE.Vector3(0, 0, 13.5)
    const dir = K.clone().sub(S).setY(0).normalize()
    a.J.copy(K).addScaledVector(dir, -1.9)
    a.Q.copy(K).addScaledVector(dir, -0.2)
    a.R.copy(a.Q).add(new THREE.Vector3(a.Q.x, 0, a.Q.z).normalize().multiplyScalar(3.4))
    this.beginSeq('abduct', false, 0, () => this.finishAbduction(true))
    this.dialog = null
    this.cb.onDialog(null)
    this.pos.set(0, 0, 26)
    this.facing = Math.PI
    this.vel.set(0, 0, 0)
    this.grounded = true
    this.digitize = 0
    this.arriveAt = -1
    this.rig.root.visible = true
    this.camEase = 0
    this.cutAnim.cheering = true
    this.audio.setMusicLevel(MUSIC_BASE)
    this.cb.onFade(0, 1700)
    this.cb.onCurtain?.(0, 0)
    this.cb.onLevelTitle(this.world.name, 'Торжественное возвращение')
  }

  /** ось портала наклонена к площади: точка на оси на высоте y (мировая) */
  private abdAxis(y: number, out: THREE.Vector3) {
    return out.set(0, y, -y * Math.tan(AB.TH) * sm01(0, 8, y))
  }

  /** траектория унесённого жителя: подъём по наклонной воронке по спирали, τ — секунды с начала подъёма */
  private abdNpcPath(a: AbdNpc, tau: number, out: THREE.Vector3) {
    const y = a.a1 * tau + a.a2 * tau * tau
    const ang = a.spin * (0.5 * tau + 0.55 * tau * tau)
    const sh = lerp(1, 0.16, sm01(0.2, 2.2, tau))
    const c = Math.cos(ang)
    const s = Math.sin(ang)
    const ox = (a.ox * c - a.oz * s) * sh
    const oz = (a.ox * s + a.oz * c) * sh
    this.abdAxis(y, out)
    out.x += ox
    out.z += oz
    out.y = y + this.world.terrain(a.ox, a.oz)
    return out
  }

  private abdUpdateNpcs(t: number, rt: number) {
    const a = this.abd!
    const L = a.L
    const tmp = new THREE.Vector3()
    const alarm = t > AB.alarm
    const look = t > AB.dark0
    a.npcs.forEach((p) => {
      if (p.gone) return
      const rig = p.n.rig
      const tau = t - p.t0
      const ph = p.ph
      if (tau < 0) {
        // стоят в кольце: радуются Лугакому, потом замирают, боятся и показывают на небо
        const g = this.world.terrain(p.ox, p.oz)
        let hop = 0
        if (!look) hop = Math.abs(Math.sin(rt * 5.5 + ph)) * 0.32
        else if (alarm) hop = Math.abs(Math.sin(rt * 13 + ph)) * 0.06
        rig.root.position.set(p.ox + (alarm ? Math.sin(rt * 30 + ph) * 0.04 : 0), g + hop, p.oz)
        const wantYaw = look ? Math.atan2(-p.ox, 16 - p.oz) : Math.atan2(L.x - p.ox, L.z - p.oz)
        p.n.yaw = lerpAngle(p.n.yaw, wantYaw, 0.1)
        rig.root.rotation.set(0, p.n.yaw, 0)
        const cheer = !look
        rig.armL.rotation.z = lerp(rig.armL.rotation.z, cheer ? 2.5 + Math.sin(rt * 11 + ph) * 0.3 : alarm ? 1.7 + Math.sin(rt * 16 + ph) * 0.15 : 0.3, 0.2)
        rig.armR.rotation.z = lerp(rig.armR.rotation.z, cheer ? -(2.5 + Math.sin(rt * 11 + ph + 1) * 0.3) : alarm ? -(1.7 + Math.sin(rt * 16 + ph) * 0.15) : -0.3, 0.2)
        rig.head.rotation.x = lerp(rig.head.rotation.x, look ? -0.55 : -0.1, 0.12)
        rig.head.rotation.y = lerp(rig.head.rotation.y, 0, 0.1)
        if (rig.tail) rig.tail.rotation.z = Math.sin(rt * 9 + ph) * 0.3
        return
      }
      this.abdNpcPath(p, tau, tmp)
      const h = tmp.y
      // отрывается от земли
      const lift = sm01(0, 0.35, tau)
      rig.root.position.set(tmp.x, tmp.y, tmp.z)
      // болтанка: крутится вокруг оси и кувыркается, машет руками и ногами
      const spinY = p.n.yaw + p.spin * tau * (2.2 + tau * 2.6)
      rig.root.rotation.set(Math.sin(tau * 3 + ph) * 0.55 * lift, spinY, Math.cos(tau * 2.4 + ph) * 0.5 * lift)
      rig.armL.rotation.z = 2.4 + Math.sin(tau * 15 + ph) * 0.5
      rig.armR.rotation.z = -(2.4 + Math.sin(tau * 15 + ph + 1.7) * 0.5)
      rig.armL.rotation.x = Math.sin(tau * 11 + ph) * 0.6
      rig.armR.rotation.x = Math.cos(tau * 12 + ph) * 0.6
      if (rig.legs.length === 2) {
        rig.legs[0].rotation.x = Math.sin(tau * 16 + ph) * 0.9
        rig.legs[1].rotation.x = -Math.sin(tau * 16 + ph) * 0.9
      }
      rig.head.rotation.x = -0.35
      if (rig.tail) rig.tail.rotation.z = Math.sin(tau * 9 + ph) * 0.6
      // уменьшается у самого портала и пропадает во вспышке
      const far = PORTAL_Y * Math.cos(AB.TH)
      const sc = 1 - sm01(far * 0.55, far * 0.92, h)
      rig.root.scale.setScalar(Math.max(0.0001, p.base * Math.max(0.0001, sc)))
      if (h > far * 0.92 || tau > 6) {
        p.gone = true
        rig.root.visible = false
        const w = tmp.clone()
        this.particles.burst(w.x, w.y, w.z, 14, 6, [0xffffff, 0xd8b8ff, 0x9af4ff], 0.5, 1.2, 4, 0)
        if (rt - a.vanishSfx > 0.35) {
          a.vanishSfx = rt
          this.audio.pixels(true)
        }
      }
    })
  }

  /** герой: весь его путь как функция времени */
  private abdHero(t: number, dt: number) {
    const a = this.abd!
    const A = this.cutAnim
    const P = this.pos
    const K = a.klik ? new THREE.Vector3(a.klik.ox, 0, a.klik.oz) : new THREE.Vector3(-4.3, 0, 7.4)
    A.cheering = false
    A.alarmed = false
    A.lookUp = 0
    A.look = 0
    A.speed = 0
    A.grounded = true
    A.vy = 0
    a.reach = 0
    let tilt = 0
    let y = 0
    let face = this.facing
    let x = 0
    let z = 13.5
    if (t < AB.walk0) {
      z = 26
      face = Math.PI
      A.cheering = !this.dialog
    } else if (t < AB.walk1) {
      const u = (t - AB.walk0) / (AB.walk1 - AB.walk0)
      z = lerp(26, 13.5, u)
      face = Math.PI
      A.cheering = true
    } else if (t < AB.run0) {
      face = Math.PI
      A.cheering = t < AB.dlg1 + 0.3 && !this.dialog && t < AB.dark0 - 0.4
      if (t > AB.dark0 + 0.6) A.lookUp = -0.55 * sm01(AB.dark0 + 0.6, AB.dark0 + 1.5, t)
      if (t > AB.alarm && t < AB.alarm + 1.6) A.alarmed = true
      if (t > AB.virus0) A.alarmed = true
    } else if (t < AB.jump0) {
      // бег к Клику
      const u = clamp((t - AB.run0) / (AB.jump0 - AB.run0), 0, 1)
      const e = u * (2 - u) * 0.85 + u * 0.15
      x = lerp(0, a.J.x, e)
      z = lerp(13.5, a.J.z, e)
      face = Math.atan2(K.x - x, K.z - z)
      A.speed = 1
      A.lookUp = -0.25
    } else if (t < AB.jump1) {
      // прыжок: рука тянется к Клику
      const u = (t - AB.jump0) / (AB.jump1 - AB.jump0)
      const d = 1.9 - 1.75 * Math.sqrt(u)
      const dir = K.clone().sub(a.J).setY(0).normalize()
      x = K.x - dir.x * d
      z = K.z - dir.z * d
      y = 1.6 * (1 - (2 * u - 1) * (2 * u - 1))
      face = Math.atan2(K.x - x, K.z - z)
      A.grounded = false
      A.vy = u < 0.5 ? 5 : -4
      a.reach = 1
      A.lookUp = -0.4
    } else if (t < AB.blow1) {
      // приземлился и тут же отброшен ветром назад
      const u = (t - AB.jump1) / (AB.blow1 - AB.jump1)
      const e = 1 - (1 - u) * (1 - u)
      x = lerp(a.Q.x, a.R.x, e)
      z = lerp(a.Q.z, a.R.z, e)
      y = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI) * 0.9
      face = Math.atan2(-x, -z)
      A.grounded = y < 0.02
      A.vy = -2
      tilt = -1.35 * sm01(0.05, 0.85, u)
      a.reach = 0.7 * (1 - u)
      A.alarmed = true
    } else if (t < AB.stand0) {
      x = a.R.x
      z = a.R.z
      face = Math.atan2(-x, -z)
      const up = sm01(AB.prop0, AB.prop0 + 1.4, t)
      tilt = lerp(-1.35, -0.42, up)
      a.reach = up
      A.lookUp = -0.5 * up
      A.alarmed = up < 0.5
    } else if (t < AB.final0) {
      x = a.R.x
      z = a.R.z
      face = Math.atan2(-x, -z)
      const u = sm01(AB.stand0, AB.stand1, t)
      tilt = lerp(-0.42, 0, u)
      a.reach = 1 - u
      A.lookUp = -0.55
    } else {
      x = a.R.x
      z = a.R.z
      A.lookUp = -0.6
      // смотрит вверх, на отдаляющуюся камеру
      const c = this.camera.position
      face = Math.atan2(c.x - x, c.z - z)
    }
    P.set(x, y + this.world.terrain(x, z), z)
    this.facing = lerpAngle(this.facing, face, 1 - Math.exp(-(t > AB.jump0 ? 22 : 8) * dt))
    a.tilt = tilt
    a.L.copy(P)
  }

  /** поза поверх обычной анимации: руки тянутся вверх, герой падает на спину, торт над головой */
  private abdPose() {
    const a = this.abd!
    const r = this.rig
    r.root.rotation.x = a.tilt
    r.root.position.y += 0.46 * Math.abs(Math.sin(a.tilt))
    if (a.reach > 0.01) {
      const k = Math.min(1, a.reach) * 0.85
      const w = Math.sin(this.time * 17) * 0.08
      r.armL.rotation.x = lerp(r.armL.rotation.x, -2.75 + w, k)
      r.armR.rotation.x = lerp(r.armR.rotation.x, -2.75 - w, k)
      r.armL.rotation.z = lerp(r.armL.rotation.z, 0.22, k)
      r.armR.rotation.z = lerp(r.armR.rotation.z, -0.22, k)
    }
    // торт: над головой, пока радуется; у груди, пока говорит
    if (a.cakeMode === 'hand') {
      const over = this.cutAnim.cheering
      a.cake.position.lerp(over ? CAKE_UP : CAKE_HOLD, 0.2)
      a.cake.rotation.y += 0.02
    }
  }

  /** небо, свет и туман: k — «грозовость» 0..1, flash — вспышка */
  private setStorm(k: number, flash: number) {
    const a = this.abd
    const sv = (this.world.sky.material as THREE.ShaderMaterial).uniforms
    if (!a) return
    sv.top.value.copy(a.saved.sky.top).lerp(STORM.top, k * 0.95).lerp(STORM.flash, clamp(flash * 0.35, 0, 0.7))
    sv.mid.value.copy(a.saved.sky.mid).lerp(STORM.mid, k * 0.9).lerp(STORM.flash, clamp(flash * 0.4, 0, 0.7))
    sv.bot.value.copy(a.saved.sky.bot).lerp(STORM.bot, k * 0.9).lerp(STORM.flash, clamp(flash * 0.4, 0, 0.7))
    this.hemi.intensity = 1.45 * (1 - 0.74 * k) + flash * 1.1
    this.hemi.color.copy(a.saved.hemi).lerp(STORM.hemi, k)
    this.sun.intensity = 2.4 * (1 - 0.88 * k) + flash * 1.6
    const f = this.scene.fog as THREE.Fog | null
    if (f) {
      f.color.copy(a.saved.fog).lerp(STORM.fog, k * 0.85)
      const base = this.world.fog
      f.near = base.near * (1 - 0.45 * k)
      f.far = base.far * (1 - 0.35 * k)
    }
  }

  private shout(line: Line, sec = 2.4) {
    const who = line.who
    this.cb.onDialog({
      name: who ? who.name : 'Лугаком',
      species: who ? who.species : 'Енот',
      color: who ? who.color : '#7fb0ff',
      shown: line.t,
      full: line.t,
      done: true,
      page: 1,
      pages: 1,
      me: !who,
      auto: true,
    })
    this.shoutUntil = this.time + sec
    this.audio.blip(who ? 880 : 700)
  }

  private abdCue(id: string, at: number, fn: () => void) {
    const a = this.abd!
    if (a.t >= at && !a.cues.has(id)) {
      a.cues.add(id)
      fn()
    }
  }

  private updateAbduct(dt: number) {
    const a = this.abd
    const q = this.seq
    if (!a || !q || a.done) return
    a.rt += dt
    // время сцены: стоит на диалогах, замедляется в прыжке
    const wantTs = 1 - 0.62 * sm01(AB.jump0 - 0.3, AB.jump0 - 0.05, a.t) * (1 - sm01(AB.jump1 + 0.1, AB.jump1 + 0.45, a.t))
    a.ts = lerp(a.ts, wantTs, 1 - Math.exp(-14 * dt))
    const blocked = !!this.dialog
    if (!blocked) a.t += dt * a.ts
    const t = a.t
    const fx = a.fx

    // короткие выкрики гаснут сами
    if (this.shoutUntil > 0 && this.time > this.shoutUntil && !this.dialog) {
      this.shoutUntil = 0
      this.cb.onDialog(null)
    }

    // ---- реплики и звук по времени
    this.abdCue('dlg1', AB.dlg1, () =>
      this.say(ABD_HOME, () => {
        this.audio.star()
      }),
    )
    this.abdCue('rumble', AB.dark0, () => {
      this.audio.rumble(9)
      this.haptics.pound()
      this.audio.setMusicLevel(MUSIC_BASE * 0.4)
    })
    this.abdCue('alarm', AB.alarm, () => {
      this.audio.gasp()
      this.haptics.bounce()
      a.shake = Math.max(a.shake, 0.5)
    })
    this.abdCue('drop', AB.drop, () => this.abdDropCake())
    this.abdCue('portalSfx', AB.open0, () => {
      this.audio.charge()
      this.audio.rumble(6)
    })
    this.abdCue('sh1', AB.open0 + 1.4, () => this.shout(ABD_SHOUTS.portal, 2.6))
    this.abdCue('virusSfx', AB.virus0, () => {
      this.audio.rumble(5)
      this.audio.gasp()
    })
    this.abdCue('suckSfx', AB.suck0, () => {
      this.audio.teleport()
      this.haptics.pound()
    })
    this.abdCue('sh2', AB.lift0 + 0.05, () => this.shout(ABD_SHOUTS.traffic, 1.1))
    this.abdCue('sh4', AB.run0, () => this.shout(ABD_SHOUTS.run, 0.95))
    this.abdCue('sh3', AB.klik - 0.2, () => this.shout(ABD_SHOUTS.klik, 1.0))
    this.abdCue('jumpSfx', AB.jump0, () => {
      this.audio.jump(1)
      this.shout(ABD_SHOUTS.jump, 1.9)
    })
    this.abdCue('blow', AB.jump1, () => {
      this.audio.pound()
      this.haptics.pound()
      a.shake = 1
      for (let i = 0; i < 16; i++) {
        const an = Math.random() * 6.28
        this.particles.emit(this.pos.x, 0.2, this.pos.z, Math.cos(an) * 3, 1 + Math.random() * 2, Math.sin(an) * 3, 0.8, 0.25, 0xf3ecd2, -3)
      }
    })
    this.abdCue('fail', AB.blow1 + 0.6, () => this.shout(ABD_SHOUTS.fail, 2.6))
    this.abdCue('collapseSfx', AB.collapse, () => {
      this.audio.charge()
      this.audio.rumble(4)
    })
    this.abdCue('flash', AB.flash, () => this.abdFlash())
    this.abdCue('final', AB.final0, () => {
      this.audio.setMusicLevel(MUSIC_BASE * 0.7)
    })
    this.abdCue('after', AB.final1, () =>
      this.say(ABD_AFTER, () => {
        this.curtain(1, 700)
        this.after(0.85, () => this.finishAbduction(false))
      }),
    )

    // молнии
    for (const st of AB.strikes) if (t >= st && a.lastStrike < st) {
      a.lastStrike = st
      fx.strike()
      this.audio.zap()
      a.shake = Math.max(a.shake, 0.35)
    }

    // ---- небо и портал
    const darkT = t < AB.flash ? sm01(AB.dark0, AB.dark0 + 5, t) * 0.92 : lerp(0.92, 0.1, sm01(AB.flash, AB.flash + 5, t))
    a.dark = darkT
    const open = sm01(AB.open0, AB.open1, t) * (1 - Math.pow(sm01(AB.collapse, AB.flash - 0.05, t), 2.2))
    fx.setOpen(t >= AB.flash ? 0 : open)
    const power = sm01(AB.suck0, AB.suck0 + 1.8, t) * (1 - sm01(AB.collapse - 0.4, AB.flash - 0.3, t))
    fx.setPower(power)
    const vk = sm01(AB.virus0, AB.virus1, t) * (1 - sm01(AB.collapse - 0.2, AB.flash - 0.3, t))
    const vLook = 0.35 * sm01(AB.vanish, AB.vanish + 1.4, t) * (1 - sm01(AB.collapse - 0.2, AB.collapse + 0.4, t))
    fx.setVirus(vk, Math.PI / 2 + vLook, 0)
    fx.update(this.time, dt)
    a.flashA = Math.max(0, a.flashA - dt * 1.4)
    if (this.flashQuad) {
      this.flashQuad.visible = a.flashA > 0.01
      ;(this.flashQuad.material as THREE.MeshBasicMaterial).opacity = Math.min(1, a.flashA)
    }
    this.setStorm(a.dark, fx.flash)
    if (t >= AB.flash) fx.setShock(clamp((t - AB.flash) / 1.7, 0, 1) >= 1 ? -1 : (t - AB.flash) / 1.7)
    // ветер и пыль у земли, пока работает воронка
    if (power > 0.15) {
      for (let i = 0; i < 3; i++) {
        const an = Math.random() * 6.28
        const r = 3 + Math.random() * 22
        this.particles.emit(Math.cos(an) * r, 0.3 + Math.random() * 0.6, Math.sin(an) * r, -Math.cos(an) * (5 + power * 7), 0.8 + Math.random() * 2, -Math.sin(an) * (5 + power * 7), 1.3, 0.16, Math.random() < 0.5 ? 0xd9cfe8 : 0xffe6f2, 1.5)
      }
    }
    // после всего: тихо падает конфетти
    if (t > AB.flash + 1 && Math.random() < 0.5) {
      this.particles.emit((Math.random() - 0.5) * 40, 14 + Math.random() * 6, (Math.random() - 0.5) * 40, 0, -0.6, 0, 6, 0.13, [0xff9ad0, 0xffe14a, 0x59e0ff, 0xffffff][Math.floor(Math.random() * 4)], -0.05)
    }
    a.shake *= Math.exp(-2.2 * dt)

    this.abdHero(t, dt)
    this.abdCake(dt)
    this.abdUpdateNpcs(t, a.rt)
    // дым и пыль от падения торта и т.п. — обычные частицы; знак «!» над героем
    const al = this.ensureAlarm()
    if (t > AB.alarm && t < AB.alarm + 1.5) {
      al.visible = true
      const pop = clamp((t - AB.alarm) / 0.18, 0, 1)
      al.position.set(this.pos.x, this.pos.y + 2.4 + Math.sin(a.rt * 12) * 0.05, this.pos.z)
      const sc = 0.4 + 0.6 * pop + Math.sin(pop * Math.PI) * 0.35
      al.scale.set(al.userData.bx * sc, al.userData.by * sc, 1)
    } else al.visible = false
  }

  /** торт падает у Лугакома из лап и расплющивается */
  private abdDropCake() {
    const a = this.abd!
    const c = a.cake
    this.scene.attach(c)
    a.cakeMode = 'fall'
    a.cakeVy = 1.5
    c.scale.setScalar(0.42)
  }

  private abdCake(dt: number) {
    const a = this.abd!
    const c = a.cake
    if (a.cakeMode === 'fall') {
      a.cakeVy -= 16 * dt
      c.position.y += a.cakeVy * dt
      c.rotation.x += dt * 2.5
      c.rotation.z += dt * 1.5
      const gy = this.world.terrain(c.position.x, c.position.z)
      if (c.position.y <= gy + 0.2) {
        c.position.y = gy + 0.08
        c.rotation.set(0, c.rotation.y, 0)
        c.scale.set(0.5, 0.15, 0.5)
        a.cakeMode = 'splat'
        this.audio.crate()
        this.particles.burst(c.position.x, c.position.y + 0.3, c.position.z, 26, 4, [0xffc2dc, 0xffffff, 0xff8fc0, 0xfff2c4], 0.18, 0.9, 3, -6)
      }
    }
  }

  /** портал схлопнулся: белая вспышка, ударная волна — и площадь пуста */
  private abdFlash() {
    const a = this.abd!
    a.flashA = 1.15
    a.fx.flash = 2.4
    a.shake = 1.6
    this.audio.pop()
    this.audio.hit()
    this.audio.rumble(3)
    this.haptics.pound()
    // сама деревня тоже забрана: палатки и шарики исчезают, звери уже в небе
    this.world.setEmpty?.(true)
    this.save.abducted = true
    writeSave(this.save)
    for (let i = 0; i < 40; i++) {
      const an = Math.random() * 6.28
      this.particles.emit(0, 1 + Math.random() * 3, 0, Math.cos(an) * (8 + Math.random() * 16), 2 + Math.random() * 6, Math.sin(an) * (8 + Math.random() * 16), 1.8, 0.2, [0xffffff, 0xd8b8ff, 0xff9ad0][i % 3], -3)
    }
  }

  // ---------- камера
  private updateAbductCamera(dt: number) {
    const a = this.abd!
    const cam = this.camera
    const t = a.t
    const L = a.L
    const w = a.want
    const rt = a.rt
    const ease = (u: number) => u * u * (3 - 2 * u)
    const u01 = (t0: number, t1: number) => clamp((t - t0) / (t1 - t0), 0, 1)
    const e = new THREE.Vector3()
    const head = (dy = 1.5) => e.set(L.x, L.y + dy, L.z)
    w.roll = 0
    w.soft = 14
    let shot = 0

    if (t < AB.dlg1) {
      // 1. кран: высоко слева, плавно опускаемся навстречу Лугакому
      shot = 1
      const u = ease(u01(0, AB.dlg1))
      w.pos.set(lerp(-34, -9.5, u), lerp(26, 2.4, u), lerp(44, 24, u))
      const hd = head(1.4)
      w.look.set(lerp(0, hd.x, u), lerp(3, hd.y, u), lerp(6, hd.z, u))
      w.fov = lerp(52, 46, u)
    } else if (t < AB.close0) {
      // 2. разговор: средний план из-за плеча Лугакома — вся деревня перед ним
      shot = 2
      const d = Math.sin(rt * 0.35) * 0.25
      w.pos.set(L.x - 2.5 + d, L.y + 1.75, L.z + 3.7)
      w.look.set(L.x + 0.3, L.y + 1.6, L.z - 5)
      w.fov = 46
      w.soft = 5
    } else if (t < AB.open0) {
      // 3. крупный план лица: он смотрит вверх, небо темнеет
      shot = 3
      const u = ease(u01(AB.close0, AB.open0))
      w.pos.set(L.x + lerp(1.05, 0.6, u), L.y + 1.85, L.z + lerp(-2.7, -1.75, u))
      w.look.set(L.x, L.y + 1.95, L.z)
      w.fov = lerp(40, 33, u)
      w.roll = Math.sin(rt * 0.5) * 0.01
    } else if (t < AB.wide0) {
      // 4. раскрытие портала: камера у земли, резкий наклон вверх, фов растёт
      shot = 4
      const u = u01(AB.open0, AB.wide0)
      const tilt = ease(u01(AB.open0, AB.open0 + 2.0))
      w.pos.set(L.x + 1.3, L.y + lerp(1.2, 2.3, u), L.z + lerp(4.6, 9.5, u))
      const sky = this.abdAxis(lerp(34, 64, u), new THREE.Vector3())
      w.look.set(lerp(L.x, sky.x, tilt), lerp(L.y + 2.2, sky.y, tilt), lerp(L.z - 4, sky.z, tilt))
      w.fov = lerp(52, 78, ease(u))
      w.roll = -0.07 * tilt
    } else if (t < AB.run0 - 0.05) {
      // 5. общий план от ворот: силуэты жителей и портал над ними
      shot = 5
      const u = u01(AB.wide0, AB.run0)
      w.pos.set(lerp(-15, -9, u), 1.4 + u * 0.6, lerp(22, 19, u))
      const sky = this.abdAxis(lerp(26, 36, u), new THREE.Vector3())
      w.look.set(sky.x, sky.y, sky.z + 2)
      w.fov = 74
      w.roll = 0.04
    } else if (t < AB.jump0 - 0.12) {
      // 6. боковой «проезд» рядом с бегущим героем, камера с рук
      shot = 6
      const fwd = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing))
      const side = new THREE.Vector3(-fwd.z, 0, fwd.x)
      w.pos.set(L.x + side.x * 3.8 - fwd.x * 0.6, L.y + 0.85, L.z + side.z * 3.8 - fwd.z * 0.6)
      w.look.set(L.x + fwd.x * 2.2, L.y + 1.2, L.z + fwd.z * 2.2)
      w.fov = 56
      w.roll = 0.09
      w.soft = 22
    } else if (t < AB.jump1 + 0.32) {
      // 7. замедление: сбоку, рука Лугакома и лапа Клика почти соприкасаются
      shot = 7
      const u = u01(AB.jump0 - 0.12, AB.jump1 + 0.3)
      const K = new THREE.Vector3()
      if (a.klik) this.abdNpcPath(a.klik, Math.max(0, t - a.klik.t0), K)
      const mx = (L.x + K.x) / 2
      const my = (L.y + 1.2 + K.y + 0.6) / 2
      const mz = (L.z + K.z) / 2
      const dir = new THREE.Vector3(K.x - L.x, 0, K.z - L.z).normalize()
      const sa = 1.5708 + u * 0.55
      const side = new THREE.Vector3(Math.cos(sa) * dir.x - Math.sin(sa) * dir.z, 0, Math.sin(sa) * dir.x + Math.cos(sa) * dir.z)
      const dist = lerp(7.4, 5.6, u)
      w.pos.set(mx + side.x * dist, my - 0.3, mz + side.z * dist)
      w.look.set(mx, my + 0.3, mz)
      w.fov = lerp(50, 44, u)
      w.roll = -0.05 - 0.04 * u
      w.soft = 16
    } else if (t < AB.low1) {
      // 8. хлопок: хлёсткий поворот — герой лежит на земле, над ним воронка уносит всех
      shot = 8
      const u = u01(AB.jump1 + 0.3, AB.low1)
      const whip = ease(u01(AB.jump1 + 0.3, AB.jump1 + 0.85))
      w.pos.set(L.x + lerp(2.4, 3.0, u), 0.85 + u * 0.7, L.z + lerp(3.4, 4.2, u))
      const sky = this.abdAxis(lerp(10, 26, u), new THREE.Vector3())
      w.look.set(lerp(L.x, sky.x, whip), lerp(L.y + 1.0, sky.y, whip), lerp(L.z, sky.z, whip))
      w.fov = 68
      w.roll = 0.14 - 0.1 * u
      w.soft = 20
    } else if (t < AB.collapse - 0.1) {
      // 9. он тянется к небу; последние друзья исчезают, мегавирус смотрит вниз
      shot = 9
      const u = ease(u01(AB.low1, AB.collapse))
      w.pos.set(L.x + lerp(2.0, 1.2, u), 0.7 + u * 1.5, L.z + lerp(3.4, 4.6, u))
      const sky = this.abdAxis(lerp(30, 42, u), new THREE.Vector3())
      w.look.set(lerp(L.x, sky.x, 0.55 + 0.45 * u), lerp(L.y + 1.5, sky.y, 0.6 + 0.4 * u), lerp(L.z, sky.z, 0.55 + 0.45 * u))
      w.fov = lerp(62, 70, u)
      w.roll = -0.03
      w.soft = 8
    } else if (t < AB.final0) {
      // 10. схлопывание: дальний план от ворот, вспышка и ударная волна
      shot = 10
      const u = u01(AB.collapse - 0.1, AB.final0)
      w.pos.set(lerp(-6, 5, u), lerp(3, 7, u), lerp(60, 52, u))
      const sky = this.abdAxis(lerp(34, 22, u), new THREE.Vector3())
      w.look.set(sky.x, sky.y, sky.z + 6)
      w.fov = lerp(66, 58, u)
      w.roll = 0
    } else {
      // 11. финал: камера поднимается и уходит в небо, а Лугаком смотрит ей вслед
      shot = 11
      const u = ease(u01(AB.final0, AB.final1))
      const e2 = Math.pow(u, 1.25)
      w.pos.set(L.x + lerp(1.2, 6, e2), L.y + lerp(1.3, 82, e2), L.z + lerp(2.3, 38, e2))
      w.look.set(L.x, L.y + lerp(1.3, 0, e2), L.z)
      w.fov = lerp(48, 38, e2)
      w.roll = 0
      // на диалоге камера дрейфует ещё выше
      const drift = clamp((rt - a.rtFinal) * 0.5, 0, 6)
      if (t >= AB.final1) {
        w.pos.y += drift
        w.pos.z += drift * 0.4
      }
      w.soft = 10
    }

    if (shot !== a.shot) {
      // на границе «склеек» — жёсткий монтаж; только между кадрами 1→2 и 10→11 камера плавно перетекает
      const soft = (a.shot === 1 && shot === 2) || (a.shot === 2 && shot === 3) || (a.shot === 10 && shot === 11)
      if (!soft || a.shot < 0) a.snap = true
      a.shot = shot
      if (shot === 11) a.rtFinal = rt
    }
    if (a.snap) {
      a.snap = false
      a.cam.pos.copy(w.pos)
      a.cam.look.copy(w.look)
      a.cam.fov = w.fov
      a.cam.roll = w.roll
    } else {
      const k = 1 - Math.exp(-w.soft * dt)
      a.cam.pos.lerp(w.pos, k)
      a.cam.look.lerp(w.look, 1 - Math.exp(-(w.soft + 2) * dt))
      a.cam.fov = lerp(a.cam.fov, w.fov, 1 - Math.exp(-6 * dt))
      a.cam.roll = lerp(a.cam.roll, w.roll, 1 - Math.exp(-5 * dt))
    }
    // тряска: ручная камера + удары молний / землетрясение
    const sh = a.shake + (t > AB.dark0 ? 0.05 : 0) + (shot === 6 ? 0.22 : 0) + (t > AB.suck0 && t < AB.collapse ? 0.06 : 0)
    cam.position.copy(a.cam.pos)
    cam.position.x += (Math.random() - 0.5) * sh * 0.5
    cam.position.y += (Math.random() - 0.5) * sh * 0.45
    cam.position.z += (Math.random() - 0.5) * sh * 0.4
    this.camFocus.copy(a.cam.look)
    cam.lookAt(a.cam.look)
    cam.rotateZ(a.cam.roll + (Math.random() - 0.5) * sh * 0.025)
    this.fovOverride = a.cam.fov
    this.camDist = cam.position.distanceTo(a.cam.look)
    this.updateFader(dt)
  }

  /** конец сцены (досмотрели или пропустили): площадь пуста, Лугаком идёт к Филину */
  private finishAbduction(skipped: boolean, silent = false) {
    const a = this.abd
    if (!a) return
    a.done = true
    this.abd = null
    this.shoutUntil = 0
    for (const p of a.npcs) {
      const n = p.n
      n.abd = false
      n.pos.set(p.orig.x, p.orig.y, p.orig.z)
      n.rig.root.rotation.set(0, n.yaw, 0)
      n.rig.root.scale.setScalar(p.base)
      n.rig.root.visible = false
      n.rig.armL.rotation.set(0, 0, 0.16)
      n.rig.armR.rotation.set(0, 0, -0.16)
      n.rig.head.rotation.set(0, 0, 0)
    }
    this.rig.root.remove(a.cake)
    this.scene.remove(a.cake)
    this.world.showPackets?.(true)
    a.fx.group.visible = false
    a.fx.setOpen(0)
    a.fx.setPower(0)
    a.fx.setVirus(0, 0)
    a.fx.setShock(-1)
    if (this.flashQuad) this.flashQuad.visible = false
    this.fovOverride = null
    this.camera.fov = this.baseFov
    this.camera.updateProjectionMatrix()
    this.abdRestoreSky(a)
    this.audio.setMusicLevel(MUSIC_BASE)
    this.cb.onDialog(null)
    this.dialog = null
    if (this.alarm) this.alarm.visible = false
    this.save.abducted = true
    writeSave(this.save)
    this.world.setEmpty?.(true)
    this.syncQuest()
    this.endSeq()
    // Лугаком остаётся посреди пустой площади, лицом к северу — к лестнице на холм Филина
    this.pos.set(0, this.world.terrain(0, 9), 9)
    this.vel.set(0, 0, 0)
    this.facing = Math.PI
    this.grounded = true
    this.standing = null
    this.rig.root.rotation.x = 0
    this.rig.root.visible = true
    this.resetCamera()
    this.emitProgress(true)
    this.curtain(0, 900)
    this.cb.onFade(0, 0)
    if (!silent) this.cb.onToast(skipped ? 'Портал унёс всех жителей в небо! Бегом к Филину — его домик на холме, на севере 🦉' : 'Задание: поговори с Филином — его домик на холме, на севере 🦉', 6400)
  }

  private abdRestoreSky(a: Abd) {
    const sv = (this.world.sky.material as THREE.ShaderMaterial).uniforms
    sv.top.value.copy(a.saved.sky.top)
    sv.mid.value.copy(a.saved.sky.mid)
    sv.bot.value.copy(a.saved.sky.bot)
    this.hemi.intensity = 1.45
    this.hemi.color.copy(a.saved.hemi)
    this.sun.intensity = 2.4
    const f = this.scene.fog as THREE.Fog | null
    if (f) {
      f.color.copy(a.saved.fog)
      f.near = this.world.fog.near
      f.far = this.world.fog.far
    }
  }

  // ---------- Зелёная сеть: дикие вирусы
  private initWild() {
    const W = this.world.wild
    if (!W) return
    this.clearViruses()
    this.wild = {
      hp: 3,
      killed: 0,
      slots: W.viruses.map((spot) => ({
        spot,
        mob: null,
        dead: false,
        arena: { l0: spot.x - spot.zone, l1: spot.x + spot.zone, s0: -spot.z - spot.zone, s1: -spot.z + spot.zone },
      })),
    }
    this.hurtT = 0
    this.cb.onHearts?.({ hp: 3, max: 3 })
    this.setWildObjective()
  }

  private clearWild() {
    if (!this.wild) return
    this.clearViruses()
    this.wild = null
    this.hurtT = 0
    this.cb.onHearts?.(null)
    this.cb.onObjective?.(null)
  }

  private setWildObjective() {
    const w = this.wild
    if (!w) return
    const total = w.slots.length
    if (!this.save.keshTold) {
      this.cb.onObjective?.({ title: 'Поговори с Ёжом Кешем', hint: 'Он сидит у костра прямо у входа. Подойди и нажми E.' })
    } else {
      this.cb.onObjective?.({
        title: `Найди лягушку Пинг · вирусов: ${w.killed}/${total}`,
        hint: 'Пинг видели у Озера Пикселей (на востоке). Бей вирусов, собирай пакеты, прыгай по грибам на платформы!',
      })
    }
  }

  /** вирусы «просыпаются», когда герой подходит, и засыпают вдали — так карта остаётся лёгкой даже на телефоне */
  private updateWild(dt: number) {
    const w = this.wild
    if (!w || this.level !== 'greennet') return
    const P = this.pos
    const ok = this.mode === 'play' && !this.dead && !this.seq && !this.cut && !this.dialog && !this.teleporting
    for (const s of w.slots) {
      if (s.dead) continue
      const d = Math.hypot(s.spot.x - P.x, s.spot.z - P.z)
      if (!s.mob) {
        if (d < 74) {
          const v = new VirusMob(new THREE.Vector3(s.spot.x, s.spot.y, s.spot.z), this.virusHooks)
          v.addTo(this.world.group)
          this.world.colliders.push(v.collider)
          v.appearNow()
          s.mob = v
          this.viruses.push(v)
        }
        continue
      }
      if (s.mob.state === 'hidden' && d < 74) s.mob.appearNow()
      else if (d > 100 && s.mob.state === 'idle') s.mob.hide()
      // далёкие вирусы не рисуем (их всё равно не разглядеть): экономим draw call'ы
      else if (s.mob.alive && s.mob.state !== 'spawn') s.mob.root.visible = d < 62
    }
    for (const s of w.slots) {
      const v = s.mob
      if (!v || s.dead) continue
      v.update(dt, this.time, P, ok && Math.abs(P.y - v.y) < 4.6, s.arena)
    }
  }

  private onWildKilled(v?: VirusMob) {
    const w = this.wild
    if (!w) return
    w.killed++
    const slot = w.slots.find((s) => s.mob === v)
    if (slot) slot.dead = true
    if (v) this.world.dropBits?.(v.x, v.y + 1.0, v.z, 4)
    this.audio.star()
    this.setWildObjective()
    if (w.killed === 1) this.cb.onToast('Вирус побеждён! Из него высыпались пакеты данных 📦', 3000)
    else if (w.killed % 10 === 0) this.cb.onToast(`Побеждено вирусов: ${w.killed} из ${w.slots.length}`, 2600)
  }

  // ---------- вирусы и урон
  private onVirusKilled(v?: VirusMob) {
    const tr = this.tr
    if (!tr) {
      this.onWildKilled(v)
      return
    }
    tr.killed++
    this.audio.star()
    this.setObjective()
    if (tr.killed >= 3) {
      this.haptics.checkpoint()
      this.cb.onToast('Все мини-вирусы побеждены! Беги к компьютеру 💻', 4600)
    } else this.cb.onToast(`Мини-вирус побеждён! Осталось: ${3 - tr.killed}`, 2200)
  }

  private onVirusZap(v: VirusMob) {
    this.shake = Math.max(this.shake, 0.28)
    const P = this.pos
    if (this.dead || this.seq || this.hurtT > 0 || !this.hpState()) return
    if (Math.hypot(P.x - v.x, P.z - v.z) < VIRUS.R && P.y < v.y + 2.4) this.hurtPlayer(v.x, v.z)
  }

  /** здоровье героя: на тропе Филина и в Зелёной сети */
  private hpState(): { hp: number } | null {
    return this.tr ?? this.wild
  }

  private hurtPlayer(fx: number, fz: number) {
    const tr = this.hpState()
    if (!tr || this.dead) return
    const p = this.pos
    tr.hp -= 1
    this.hurtT = 1.5
    const dx = p.x - fx
    const dz = p.z - fz
    const d = Math.hypot(dx, dz) || 1
    this.knock.x = (dx / d) * 9
    this.knock.z = (dz / d) * 9
    this.vel.y = 6.5
    this.grounded = false
    this.standing = null
    this.jumping = false
    this.pounding = false
    this.atk.t = -1
    this.atkAngle = 0
    this.audio.hurt()
    this.haptics.pound()
    this.shake = 0.7
    this.cb.onDamage?.()
    this.cb.onHearts?.({ hp: Math.max(0, tr.hp), max: 3 })
    this.particles.burst(p.x, p.y + 0.9, p.z, 22, 5, [0xfff27a, 0x9ffcff, 0xffffff], 0.14, 0.5, 3, -4)
    if (tr.hp <= 0) {
      this.hurtT = 0
      this.startDissolve('shock')
    }
  }

  private useTrailComputer() {
    const tr = this.tr
    if (!tr) return
    if (tr.killed >= 3) {
      this.startTeleport('village')
      return
    }
    const pp = this.world.computerPos
    this.audio.gasp()
    this.particles.burst(pp.x, pp.y + 1.6, pp.z, 14, 3, [0xff7ad9, 0xffffff], 0.16, 0.8, 3, -3)
    this.cb.onToast('Телепорт заблокирован мини-вирусами! Сначала победи их всех.', 3400)
  }

  // ---------------------------------------------------------------- цикл
  private fastDebug = location.search.includes('fast')
  private loop = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    const nowMs = performance.now()
    const raw = nowMs - this.last
    // потолок ~60 кадров/с: на экранах 120–144 Гц не жжём батарею и не греем телефон
    if (raw < 12) return
    const dt = Math.min(raw / 1000, this.fastDebug ? 0.11 : 0.05)
    this.last = nowMs
    this.time += dt
    this.update(dt)
    this.renderer.render(this.scene, this.camera)
    this.trackPerf(raw)
  }

  // ---------------------------------------------------------------- адаптивное разрешение
  /** доля от «полного» разрешения: падает при просадках FPS и медленно возвращается */
  private resScale = 1
  private resCeil = 1
  private perfAcc = 0
  private perfN = 0
  private perfCool = 2
  private perfGood = 0
  private perfShadowCut = false

  private targetPixelRatio() {
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, Q.maxDpr) * this.resScale)
  }
  private applyRes() {
    this.renderer.setPixelRatio(this.targetPixelRatio())
    this.renderer.setSize(Math.max(1, this.container.clientWidth), Math.max(1, this.container.clientHeight))
  }
  private trackPerf(ms: number) {
    if (ms > 250 || this.mode === 'title' && this.time < 3) return // загрузка, смена вкладки
    this.perfAcc += ms
    if (++this.perfN < 45) return
    const avg = this.perfAcc / this.perfN
    this.perfAcc = 0
    this.perfN = 0
    if (this.perfCool > 0) {
      this.perfCool--
      return
    }
    const lo = Q.minScale
    if (avg > 21.5) {
      this.perfGood = 0
      if (this.resScale > lo + 0.001) {
        const from = this.resScale
        this.resScale = Math.max(lo, this.resScale - (avg > 30 ? 0.2 : 0.1))
        this.resCeil = Math.min(this.resCeil, from - 0.05)
        this.applyRes()
        this.perfCool = 2
      } else if (avg > 25 && !this.perfShadowCut && this.sun.castShadow) {
        // совсем тяжело: отключаем тени целиком
        this.perfShadowCut = true
        this.sun.castShadow = false
        this.perfCool = 3
      }
    } else if (avg < 15.8) {
      // запас по времени кадра — аккуратно возвращаем резкость (не выше уровня, на котором уже тормозило)
      if (++this.perfGood >= 6 && this.resScale < Math.min(1, this.resCeil) - 0.001) {
        this.perfGood = 0
        this.resScale = Math.min(1, this.resCeil, this.resScale + 0.1)
        this.applyRes()
        this.perfCool = 1
      }
      // потолок медленно «оттаивает»: единичные просадки не должны держать низкое разрешение вечно
      if (this.perfGood >= 6) this.resCeil = Math.min(1, this.resCeil + 0.05)
    }
  }

  private addCamOff(d: number) {
    this.camOff = this.world.freeCam ? this.camOff + d : clamp(this.camOff + d, -1.6, 1.6)
    this.camIdle = 0
  }

  private update(dt: number) {
    this.pollPad(dt)
    // отложенные события
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const it = this.scheduled[i]
      if (it && this.time >= it.t) {
        const f = it.fn
        this.scheduled.splice(i, 1)
        f()
      }
    }

    // камера: в лесу следует вдоль тропы, на ярмарке — свободная
    const free = this.world.freeCam
    if (this.mode === 'play' && !this.cut) {
      const rot = (this.keys.has('KeyR') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0)
      if (rot) this.addCamOff(rot * dt * 2)
      // мышь без захвата: камера плавно поворачивается, когда курсор у краёв экрана
      if (this.mouseN.active && !this.locked && !this.dialog && !this.worldSel) {
        const dz = 0.38
        const ax = Math.abs(this.mouseN.x)
        const ay = Math.abs(this.mouseN.y)
        if (ax > dz) this.rotateCamera(Math.sign(this.mouseN.x) * ((ax - dz) / (1 - dz)) * 1.7 * dt, 0)
        if (ay > 0.55) this.rotateCamera(0, Math.sign(this.mouseN.y) * ((ay - 0.55) / 0.45) * 1.1 * dt)
      }
      this.camIdle += dt
      if (!free && this.camPointer === null && this.camIdle > (this.locked ? 2.6 : 1.2)) this.camOff *= Math.exp(-1.8 * dt)
      let target = this.camOff
      if (!free) target += this.world.camYawAt ? this.world.camYawAt(-this.pos.z, this.pos.x, this.pos.z) : pathYaw(clamp(-this.pos.z, -8, 240) + 4)
      let kYaw = 7
      if (free && this.dlgNpc) {
        // разговор: камера встаёт сбоку, чтобы в кадре были оба собеседника
        const e = this.dlgK * this.dlgK * (3 - 2 * this.dlgK)
        target = lerpAngle(target, this.dialogShot(this.dlgNpc.pos).yaw, e)
        kYaw = 5
      }
      this.camYaw = lerpAngle(this.camYaw, target, 1 - Math.exp(-kYaw * dt))
    }
    // «вес» камеры разговора плавно нарастает и спадает
    const dn = this.dialog?.npc ?? null
    if (dn) this.dlgNpc = dn
    this.dlgK += ((dn ? 1 : 0) - this.dlgK) * (1 - Math.exp(-4 * dt))
    if (!dn && this.dlgK < 0.01) {
      this.dlgK = 0
      this.dlgNpc = null
    }

    // механика уровня (платформы) — до физики героя
    this.world.tick?.(this.time, dt)
    this.updateTrailFlow(dt)
    this.updateWild(dt)
    this.updateQuake(dt)
    this.playerFx.update(dt)

    // физика (в 2 подшага при просадке FPS)
    if (this.cut) this.updateCutscene(dt)
    else if (this.dead) this.updateDead(dt)
    else {
      if (this.seq) this.updateSeq(dt)
      if (!this.seq || this.seq.phys) {
        // стоим на движущейся платформе — едем вместе с ней
        const st = this.standing
        if (st?.carry && this.grounded) {
          this.pos.x += st.carry.dx
          this.pos.z += st.carry.dz
        }
        const steps = dt > 0.026 ? 2 : 1
        for (let i = 0; i < steps; i++) this.stepPlayer(dt / steps)
      }
    }

    // дверь домика закрывается, когда Лугаком ушёл
    if (this.doorClosing && !this.cut) {
      this.doorOpenV = Math.max(0, this.doorOpenV - dt / 1.2)
      if (this.level === 'forest') this.world.setDoorOpen?.(this.doorOpenV)
      if (this.doorOpenV <= 0) this.doorClosing = false
    }

    // сцена сдвигается вправо, пока открыто меню
    const ms = 1 - Math.exp(-5 * dt)
    this.menuShift = lerp(this.menuShift, this.mode === 'title' ? this.menuShiftTarget : 0, ms)
    this.menuShiftY = lerp(this.menuShiftY, this.mode === 'title' ? this.menuShiftYTarget : 0, ms)
    this.applyView()

    if (this.mode === 'play' && !this.cut && !this.seq && !this.dead) {
      // пакеты данных
      const got = this.world.collectBits(this.pos)
      if (got.length) {
        for (const b of got) {
          this.particles.burst(b.x, b.y, b.z, 9, 3, [0x59e0ff, 0x59ffb0, 0xffffff], 0.16, 0.6, 2.5, -4)
        }
        this.levelBits += got.length
        if (this.level !== 'forest') {
          this.save.packets += got.length
          writeSave(this.save)
        } else this.pending += got.length
        this.audio.bit()
        this.haptics.bit()
        this._bitsDirty = true
      }
      // ключи Филина
      if (this.level === 'fair' && this.world.quest && !this.dialog) {
        const ids = this.world.quest.collect(this.pos)
        if (ids.length) this.onKeysCollected(ids)
      }
      // чекпоинты (только в лесу)
      if (this.level === 'forest') {
        const s = -this.pos.z
        for (let i = this.checkpoint + 1; i < CHECKPOINTS.length; i++) {
          if (this.grounded && s > CHECKPOINTS[i].s && this.pos.y < 3) {
            this.checkpoint = i
            this.cb.onToast(CHECKPOINTS[i].name, 1600)
            this.audio.star()
            this.haptics.checkpoint()
            this.world.activateCheckpoint(i)
            this.particles.burst(this.pos.x, this.pos.y + 1, this.pos.z, 20, 4, [0x59e0ff, 0x59ffb0], 0.2, 0.9, 4, -5)
          }
        }
      } else if (this.world.wild && this.level === 'greennet' && this.grounded) {
        const idx = this.world.wild.cpCheck(this.pos)
        if (idx >= 0 && idx !== this.checkpoint) {
          this.checkpoint = idx
          this.cb.onToast(`Маяк: ${this.world.wild.cpNames[idx]}`, 2200)
          this.audio.star()
          this.haptics.checkpoint()
          this.world.activateCheckpoint(idx)
          this.particles.burst(this.pos.x, this.pos.y + 1, this.pos.z, 24, 4, [0xffd84a, 0x59ffc8, 0xffffff], 0.2, 0.9, 4, -5)
        }
      } else if (this.world.trail && this.grounded) {
        const idx = this.world.trail.cpCheck(this.pos)
        if (idx > this.checkpoint && this.checkpoint < 4) {
          this.checkpoint = idx
          this.cb.onToast('Чекпоинт!', 1600)
          this.audio.star()
          this.haptics.checkpoint()
          this.world.activateCheckpoint(idx)
          this.particles.burst(this.pos.x, this.pos.y + 1, this.pos.z, 20, 4, [0x59e0ff, 0x59ffb0], 0.2, 0.9, 4, -5)
        }
      }
      this.emitProgress()
    }

    const nearest = this.updateNpcs(dt)

    // компьютер-телепорт на острове в конце леса
    let useComputer = false
    if (this.mode === 'play' && !this.cut && this.level === 'forest' && !this.teleporting && !this.dialog && this.grounded && this.pos.y > GOAL.top - 0.6) {
      const cp = this.world.computerPos
      useComputer = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z) < 3.6
    }

    // тот же компьютер стоит и на ярмарке, у входа: через него мы прибыли и через него уйдём дальше
    let useFair = false
    if (this.mode === 'play' && !this.cut && this.level === 'fair' && !this.teleporting && !this.dialog && this.grounded) {
      const cp = this.world.computerPos
      useFair = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z) < 3.4
    }

    // компьютер в конце тропы Филина
    let useTrail = false
    if (this.mode === 'play' && !this.cut && !this.seq && this.level === 'trail' && this.tr?.houseDone && !this.teleporting && !this.dialog && this.grounded && !this.dead) {
      const cp = this.world.computerPos
      useTrail = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z) < 3.4 && this.pos.y > GLADE_Y - 1
    }

    // компьютер в Зелёной сети: назад на ярмарку
    let useGreen = false
    if (this.mode === 'play' && !this.cut && this.level === 'greennet' && !this.teleporting && !this.dialog && this.grounded) {
      const cp = this.world.computerPos
      useGreen = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z) < 3.4
    }

    // подсказка «нажми E»
    let prompt: PromptState | null = null
    if (this.mode === 'play' && !this.dialog && !this.teleporting && !this.cut && !this.seq && !this.dead && !this.worldSel) {
      if (useTrail) prompt = { text: (this.tr?.killed ?? 0) >= 3 ? 'Включить компьютер' : 'Осмотреть компьютер', kind: 'use', icon: 'computer' }
      else if (useComputer) prompt = { text: 'Включить компьютер', kind: 'use', icon: 'computer' }
      else if (useGreen) prompt = { text: 'Вернуться на ярмарку', kind: 'use', icon: 'computer' }
      else if (useFair) prompt = { text: this.save.abducted && this.save.owlTold ? 'Выбрать мир' : this.save.quest >= 2 && !this.save.abducted ? 'Включить компьютер' : 'Осмотреть компьютер', kind: 'use', icon: 'computer' }
      else if (nearest) prompt = { text: `${nearest.def.species} ${nearest.def.name}`, kind: 'talk' }
    }
    const pkey = prompt ? `${prompt.kind}:${prompt.text}` : ''
    if (pkey !== this.promptKey) {
      this.promptKey = pkey
      this.cb.onPrompt(prompt)
    }

    // диалог / взаимодействие
    const spaceAdvance = !!this.dialog && this.jumpAt > this.time - 0.05
    if (this.interactQueued || spaceAdvance) {
      if (this.mode === 'play' && !this.teleporting && !this.cut?.skipping && !this.worldSel) {
        if (this.dialog) this.advanceDialog()
        else if (this.interactQueued && this.grounded) {
          if (useGreen) this.startTeleport('home')
          else if (useComputer) this.startTeleport()
          else if (useTrail) this.useTrailComputer()
          else if (useFair) this.useFairComputer()
          else if (nearest) this.startDialog(nearest)
        }
      }
      if (spaceAdvance) this.jumpAt = -10
    }
    this.interactQueued = false
    if (this.dialog) {
      const d = this.dialog
      const line = d.lines[d.idx]
      const text = this.fmt(line.t)
      if (d.chars < text.length) {
        d.acc += dt * 42
        let changed = false
        while (d.acc >= 1 && d.chars < text.length) {
          d.acc -= 1
          d.chars++
          changed = true
          const ch = text[d.chars - 1]
          if (ch !== ' ' && d.chars % 2 === 0) this.audio.blip(line.who ? 880 : line.me || !d.npc ? 700 : d.npc.def.pitch)
        }
        if (changed) this.emitDialog()
      }
      // повернуться к собеседнику
      if (d.npc) {
        const dx = d.npc.pos.x - this.pos.x
        const dz = d.npc.pos.z - this.pos.z
        this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt))
      }
    }

    this.updateMarker()

    // «оцифровка» при телепорте и появление на новом месте
    if (this.teleporting) {
      this.digitize = clamp((this.time - this.teleporting.t0) / 1.3, 0, 1)
    } else if (this.arriveAt >= 0) {
      const u = (this.time - this.arriveAt) / 0.9
      this.digitize = clamp(1 - u, 0, 1)
      if (u >= 1) this.arriveAt = -1
    } else this.digitize = 0
    if (this.digitize > 0.02) {
      this.tpT -= dt
      if (this.tpT <= 0) {
        this.tpT = 0.035
        const a = this.time * 9 + Math.random() * 2
        const r = 0.5 + Math.random() * 0.7
        const cols = [0x59e0ff, 0xffffff, 0x9fffd8]
        this.particles.emit(
          this.pos.x + Math.cos(a) * r,
          this.pos.y + 0.1 + this.digitize * 1.1 + Math.random() * 1.2,
          this.pos.z + Math.sin(a) * r,
          -Math.sin(a) * 2,
          2 + Math.random() * 2.5,
          Math.cos(a) * 2,
          0.7,
          0.14,
          cols[Math.floor(Math.random() * cols.length)],
          0,
        )
      }
    }

    // анимация енота
    this.squashV += ((1 - this.squash) * 190 - this.squashV * 13) * dt
    this.squash = clamp(this.squash + this.squashV * dt, 0.5, 1.4)
    const hs = Math.hypot(this.vel.x, this.vel.z)
    if (hs < 0.3 && this.grounded && !this.cut) this.idleT += dt
    else this.idleT = 0
    const title = this.mode === 'title'
    const sq = this.seq
    const scripted = !!this.cut || (!!sq && !sq.phys)
    const waving = !this.cut && !sq && !this.dead && (title || (this.idleT > 3 && this.idleT % 7 < 2.6))
    const ca = this.cut || sq ? this.cutAnim : null
    if (title) this.facing = lerpAngle(this.facing, this.camYaw + 0.28, 1 - Math.exp(-4 * dt))
    const dig = this.digitize
    this.rig.root.position.set(this.pos.x, this.pos.y + dig * 1.1, this.pos.z)
    this.rig.root.scale.setScalar(0.85 * (1 - dig * 0.93))
    this.rig.root.rotation.y = this.facing
    animateRaccoon(this.rig, {
      dt,
      t: this.time,
      speed: scripted ? ca!.speed : clamp(hs / 8.4, 0, 1.4),
      grounded: scripted ? ca!.grounded : this.grounded,
      vy: scripted ? ca!.vy : this.vel.y,
      squash: this.squash,
      flip: this.flip,
      spin: this.spin + this.atkAngle + dig * 18,
      spinning: this.atk.t >= 0,
      pounding: this.pounding,
      waving,
      talking: !!this.dialog,
      cheering: !!this.teleporting || !!ca?.cheering,
      look: ca?.look,
      lookUp: ca?.lookUp,
      alarmed: ca?.alarmed,
    })
    if (this.abd) this.abdPose()
    else if (this.rig.root.rotation.x !== 0) this.rig.root.rotation.x = 0

    // мигание после удара током
    if (!this.dead && !this.cut) {
      if (this.hurtT > 0) {
        this.hurtT -= dt
        this.blinking = true
        this.rig.root.visible = this.hurtT <= 0 || Math.floor(this.time * 18) % 2 === 0
      } else if (this.blinking) {
        this.blinking = false
        this.rig.root.visible = true
      }
    }
    // волна вращения-удара
    const ring = this.spinRing
    if (this.atk.t >= 0) {
      const u = clamp(this.atk.t / SPIN_T, 0, 1)
      ring.visible = true
      ring.position.set(this.pos.x, this.pos.y + 0.55, this.pos.z)
      ring.scale.setScalar(0.9 + u * 2.1)
      ring.rotation.y = this.time * 14
      ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - u)
    } else if (ring.visible) ring.visible = false

    this.particles.update(dt)
    this.world.update(this.time, dt, this.pos)
    this.updateCamera(dt)
  }

  private jitter = new THREE.Vector3()
  private updateCamera(dt: number) {
    this.camera.position.sub(this.jitter)
    this.jitter.set(0, 0, 0)
    if (this.cut) this.updateCutCamera(dt)
    else if (this.abd) this.updateAbductCamera(dt)
    else if (this.sceneCam) this.updateSceneCamera(dt)
    else this.updateGameCamera(dt)
    // землетрясение: камера дрожит
    if (this.quake > 0.01) {
      const q = this.quake
      this.jitter.set((Math.random() - 0.5) * q * 0.75, (Math.random() - 0.5) * q * 0.65, (Math.random() - 0.5) * q * 0.35)
      this.camera.position.add(this.jitter)
      this.camera.rotateZ((Math.random() - 0.5) * q * 0.04)
    }
    // при спринте угол обзора чуть шире — ощущение скорости
    const fovT = this.fovOverride ?? this.baseFov + 6 * this.sprintK
    if (Math.abs(this.camera.fov - fovT) > 0.04) {
      this.camera.fov = fovT
      this.camera.updateProjectionMatrix()
    }
    // небо следует за камерой
    this.world.sky.position.copy(this.camera.position)
    // тень следует за игроком, но шагами ровно в один тексел карты теней — иначе края теней «плывут» и мерцают
    const tx = this.pos.x
    const ty = this.pos.y
    const tz = this.pos.z
    const texel = (2 * Q.shadowArea) / Q.shadowSize
    const ax = SUN_RIGHT.x
    const az = SUN_RIGHT.z
    const px = tx * ax + tz * az
    const py = tx * SUN_UP.x + ty * SUN_UP.y + tz * SUN_UP.z
    const dx = Math.round(px / texel) * texel - px
    const dy = Math.round(py / texel) * texel - py
    const sx = tx + ax * dx + SUN_UP.x * dy
    const sy = ty + SUN_UP.y * dy
    const sz = tz + az * dx + SUN_UP.z * dy
    this.sun.position.set(sx + SUN_OFF.x, sy + SUN_OFF.y, sz + SUN_OFF.z)
    this.sun.target.position.set(sx, sy, sz)
    this.sun.target.updateMatrixWorld()
  }

  /** кадр разговора: камера сбоку от линии «герой — собеседник», оба в кадре */
  private dialogShot(n: THREE.Vector3) {
    const dx = n.x - this.pos.x
    const dz = n.z - this.pos.z
    const sep = Math.max(0.6, Math.hypot(dx, dz))
    const vx = dx / sep
    const vz = dz / sep
    // перпендикуляр к линии разговора, чуть смещённый «за плечо» героя — лицо собеседника видно лучше
    const px = -vz * this.dlgSide - vx * 0.28
    const pz = vx * this.dlgSide - vz * 0.28
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect
    const dist = clamp((sep / 2 + 1.5) / (0.7 * tanH), 6.6, 15)
    return { yaw: Math.atan2(px, pz), dist, mx: (this.pos.x + n.x) / 2, mz: (this.pos.z + n.z) / 2, my: (this.pos.y + n.y) / 2 }
  }

  private updateGameCamera(dt: number) {
    const cam = this.camera
    const title = this.mode === 'title'
    const free = this.world.freeCam
    if (title) {
      this.camYaw = (free ? 0.45 : 1.0) + Math.sin(this.time * 0.35) * 0.25
      this.camPitch = 0.14
      this.camDistTarget = 5.2
    }
    if (this.debugCam) {
      this.camYaw = this.debugCam.yaw
      this.camPitch = this.debugCam.pitch
      this.camDistTarget = this.debugCam.dist
    }
    const target = new THREE.Vector3(this.pos.x, this.pos.y + 1.25, this.pos.z)
    let distT = this.camDistTarget
    let pitchT = this.camPitch
    if (free && this.dlgNpc) {
      // двойной план: фокус между собеседниками, дистанция и высота подобраны так, чтобы влезли оба
      const e = this.dlgK * this.dlgK * (3 - 2 * this.dlgK)
      const sh = this.dialogShot(this.dlgNpc.pos)
      target.x = lerp(target.x, sh.mx, e)
      target.z = lerp(target.z, sh.mz, e)
      target.y = lerp(target.y, sh.my + 0.55, e)
      distT = lerp(distT, sh.dist, e)
      pitchT = lerp(pitchT, 0.26, e)
    } else if (this.dialog?.npc) {
      const n = this.dialog.npc.pos
      target.x = (target.x + n.x) / 2
      target.z = (target.z + n.z) / 2
      target.y = (this.pos.y + n.y) / 2 + 0.2
      distT = Math.max(7.5, Math.hypot(n.x - this.pos.x, n.z - this.pos.z) * 1.3 + 5)
    } else if (!title && !free) {
      // смотрим чуть вперёд по тропе
      target.x += Math.sin(this.camYaw + Math.PI) * 1.4
      target.z += Math.cos(this.camYaw + Math.PI) * 1.4
    }
    if (this.camEase > 0) this.camEase = Math.max(0, this.camEase - dt)
    const ease = this.camEase > 0
    this.camFocus.lerp(target, this.snapCam ? 1 : 1 - Math.exp(-(title ? 20 : ease ? 4 : 9) * dt))
    this.camDist = lerp(this.camDist, distT, this.snapCam ? 1 : 1 - Math.exp(-3 * dt))
    const pitch = pitchT
    const cp = Math.cos(pitch)
    const dir = new THREE.Vector3(Math.sin(this.camYaw) * cp, Math.sin(pitch), Math.cos(this.camYaw) * cp)
    const want = this.camFocus.clone().addScaledVector(dir, this.camDist)
    if (!free) {
      // в лесу камера не уезжает внутрь зданий
      const bl = this.world.camBlockers
      if (bl.length) {
        const N = 16
        for (let i = 1; i <= N; i++) {
          const u = i / N
          const x = this.camFocus.x + (want.x - this.camFocus.x) * u
          const y = this.camFocus.y + (want.y - this.camFocus.y) * u
          const z = this.camFocus.z + (want.z - this.camFocus.z) * u
          let hit = false
          for (const b of bl) {
            if (y < b.top && Math.hypot(x - b.x, z - b.z) < b.r) {
              hit = true
              break
            }
          }
          if (hit) {
            const uu = Math.max(0.3, (i - 1.5) / N)
            want.copy(this.camFocus).lerp(want, uu)
            break
          }
        }
      }
    } else {
      // на ярмарке камера НИКОГДА не «подъезжает» к герою из-за зданий и деревьев:
      // всё, что загораживает обзор, становится прозрачным (см. OccluderFader).
      // Подстраиваемся только под рельеф: если по пути луча вырастает холм, камера поднимается над ним.
      let lift = 0
      for (let i = 2; i <= 10; i++) {
        const u = i / 10
        const x = this.camFocus.x + (want.x - this.camFocus.x) * u
        const z = this.camFocus.z + (want.z - this.camFocus.z) * u
        const need = this.camFocus.y + (this.world.terrain(x, z) + 0.9 - this.camFocus.y) / u
        lift = Math.max(lift, need - want.y)
      }
      if (lift > 0) want.y += Math.min(lift, 9)
    }
    const floor = Math.max(this.world.terrain(want.x, want.z), this.world.waterY + 0.4) + 0.8
    if (want.y < floor) want.y = floor
    if (this.snapCam) {
      cam.position.copy(want)
      this.snapCam = false
    } else cam.position.lerp(want, title ? 1 : 1 - Math.exp(-(ease ? 4 : 14) * dt))
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5)
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.6
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.6
    }
    cam.lookAt(this.camFocus)

    this.updateFader(dt)
  }

  /** прозрачные преграды: герой (и собеседник) всегда должны быть видны */
  private updateFader(dt: number) {
    const fader = this.world.fader
    if (!fader) return
    const pts = this.fadePts
    pts[0].set(this.pos.x, this.pos.y + 0.5, this.pos.z)
    pts[1].set(this.pos.x, this.pos.y + 1.55, this.pos.z)
    const dnpc = this.dlgNpc
    let n = 2
    if (dnpc) {
      pts[2].set(dnpc.pos.x, dnpc.pos.y + 0.6, dnpc.pos.z)
      pts[3].set(dnpc.pos.x, dnpc.pos.y + dnpc.rig.height, dnpc.pos.z)
      n = 4
    }
    fader.update(this.camera.position, n === 2 ? [pts[0], pts[1]] : pts, dt)
  }
}
