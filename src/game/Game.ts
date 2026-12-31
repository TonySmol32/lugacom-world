import * as THREE from 'three'
import { createRaccoon, animateRaccoon, type RaccoonRig } from './raccoon'
import { createAnimal, type AnimalRig } from './animals'
import { CHECKPOINTS, FINISH_S, GOAL, buildWorld, pathYaw, toWorld, type Collider, type CrateHit, type LevelId, type World } from './level'
import { buildFair } from './fair'
import { COMPUTER_TOAST, INTRO_LINES, NPCS, type Line, type NpcDef } from './dialogs'
import { Particles } from './particles'
import { GameAudio } from './audio'
import { clamp, lerp, lerpAngle, makeTextSprite } from './materials'
import { Haptics, PadInput, type InputMode, type PadStyle } from './input'
import { loadSave, resetSave, writeSave, type SaveData } from './save'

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
}

export interface PromptState {
  text: string
  kind: 'talk' | 'use'
}

export interface GameCallbacks {
  onDialog: (s: DialogState | null) => void
  onPrompt: (p: PromptState | null) => void
  onProgress: (p: ProgressState) => void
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
  /** игрок нажал A / Start на геймпаде в главном меню */
  onPlayRequest?: () => void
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
}

interface DialogRun {
  npc: NpcRuntime | null
  lines: Line[]
  idx: number
  chars: number
  acc: number
}

const STEP = 0.4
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
  audio = new GameAudio()
  private last = performance.now()
  private time = 0
  private raf = 0
  private disposed = false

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
  private inWater = false
  private airT = 0

  // сохранение и прогресс
  private save: SaveData
  /** пакеты, собранные в обучении: попадают в общий счётчик, когда уровень пройден */
  private pending = 0
  private levelBits = 0
  private introPending: boolean
  private checkpoint = 0
  private lastPct = -1
  private teleporting: { t0: number } | null = null
  private arriveAt = -1
  private digitize = 0
  private tpT = 0
  private snapCam = false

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
    this.introPending = !this.save.tutorialDone
    this.level = this.save.tutorialDone ? 'fair' : 'forest'

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.style.touchAction = 'none'
    this.renderer.domElement.style.display = 'block'
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(58, container.clientWidth / container.clientHeight, 0.1, 900)

    // свет
    this.scene.add(new THREE.HemisphereLight(0xc9e6ff, 0x7bbf7a, 1.45))
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    const sc = this.sun.shadow.camera
    sc.left = -26
    sc.right = 26
    sc.top = 26
    sc.bottom = -26
    sc.near = 1
    sc.far = 150
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.05
    this.scene.add(this.sun, this.sun.target)

    this.scene.add(this.particles.mesh)

    this.rig = createRaccoon()
    this.rig.root.scale.setScalar(0.85)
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
    this.cb.onInputMode?.(this.inputMode, this.pad.style)
    if (location.search.includes('debug')) (window as unknown as { __game: Game }).__game = this
    this.raf = requestAnimationFrame(this.loop)
  }

  // ---------------------------------------------------------------- уровни
  /** мир строится при первом заходе */
  private getWorld(id: LevelId): World {
    let w = this.worlds[id]
    if (w) return w
    w = id === 'forest' ? buildWorld() : buildFair()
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
  }

  private resetCamera() {
    const free = this.world.freeCam
    this.camYaw = free ? 0 : 1
    this.camOff = 0
    this.camPitch = free ? 0.4 : 0.36
    this.camDistTarget = free ? 9.4 : 8.8
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.snapCam = true
  }

  private switchLevel(id: LevelId) {
    this.applyLevel(id)
    this.checkpoint = 0
    this.levelBits = 0
    this.scheduled = []
    this.dialog = null
    this.cb.onDialog(null)
    this.placeAtSpawn(0)
    this.resetCamera()
    this.emitProgress(true)
  }

  // ---------------------------------------------------------------- API
  /** есть ли сохранённый прогресс (пройдено обучение) */
  get hasSave() {
    return this.save.tutorialDone
  }
  get packetsTotal() {
    return this.save.packets + this.pending
  }
  get levelId(): LevelId {
    return this.level
  }

  start() {
    if (this.mode === 'play') return
    this.mode = 'play'
    this.audio.init()
    this.requestLock()
    const free = this.world.freeCam
    this.camDistTarget = free ? 9.4 : 8.8
    this.introTurn = 1.1
    this.camPitch = free ? 0.4 : 0.36
    this.camOff = 0
    if (this.level === 'fair') {
      this.cb.onLevelTitle(this.world.name, 'Площадь праздника')
      this.cb.onToast('Собирай пакеты данных и разбивай ящики. Лавки пока закрыты — ярмарка ещё не началась!', 5200)
    } else if (this.introPending) {
      this.introPending = false
      this.startMonologue()
    } else {
      this.cb.onToast(`Беги вперёд по лесу к компьютеру! ${this.jumpHint()}`, 4200)
    }
  }

  /** новая игра: сброс сохранения, обучающий уровень */
  newGame() {
    if (this.mode === 'play') return
    this.save = resetSave()
    this.pending = 0
    this.introPending = true
    this.teleporting = null
    this.arriveAt = -1
    this.digitize = 0
    this.cb.onFade(0, 0)
    if (this.level !== 'forest') this.switchLevel('forest')
    else this.resetForest()
    this.start()
  }

  /** перезапуск учебного уровня (пакеты, не засчитанные в общий счёт, пропадают) */
  private resetForest() {
    this.world.resetCheckpoints()
    this.world.setComputerOn(false)
    this.world.resetBits()
    this.levelBits = 0
    this.pending = 0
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
    this.resetCamera()
    this.introTurn = 0.6
    this.audio.setMusicLevel(0.55)
    this.emitProgress(true)
  }

  /** выйти в главное меню: учебный уровень сбрасывается, на ярмарке всё остаётся как есть */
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
    if (this.level === 'forest') this.resetForest()
    this.introTurn = 0
    this.promptKey = ''
    this.cb.onPrompt(null)
    this.cb.onExit?.()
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
      if (this.padJump) {
        this.padJump = false
        this.setJump(false)
      }
      return
    }
    if (f.activity) this.setInputMode('gamepad')
    else if (this.padStyleSent !== this.pad.style && this.inputMode === 'gamepad') this.setInputMode('gamepad')
    if (this.mode === 'title') {
      this.padJump = f.jumpHeld
      if (f.confirmPressed) this.cb.onPlayRequest?.()
      return
    }
    if (f.menuPressed) {
      this.exitToMenu()
      return
    }
    this.padMove.x = f.mx
    this.padMove.y = f.my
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
  rotateCamera(dx: number, dy: number) {
    this.addCamOff(-dx)
    this.camPitch = clamp(this.camPitch + dy, -0.05, 1.25)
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(w, h)
    const aspect = w / h
    this.camera.aspect = aspect
    // на узких (портретных) экранах расширяем угол обзора, чтобы всё помещалось
    this.camera.fov = aspect >= 1.3 ? 58 : clamp(58 + (1.3 - aspect) * 34, 58, 82)
    this.camera.updateProjectionMatrix()
  }
  private requestLock() {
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
    if (was && !this.locked && this.mode === 'play' && document.hasFocus() && !document.hidden) this.exitToMenu()
  }
  private onMouseLeave = () => {
    this.mouseN.active = false
  }
  private onContext = (e: Event) => e.preventDefault()
  private onKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    if (e.code === 'Escape') {
      if (this.mode === 'play') {
        e.preventDefault()
        this.exitToMenu()
      }
      return
    }
    if (e.repeat) return
    this.setInputMode('keyboard')
    this.keys.add(e.code)
    if (e.code === 'Space') this.setJump(true)
    if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'KeyF') this.interactQueued = true
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyX') this.poundQueued = true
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
      if (this.mode === 'play' && !this.locked) this.requestLock()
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
        if (this.mode === 'play') this.rotateCamera(e.movementX * 0.0032, e.movementY * 0.0026)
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
    if (this.mode === 'play') this.rotateCamera(dx * 0.006, dy * 0.0045)
  }
  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.camPointer) this.camPointer = null
  }
  private onWheel = (e: WheelEvent) => {
    if (this.mode !== 'play') return
    this.camDistTarget = clamp(this.camDistTarget + e.deltaY * 0.01, 5, 16)
  }

  // ---------------------------------------------------------------- NPC
  private buildNpcs(id: LevelId, world: World, group: THREE.Group): NpcRuntime[] {
    const list: NpcRuntime[] = []
    for (const def of NPCS) {
      if (def.level !== id) continue
      const rig = createAnimal(def.kind, def.outfit)
      let x = def.x
      let z = def.z
      if (def.walk) {
        x = def.walk.cx + def.walk.rx * Math.cos(def.walk.ph)
        z = def.walk.cz + def.walk.rz * Math.sin(def.walk.ph)
      }
      const gy = world.terrain(x, z)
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
    const pct = this.level === 'forest' ? Math.floor((clamp(-this.pos.z, 0, FINISH_S) / FINISH_S) * 100) : 0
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
    })
  }
  private _bitsDirty = false

  private updateNpcs(dt: number) {
    const t = this.time
    const play = this.mode === 'play'
    let nearest: NpcRuntime | null = null
    let nd = 3.6
    const chatters: { n: NpcRuntime; d: number }[] = []
    const k10 = 1 - Math.exp(-10 * dt)
    for (const n of this.npcs) {
      const def = n.def
      const rig = n.rig
      const talkingToMe = this.dialog?.npc === n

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
      if (Math.abs(this.pos.y - n.pos.y) < 3 && d < nd && play && !this.teleporting) {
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
      pm.opacity = clamp((16 - d) / 4, 0, 1)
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
    const me = !!line.me || !npc
    this.cb.onDialog({
      name: me ? 'Лугаком' : npc!.name,
      species: me ? 'Енот' : npc!.species,
      color: me ? '#7fb0ff' : npc!.color,
      shown: text.slice(0, d.chars),
      full: text,
      done: d.chars >= text.length,
      page: d.idx + 1,
      pages: d.lines.length,
      me,
    })
  }

  private startDialog(n: NpcRuntime) {
    this.dialog = { npc: n, lines: n.def.lines, idx: 0, chars: 0, acc: 0 }
    this.audio.talkStart()
    this.haptics.talk()
    this.cb.onPrompt(null)
    this.promptKey = ''
    this.emitDialog()
  }

  /** монолог Лугакома в начале новой игры */
  private startMonologue() {
    this.dialog = { npc: null, lines: INTRO_LINES, idx: 0, chars: 0, acc: 0 }
    this.audio.talkStart()
    this.haptics.talk()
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
      this.emitDialog()
    }
  }

  private endDialog() {
    const n = this.dialog!.npc
    this.dialog = null
    this.cb.onDialog(null)
    this.audio.star()
    if (n) {
      n.talked = true
      this.particles.burst(n.pos.x, n.pos.y + n.rig.height + 0.6, n.pos.z, 22, 4, [0xffe14a, 0xfff6a0, 0xffffff, 0xff9ad2], 0.2, 1.0, 4, -6)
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
    this.pos.set(sp.x, this.world.terrain(sp.x, sp.z), sp.z)
    this.vel.set(0, 0, 0)
    this.grounded = true
    this.pounding = false
    this.flip = 0
    this.flipping = false
    this.spin = 0
    this.chain = 0
    this.facing = sp.facing
  }

  private respawn() {
    this.particles.burst(this.pos.x, this.world.waterY + 0.2, this.pos.z, 30, 4, [0x8feaff, 0xffffff], 0.25, 0.9, 7)
    this.audio.splash()
    this.placeAtSpawn(this.checkpoint)
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.cb.onToast('Бульк! Лугаком вернулся на чекпоинт.', 2200)
  }

  private stepPlayer(dt: number) {
    const p = this.pos
    const v = this.vel
    const now = this.time
    const canControl = this.mode === 'play' && !this.dialog && !this.teleporting
    const k = this.keys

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
    const maxSp = 8.4
    const hasIn = Math.hypot(wx, wz) > 0.05
    const acc = (this.grounded ? (hasIn ? 52 : 40) : hasIn ? 24 : 3) * dt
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
      this.facing = lerpAngle(this.facing, Math.PI, 1 - Math.exp(-6 * dt))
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

    // ---- удар вниз
    if (this.poundQueued && canControl && !this.grounded && !this.pounding && p.y - this.groundAt(p.x, p.z, p.y).h > 0.9) {
      this.pounding = true
      this.poundT = 0
      v.y = 0
      this.flipping = false
      this.flip = 0
    }
    this.poundQueued = false

    // ---- горизонтальное движение
    p.x += v.x * dt
    p.z += v.z * dt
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
      }
    }
    if (!this.grounded) {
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
    } else if (p.y > this.world.waterY + 0.4) this.inWater = false
    if (p.y < this.world.deathY) this.respawn()

    // пыль при беге
    if (this.grounded && hs > 5.2) {
      this.dustT -= dt
      if (this.dustT <= 0) {
        this.dustT = 0.13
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
    }
    this.grounded = true
    this.jumping = false
    this.flipping = false
    this.flip = 0
    this.pounding = false
    this.spin = 0
    this.lastLand = now
    this.lastGrounded = now
    if (c && c.bounce) {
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
    for (const h of hits) {
      this.particles.burst(h.x, h.y + 0.5, h.z, 30, 5.5, [0xc28d54, 0x8a5a2c, 0xe0b070, 0x6b4423], 0.24, 0.95, 5.5, -16)
      this.particles.burst(h.x, h.y + 0.7, h.z, 14, 4, [0x59e0ff, 0xffffff, 0x9fffd8], 0.15, 0.7, 4.5, -6)
    }
    this.audio.crate()
    this.haptics.pound()
    this.shake = Math.max(this.shake, 0.6)
    this.cb.onToast(`Ящик разбит! Из него посыпались пакеты данных: +${hits.reduce((s, h) => s + h.n, 0)} ◆ рядом`, 2200)
  }

  // ---------------------------------------------------------------- телепорт
  private startTeleport() {
    this.teleporting = { t0: this.time }
    this.world.setComputerOn(true)
    this.audio.teleport()
    this.haptics.finish()
    this.cb.onPrompt(null)
    this.promptKey = ''
    this.cb.onToast(COMPUTER_TOAST, 2400)
    this.scheduled.push({ t: this.time + 0.95, fn: () => this.cb.onFade(1, 450) })
    this.scheduled.push({ t: this.time + 1.5, fn: () => this.arriveAtFair() })
  }

  private arriveAtFair() {
    if (!this.teleporting) return
    // пакеты из обучения попадают в общий счётчик, обучение отмечено как пройденное
    this.save.packets += this.pending
    this.pending = 0
    this.save.tutorialDone = true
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
      fn: () => this.cb.onToast('Ярмарка ещё не началась: лавки закрыты. Собирай пакеты данных и разбивай ящики!', 5200),
    })
  }

  // ---------------------------------------------------------------- цикл
  private loop = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    const nowMs = performance.now()
    const dt = Math.min((nowMs - this.last) / 1000, 0.05)
    this.last = nowMs
    this.time += dt
    this.update(dt)
    this.renderer.render(this.scene, this.camera)
  }

  private addCamOff(d: number) {
    this.camOff = this.world.freeCam ? this.camOff + d : clamp(this.camOff + d, -1.6, 1.6)
    this.camIdle = 0
  }

  private update(dt: number) {
    this.pollPad(dt)
    // отложенные события
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      if (this.time >= this.scheduled[i].t) {
        const f = this.scheduled[i].fn
        this.scheduled.splice(i, 1)
        f()
      }
    }

    // камера: в лесу следует вдоль тропы, на ярмарке — свободная
    const free = this.world.freeCam
    if (this.mode === 'play') {
      const rot = (this.keys.has('KeyR') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0)
      if (rot) this.addCamOff(rot * dt * 2)
      // мышь без захвата: камера плавно поворачивается, когда курсор у краёв экрана
      if (this.mouseN.active && !this.locked && !this.dialog) {
        const dz = 0.38
        const ax = Math.abs(this.mouseN.x)
        const ay = Math.abs(this.mouseN.y)
        if (ax > dz) this.rotateCamera(Math.sign(this.mouseN.x) * ((ax - dz) / (1 - dz)) * 1.7 * dt, 0)
        if (ay > 0.55) this.rotateCamera(0, Math.sign(this.mouseN.y) * ((ay - 0.55) / 0.45) * 1.1 * dt)
      }
      this.camIdle += dt
      if (!free && this.camPointer === null && this.camIdle > (this.locked ? 2.6 : 1.2)) this.camOff *= Math.exp(-1.8 * dt)
      let target = this.camOff
      if (!free) target += pathYaw(clamp(-this.pos.z, -8, 240) + 4)
      this.camYaw = lerpAngle(this.camYaw, target, 1 - Math.exp(-7 * dt))
    }

    // физика (в 2 подшага при просадке FPS)
    const steps = dt > 0.026 ? 2 : 1
    for (let i = 0; i < steps; i++) this.stepPlayer(dt / steps)

    if (this.mode === 'play') {
      // пакеты данных
      const got = this.world.collectBits(this.pos)
      if (got.length) {
        for (const b of got) {
          this.particles.burst(b.x, b.y, b.z, 9, 3, [0x59e0ff, 0x59ffb0, 0xffffff], 0.16, 0.6, 2.5, -4)
        }
        this.levelBits += got.length
        if (this.level === 'fair') {
          this.save.packets += got.length
          writeSave(this.save)
        } else this.pending += got.length
        this.audio.bit()
        this.haptics.bit()
        this._bitsDirty = true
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
      }
      this.emitProgress()
    }

    const nearest = this.updateNpcs(dt)

    // компьютер-телепорт на острове в конце леса
    let useComputer = false
    if (this.mode === 'play' && this.level === 'forest' && !this.teleporting && !this.dialog && this.grounded && this.pos.y > GOAL.top - 0.6) {
      const cp = this.world.computerPos
      useComputer = Math.hypot(this.pos.x - cp.x, this.pos.z - cp.z) < 3.6
    }

    // подсказка «нажми E»
    let prompt: PromptState | null = null
    if (this.mode === 'play' && !this.dialog && !this.teleporting) {
      if (useComputer) prompt = { text: 'Включить компьютер', kind: 'use' }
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
      if (this.mode === 'play' && !this.teleporting) {
        if (this.dialog) this.advanceDialog()
        else if (this.interactQueued && this.grounded) {
          if (useComputer) this.startTeleport()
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
          if (ch !== ' ' && d.chars % 2 === 0) this.audio.blip(line.me || !d.npc ? 700 : d.npc.def.pitch)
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
    if (hs < 0.3 && this.grounded) this.idleT += dt
    else this.idleT = 0
    const title = this.mode === 'title'
    const waving = title || (this.idleT > 3 && this.idleT % 7 < 2.6)
    if (title) this.facing = lerpAngle(this.facing, this.camYaw + 0.28, 1 - Math.exp(-4 * dt))
    const dig = this.digitize
    this.rig.root.position.set(this.pos.x, this.pos.y + dig * 1.1, this.pos.z)
    this.rig.root.scale.setScalar(0.85 * (1 - dig * 0.93))
    this.rig.root.rotation.y = this.facing
    animateRaccoon(this.rig, {
      dt,
      t: this.time,
      speed: clamp(hs / 8.4, 0, 1),
      grounded: this.grounded,
      vy: this.vel.y,
      squash: this.squash,
      flip: this.flip,
      spin: this.spin + dig * 18,
      pounding: this.pounding,
      waving,
      talking: !!this.dialog,
      cheering: !!this.teleporting,
    })

    this.particles.update(dt)
    this.world.update(this.time, dt, this.pos)
    this.updateCamera(dt)
  }

  private updateCamera(dt: number) {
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
    const pitchT = this.camPitch
    if (this.dialog?.npc) {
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
    this.camFocus.lerp(target, this.snapCam ? 1 : 1 - Math.exp(-(title ? 20 : 9) * dt))
    this.camDist = lerp(this.camDist, distT, this.snapCam ? 1 : 1 - Math.exp(-3 * dt))
    const pitch = pitchT
    const cp = Math.cos(pitch)
    const dir = new THREE.Vector3(Math.sin(this.camYaw) * cp, Math.sin(pitch), Math.cos(this.camYaw) * cp)
    const want = this.camFocus.clone().addScaledVector(dir, this.camDist)
    // камера не уезжает внутрь зданий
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
    const floor = Math.max(this.world.terrain(want.x, want.z), this.world.waterY + 0.4) + 0.8
    if (want.y < floor) want.y = floor
    if (this.snapCam) {
      cam.position.copy(want)
      this.snapCam = false
    } else cam.position.lerp(want, title ? 1 : 1 - Math.exp(-14 * dt))
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5)
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.6
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.6
    }
    cam.lookAt(this.camFocus)

    // небо следует за камерой
    this.world.sky.position.copy(cam.position)
    // тень следует за игроком
    this.sun.position.set(this.pos.x + 32, this.pos.y + 52, this.pos.z + 24)
    this.sun.target.position.copy(this.pos)
    this.sun.target.updateMatrixWorld()
  }
}
