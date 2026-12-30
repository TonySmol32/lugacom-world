import * as THREE from 'three'
import { createRaccoon, animateRaccoon, type RaccoonRig } from './raccoon'
import { createAnimal, type AnimalRig } from './animals'
import {
  CHECKPOINTS,
  DEATH_Y,
  FINISH_S,
  GOAL,
  LEVEL_END_S,
  SPAWN_S,
  WATER_Y,
  boundLeft,
  boundRight,
  buildWorld,
  pathX,
  pathYaw,
  terrainHeight,
  toWorld,
  type Collider,
  type World,
} from './level'
import { NPCS, type NpcDef } from './dialogs'
import { Particles } from './particles'
import { GameAudio } from './audio'
import { clamp, lerp, lerpAngle, makeTextSprite } from './materials'
import { Haptics, PadInput, type InputMode, type PadStyle } from './input'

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
  bits: number
  total: number
  pct: number
}

export interface FinishInfo {
  bits: number
  total: number
  time: number
}

export interface GameCallbacks {
  onDialog: (s: DialogState | null) => void
  onPrompt: (name: string | null) => void
  onProgress: (p: ProgressState) => void
  onToast: (msg: string, ms?: number) => void
  onFinish: (f: FinishInfo | null) => void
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
  marker: THREE.Sprite
  plate: THREE.Sprite
  bubbles: Map<string, THREE.Sprite[]>
  hopT: number
  hopY: number
  yaw: number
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
  private world: World
  private rig: RaccoonRig
  private particles = new Particles(700)
  private sun: THREE.DirectionalLight
  audio = new GameAudio()
  private npcs: NpcRuntime[] = []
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

  // прогресс уровня
  private bits = 0
  private checkpoint = 0
  private lastPct = -1
  private playTime = 0
  private finished = false
  private finishT = 0
  private cheerNext = 0
  private airT = 0
  private cheerSpot = new THREE.Vector3()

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
  private finishShown = false

  // диалог
  private dialog: { npc: NpcRuntime; idx: number; chars: number; acc: number } | null = null
  private promptName: string | null = null
  private scheduled: { t: number; fn: () => void }[] = []

  constructor(container: HTMLElement, cb: GameCallbacks) {
    this.container = container
    this.cb = cb

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.style.touchAction = 'none'
    this.renderer.domElement.style.display = 'block'
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(58, container.clientWidth / container.clientHeight, 0.1, 900)
    this.scene.fog = new THREE.Fog(0xe3d6ff, 60, 300)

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

    this.world = buildWorld()
    this.scene.add(this.world.group)
    this.scene.add(this.particles.mesh)

    this.rig = createRaccoon()
    this.rig.root.scale.setScalar(0.85)
    this.scene.add(this.rig.root)
    this.placeAtCheckpoint(0)

    this.buildNpcs()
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

    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.haptics.mode = this.inputMode
    this.cb.onInputMode?.(this.inputMode, this.pad.style)
    if (location.search.includes('debug')) (window as unknown as { __game: Game }).__game = this
    this.raf = requestAnimationFrame(this.loop)
  }

  // ---------------------------------------------------------------- API
  start() {
    if (this.mode === 'play') return
    this.mode = 'play'
    this.audio.init()
    this.requestLock()
    this.camDistTarget = 8.8
    this.introTurn = 1.1
    this.camPitch = 0.36
    this.camOff = 0
    this.cb.onToast(`Беги вперёд по лесу к флажку! ${this.jumpHint()}`, 4200)
  }
  restart() {
    this.finishShown = false
    this.world.resetCheckpoints()
    this.finished = false
    this.world.setFlagJoy(false)
    this.world.resetBits()
    this.bits = 0
    this.checkpoint = 0
    this.playTime = 0
    this.scheduled = []
    this.dialog = null
    this.cb.onDialog(null)
    this.cb.onFinish(null)
    for (const n of this.npcs) n.talked = false
    this.placeAtCheckpoint(0)
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.camOff = 0
    this.camPitch = 0.36
    this.camDistTarget = 8.8
    this.introTurn = 0.6
    this.audio.setMusicLevel(0.55)
    this.emitProgress(true)
  }
  /** выйти в главное меню: сброс уровня, камера возвращается к титульному виду */
  exitToMenu() {
    if (this.mode !== 'play') return
    this.mode = 'title'
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.()
    this.keys.clear()
    this.stick.x = 0
    this.stick.y = 0
    this.jumpHeld = false
    this.haptics.stop()
    this.restart()
    this.introTurn = 0
    this.promptName = null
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
    return t.replace('{JUMP}', m === 'keyboard' ? j : `кнопку ${j}`)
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
    if (this.finishShown) {
      this.padJump = f.jumpHeld // не прыгать от удержанной кнопки после «играть снова»
      if (f.jumpPressed) this.restart()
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
    if (f.camRot) {
      this.camOff = clamp(this.camOff + f.camRot * dt * 2, -1.6, 1.6)
      this.camIdle = 0
    }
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
    this.camOff = clamp(this.camOff - dx, -1.6, 1.6)
    this.camIdle = 0
    this.camPitch = clamp(this.camPitch + dy, -0.05, 1.25)
  }
  setMuted(m: boolean) {
    this.audio.setMuted(m)
  }
  /** для отладки: телепорт по уровню */
  debugTeleport(s: number, lat = 0, y?: number) {
    const w = toWorld(s, lat)
    this.pos.set(w.x, y ?? terrainHeight(w.x, w.z), w.z)
    this.vel.set(0, 0, 0)
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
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
  private buildNpcs() {
    for (const def of NPCS) {
      const rig = createAnimal(def.kind)
      const gy = this.groundAt(def.x, def.z, 80).h
      rig.root.position.set(def.x, gy, def.z)
      rig.root.rotation.y = def.face
      this.scene.add(rig.root)

      const plate = makeTextSprite(`${def.species} ${def.name}`, { color: def.color, bg: 'rgba(20,16,60,0.78)', border: def.color, size: 40 })
      plate.scale.multiplyScalar(1.3)
      plate.position.set(def.x, gy + rig.height + 0.45, def.z)
      this.scene.add(plate)

      const marker = makeTextSprite('!', { color: '#ffe14a', size: 90 })
      marker.scale.multiplyScalar(1.5)
      marker.visible = false
      this.scene.add(marker)

      const bubbles = new Map<string, THREE.Sprite[]>()
      this.npcs.push({
        def,
        rig,
        pos: new THREE.Vector3(def.x, gy, def.z),
        talked: false,
        marker,
        plate,
        bubbles,
        hopT: Math.random() * 3,
        hopY: 0,
        yaw: def.face,
      })
    }
  }

  /** реплики-пузыри над зайчиком: «ПРОБЕЛ» / «A» / «ПРЫЖОК» — по текущему устройству */
  private bubbleSet(n: NpcRuntime): THREE.Sprite[] {
    const key = this.inputMode === 'gamepad' ? `gamepad:${this.pad.style}` : this.inputMode
    let set = n.bubbles.get(key)
    if (!set) {
      set = bubbleTexts(this.inputMode, this.pad.style).map((txt) => {
        const b = makeTextSprite(txt, { color: '#2b2090', bg: 'rgba(255,255,255,0.96)', border: '#ffc83a', size: 46 })
        b.scale.multiplyScalar(1.7)
        b.visible = false
        this.scene.add(b)
        return b
      })
      n.bubbles.set(key, set)
    }
    return set
  }

  private emitProgress(force = false) {
    const s = clamp(-this.pos.z, 0, FINISH_S)
    const pct = this.finished ? 100 : Math.floor((s / FINISH_S) * 100)
    if (!force && pct === this.lastPct && !this._bitsDirty) return
    this._bitsDirty = false
    this.lastPct = pct
    this.cb.onProgress({ bits: this.bits, total: this.world.bitsTotal, pct })
  }
  private _bitsDirty = false

  private updateNpcs(dt: number) {
    const t = this.time
    let nearest: NpcRuntime | null = null
    let nd = 3.6
    for (const n of this.npcs) {
      const dx = this.pos.x - n.pos.x
      const dz = this.pos.z - n.pos.z
      const d = Math.hypot(dx, dz)
      if (Math.abs(this.pos.y - n.pos.y) < 3 && d < nd && this.mode === 'play' && !this.finished) {
        nearest = n
        nd = d
      }
      const rig = n.rig
      const talkingToMe = this.dialog?.npc === n
      // поворот к игроку
      const want = Math.atan2(dx, dz)
      if (d < 14 || talkingToMe) n.yaw = lerpAngle(n.yaw, want, 1 - Math.exp(-6 * dt))
      else n.yaw = lerpAngle(n.yaw, n.def.face, 1 - Math.exp(-2 * dt))
      rig.root.rotation.y = n.yaw

      // прыжки
      let hy = 0
      let sq = 1
      if (n.def.hops) {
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
      n.hopY = hy
      rig.root.position.y = n.pos.y + hy
      const breathe = Math.sin(t * 2 + n.pos.x) * 0.015
      rig.body.scale.set(1 / Math.sqrt(sq + breathe), sq + breathe, 1 / Math.sqrt(sq + breathe))

      // голова следит
      const rel0 = want - n.yaw
      const rel = Math.atan2(Math.sin(rel0), Math.cos(rel0))
      const hty = d < 14 ? clamp(rel, -0.8, 0.8) : 0
      const htx = d < 14 ? clamp((this.pos.y + 1 - (n.pos.y + rig.height * 0.8)) * 0.1, -0.3, 0.3) : 0
      rig.head.rotation.y = lerp(rig.head.rotation.y, hty, 1 - Math.exp(-8 * dt))
      rig.head.rotation.x = lerp(rig.head.rotation.x, htx, 1 - Math.exp(-8 * dt))

      // руки: зовёт и машет — «прыгай!»
      const near = d < 16
      const wave = near ? -(2.4 + Math.sin(t * 9 + n.pos.x) * 0.3) : -0.16
      rig.armR.rotation.z = lerp(rig.armR.rotation.z, wave, 1 - Math.exp(-10 * dt))
      rig.armL.rotation.z = lerp(rig.armL.rotation.z, talkingToMe ? 0.7 + Math.sin(t * 6) * 0.2 : near ? 2.2 + Math.sin(t * 9 + 1) * 0.3 : 0.16, 1 - Math.exp(-10 * dt))
      if (rig.tail) rig.tail.rotation.z = Math.sin(t * 2.5 + n.pos.z) * 0.15

      // подписи
      const topY = n.pos.y + hy + rig.height
      n.plate.position.set(n.pos.x, topY + 0.35, n.pos.z)
      const pm = n.plate.material as THREE.SpriteMaterial
      pm.opacity = clamp((16 - d) / 4, 0, 1)
      n.plate.visible = pm.opacity > 0.02 && this.mode === 'play'
      // реплика-пузырь над зайчиком
      if (n.def.id === 'rabbit') {
        const showB = this.mode === 'play' && !this.dialog && !this.finished && d < 22
        const cur = this.bubbleSet(n)
        const bi = Math.floor(t / 2.4) % cur.length
        n.bubbles.forEach((set) => set.forEach((b) => (b.visible = false)))
        if (showB) {
          const b = cur[bi]
          b.visible = true
          b.position.set(n.pos.x, topY + 1.25 + Math.sin(t * 4) * 0.06, n.pos.z)
        }
      }
    }
    const name = nearest && !this.dialog ? `${nearest.def.species} ${nearest.def.name}` : null
    if (name !== this.promptName) {
      this.promptName = name
      this.cb.onPrompt(name)
    }
    return nearest
  }

  // ---------------------------------------------------------------- диалоги
  private emitDialog() {
    const d = this.dialog
    if (!d) {
      this.cb.onDialog(null)
      return
    }
    const line = d.npc.def.lines[d.idx]
    const text = this.fmt(line.t)
    this.cb.onDialog({
      name: line.me ? 'Лугаком' : d.npc.def.name,
      species: line.me ? 'Енот' : d.npc.def.species,
      color: line.me ? '#7fb0ff' : d.npc.def.color,
      shown: text.slice(0, d.chars),
      full: text,
      done: d.chars >= text.length,
      page: d.idx + 1,
      pages: d.npc.def.lines.length,
      me: !!line.me,
    })
  }

  private startDialog(n: NpcRuntime) {
    this.dialog = { npc: n, idx: 0, chars: 0, acc: 0 }
    this.audio.talkStart()
    this.haptics.talk()
    this.cb.onPrompt(null)
    this.promptName = null
    this.emitDialog()
  }

  private advanceDialog() {
    const d = this.dialog
    if (!d) return
    const line = d.npc.def.lines[d.idx]
    const text = this.fmt(line.t)
    if (d.chars < text.length) {
      d.chars = text.length
      this.emitDialog()
      return
    }
    d.idx++
    d.chars = 0
    d.acc = 0
    if (d.idx >= d.npc.def.lines.length) {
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
    n.talked = true
    this.audio.star()
    this.particles.burst(n.pos.x, n.pos.y + n.rig.height + 0.6, n.pos.z, 22, 4, [0xffe14a, 0xfff6a0, 0xffffff, 0xff9ad2], 0.2, 1.0, 4, -6)
  }

  // ---------------------------------------------------------------- физика
  groundAt(x: number, z: number, feetY: number): { h: number; c: Collider | null } {
    let h = terrainHeight(x, z)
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

  private placeAtCheckpoint(i: number) {
    const w = toWorld(CHECKPOINTS[i].s, i === 0 ? 0 : 0.0)
    this.pos.set(w.x, terrainHeight(w.x, w.z), w.z)
    this.vel.set(0, 0, 0)
    this.grounded = true
    this.pounding = false
    this.flip = 0
    this.flipping = false
    this.spin = 0
    this.chain = 0
    this.facing = Math.PI
  }

  private respawn() {
    this.particles.burst(this.pos.x, WATER_Y + 0.2, this.pos.z, 30, 4, [0x8feaff, 0xffffff], 0.25, 0.9, 7)
    this.audio.splash()
    this.placeAtCheckpoint(this.checkpoint)
    this.camFocus.set(this.pos.x, this.pos.y + 1.2, this.pos.z)
    this.cb.onToast('Бульк! Лугаком вернулся на чекпоинт.', 2200)
  }

  private stepPlayer(dt: number) {
    const p = this.pos
    const v = this.vel
    const now = this.time
    const canControl = this.mode === 'play' && !this.dialog && !this.finished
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
    // автоматически подходим к месту ликования у флажка
    let arrived = false
    if (this.finished) {
      const dx = this.cheerSpot.x - p.x
      const dz = this.cheerSpot.z - p.z
      const d = Math.hypot(dx, dz)
      if (d > 0.35 && this.time - this.finishT < 3) {
        wx = (dx / d) * Math.min(1, d)
        wz = (dz / d) * Math.min(1, d)
      } else arrived = true
    }
    const maxSp = 8.4 * (this.finished ? 0.55 : 1)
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
    } else if (hs > 0.6 && !this.pounding && (canControl || this.finished)) {
      this.facing = lerpAngle(this.facing, Math.atan2(v.x, v.z), 1 - Math.exp(-16 * dt))
    } else if (this.finished && arrived) {
      this.facing = lerpAngle(this.facing, this.camYaw, 1 - Math.exp(-8 * dt))
    }

    // ---- ликование: подпрыгивает на месте
    if (this.finished && arrived && this.grounded && now >= this.cheerNext) {
      v.y = 9.6
      this.grounded = false
      this.jumping = false
      this.airT = 0
      this.cheerNext = now + 0.85
      this.squashV = 6
      this.audio.jump(2)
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

    // ---- границы коридора
    {
      const s = -p.z
      const cx = pathX(s)
      const lat = p.x - cx
      const bl = boundLeft(s)
      const br = boundRight(s)
      if (lat < -bl) {
        p.x = cx - bl
        if (v.x < 0) v.x = 0
      } else if (lat > br) {
        p.x = cx + br
        if (v.x > 0) v.x = 0
      }
      if (s < -7) {
        p.z = 7
        if (v.z > 0) v.z = 0
      }
      if (s > LEVEL_END_S) {
        p.z = -LEVEL_END_S
        if (v.z < 0) v.z = 0
      }
    }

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
      // кувырок радости — полный оборот за время прыжка
      if (this.finished && !this.pounding) this.spin = clamp(this.airT / 0.56, 0, 1) * Math.PI * 2
    }

    // вода (река)
    if (p.y < WATER_Y && !this.inWater) {
      this.inWater = true
      this.particles.burst(p.x, WATER_Y + 0.1, p.z, 22, 3.5, [0x8feaff, 0xffffff], 0.22, 0.8, 6)
      this.audio.splash()
      this.haptics.splash()
    } else if (p.y > WATER_Y + 0.4) this.inWater = false
    if (p.y < DEATH_Y) this.respawn()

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

  // ---------------------------------------------------------------- финиш
  private startFinish() {
    this.finished = true
    this.finishT = this.time
    this.cheerNext = this.time + 0.5
    const fp = this.world.flagPos
    this.cheerSpot.set(fp.x - 2.3, fp.y, fp.z + 1.5)
    this.world.setFlagJoy(true)
    this.audio.star()
    this.haptics.finish()
    this.audio.setMusicLevel(0.4)
    this.emitProgress(true)
    for (let i = 0; i < 12; i++) {
      this.scheduled.push({
        t: this.time + 0.2 + i * 0.4,
        fn: () => {
          const a = Math.random() * Math.PI * 2
          const r = 1.5 + Math.random() * 4
          const cols = [0xff5fa8, 0x59e0ff, 0xffe14a, 0x7dffb0, 0xb48cff, 0x1d4be8, 0x19d6a0]
          this.particles.burst(fp.x + Math.cos(a) * r, fp.y + 3 + Math.random() * 4, fp.z + Math.sin(a) * r, 44, 6, cols, 0.26, 1.4, 2, -5)
          if (i % 2 === 0) this.audio.star()
        },
      })
    }
    this.scheduled.push({
      t: this.time + 2.4,
      fn: () => {
        this.finishShown = true
        this.cb.onFinish({ bits: this.bits, total: this.world.bitsTotal, time: this.playTime })
      },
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

    // камера: следует вдоль тропы, мышь/клавиши — лёгкий поворот, потом возвращается
    if (this.mode === 'play') {
      const rot = (this.keys.has('KeyR') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0)
      if (rot) {
        this.camOff = clamp(this.camOff + rot * dt * 2, -1.6, 1.6)
        this.camIdle = 0
      }
      // мышь без захвата: камера плавно поворачивается, когда курсор у краёв экрана
      if (this.mouseN.active && !this.locked && !this.dialog && !this.finished) {
        const dz = 0.38
        const ax = Math.abs(this.mouseN.x)
        const ay = Math.abs(this.mouseN.y)
        if (ax > dz) this.rotateCamera(Math.sign(this.mouseN.x) * ((ax - dz) / (1 - dz)) * 1.7 * dt, 0)
        if (ay > 0.55) this.rotateCamera(0, Math.sign(this.mouseN.y) * ((ay - 0.55) / 0.45) * 1.1 * dt)
      }
      this.camIdle += dt
      if (this.camPointer === null && this.camIdle > (this.locked ? 2.6 : 1.2)) this.camOff *= Math.exp(-1.8 * dt)
      const s = clamp(-this.pos.z, -8, 240)
      let target = pathYaw(s + 4) + this.camOff
      let rate = 7
      if (this.finished) {
        target = Math.PI + 0.55
        rate = 2.4
      }
      this.camYaw = lerpAngle(this.camYaw, target, 1 - Math.exp(-rate * dt))
      if (!this.finished) this.playTime += dt
    }

    // физика (в 2 подшага при просадке FPS)
    const steps = dt > 0.026 ? 2 : 1
    for (let i = 0; i < steps; i++) this.stepPlayer(dt / steps)

    if (this.mode === 'play') {
      // «биты»
      const got = this.world.collectBits(this.pos)
      if (got.length) {
        for (const b of got) {
          this.bits++
          this.particles.burst(b.x, b.y, b.z, 9, 3, [0x59e0ff, 0x59ffb0, 0xffffff], 0.16, 0.6, 2.5, -4)
        }
        this.audio.bit()
        this.haptics.bit()
        this._bitsDirty = true
      }
      // чекпоинты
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
      // финиш у флажка
      if (!this.finished && this.grounded && this.pos.y > GOAL.top - 0.5) {
        const fp = this.world.flagPos
        if (Math.hypot(this.pos.x - fp.x, this.pos.z - fp.z) < 3.7) this.startFinish()
      }
      this.emitProgress()
    }

    const nearest = this.updateNpcs(dt)

    // диалог / взаимодействие
    const spaceAdvance = !!this.dialog && this.jumpAt > this.time - 0.05
    if (this.interactQueued || spaceAdvance) {
      if (this.mode === 'play') {
        if (this.dialog) this.advanceDialog()
        else if (nearest && this.grounded && this.interactQueued) {
          this.startDialog(nearest)
        }
      }
      if (spaceAdvance) this.jumpAt = -10
    }
    this.interactQueued = false
    if (this.dialog) {
      const d = this.dialog
      const line = d.npc.def.lines[d.idx]
      const text = this.fmt(line.t)
      if (d.chars < text.length) {
        d.acc += dt * 42
        let changed = false
        while (d.acc >= 1 && d.chars < text.length) {
          d.acc -= 1
          d.chars++
          changed = true
          const ch = text[d.chars - 1]
          if (ch !== ' ' && d.chars % 2 === 0) this.audio.blip(line.me ? 700 : d.npc.def.pitch)
        }
        if (changed) this.emitDialog()
      }
      // повернуться к собеседнику
      const dx = d.npc.pos.x - this.pos.x
      const dz = d.npc.pos.z - this.pos.z
      this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt))
    }

    // анимация енота
    this.squashV += ((1 - this.squash) * 190 - this.squashV * 13) * dt
    this.squash = clamp(this.squash + this.squashV * dt, 0.5, 1.4)
    const hs = Math.hypot(this.vel.x, this.vel.z)
    if (hs < 0.3 && this.grounded) this.idleT += dt
    else this.idleT = 0
    const title = this.mode === 'title'
    const waving = title || (this.idleT > 3 && this.idleT % 7 < 2.6 && !this.finished)
    if (title) this.facing = lerpAngle(this.facing, this.camYaw + 0.28, 1 - Math.exp(-4 * dt))
    this.rig.root.position.copy(this.pos)
    this.rig.root.rotation.y = this.facing
    const cheering = this.finished && hs < 2
    animateRaccoon(this.rig, {
      dt,
      t: this.time,
      speed: clamp(hs / 8.4, 0, 1),
      grounded: this.grounded,
      vy: this.vel.y,
      squash: this.squash,
      flip: this.flip,
      spin: this.spin,
      pounding: this.pounding,
      waving,
      talking: !!this.dialog,
      cheering,
    })

    this.particles.update(dt)
    this.world.update(this.time, dt, this.pos)
    this.updateCamera(dt)
  }

  private updateCamera(dt: number) {
    const cam = this.camera
    const title = this.mode === 'title'
    if (title) {
      this.camYaw = 1.0 + Math.sin(this.time * 0.35) * 0.25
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
    if (this.dialog) {
      const n = this.dialog.npc.pos
      target.x = (target.x + n.x) / 2
      target.z = (target.z + n.z) / 2
      target.y = (this.pos.y + n.y) / 2 + 0.2
      distT = Math.max(7.5, Math.hypot(n.x - this.pos.x, n.z - this.pos.z) * 1.3 + 5)
    } else if (this.finished) {
      // героический ракурс: герой и флажок в кадре
      const fp = this.world.flagPos
      target.x = (this.pos.x + fp.x) / 2
      target.z = (this.pos.z + fp.z) / 2
      target.y = this.pos.y + 2.2
      distT = 9.5
      pitchT = 0.2
    } else if (!title) {
      // смотрим чуть вперёд по тропе
      const s = clamp(-this.pos.z, -8, 240)
      target.x += -pathYaw(s) * 0 + Math.sin(this.camYaw + Math.PI) * 1.4
      target.z += Math.cos(this.camYaw + Math.PI) * 1.4
    }
    this.camFocus.lerp(target, 1 - Math.exp(-(title ? 20 : 9) * dt))
    this.camDist = lerp(this.camDist, distT, 1 - Math.exp(-3 * dt))
    const pitch = this.finished ? lerp(this.camPitch, pitchT, 0.05) : pitchT
    if (this.finished) this.camPitch = pitch
    const cp = Math.cos(pitch)
    const dir = new THREE.Vector3(Math.sin(this.camYaw) * cp, Math.sin(pitch), Math.cos(this.camYaw) * cp)
    const want = this.camFocus.clone().addScaledVector(dir, this.camDist)
    const floor = Math.max(terrainHeight(want.x, want.z), WATER_Y + 0.4) + 0.8
    if (want.y < floor) want.y = floor
    cam.position.lerp(want, title ? 1 : 1 - Math.exp(-14 * dt))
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

export { SPAWN_S }
