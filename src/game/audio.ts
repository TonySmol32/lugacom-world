import musicUrl from '../assets/soundtrack.mp3'

/** Базовая громкость саундтрека при ползунке «Музыка» на 100% (раньше было 0.55 — слишком громко) */
export const MUSIC_BASE = 0.26

/** Звуковые эффекты на WebAudio (процедурные) + саундтрек из mp3 */
export class GameAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  muted = false
  private el: HTMLAudioElement | null = null
  private blobUrl: string | null = null
  private musicVol = MUSIC_BASE
  /** пользовательская громкость (настройки) */
  private sfxVol = 1
  private musicScale = 1

  init() {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    this.ctx = new AC()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.8 * this.sfxVol
    this.master.connect(this.ctx.destination)
    this.startMusic()
    // игру могли запустить кнопкой геймпада — звук разрешится по первому жесту
    if (this.ctx.state === 'suspended') this.onFirstGesture(() => void this.ctx?.resume())
  }

  private onFirstGesture(fn: () => void) {
    const evs = ['pointerdown', 'keydown', 'touchend']
    const h = () => {
      fn()
      evs.forEach((e) => window.removeEventListener(e, h))
    }
    evs.forEach((e) => window.addEventListener(e, h))
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.master) this.master.gain.value = m ? 0 : 0.8 * this.sfxVol
    if (this.el) this.el.muted = m
  }

  /** громкость эффектов, 0..1 */
  setSfxVolume(v: number) {
    this.sfxVol = v
    if (this.master && !this.muted) this.master.gain.value = 0.8 * v
  }

  /** громкость музыки, 0..1 */
  setMusicVolume(v: number) {
    this.musicScale = v
    if (this.el) this.el.volume = this.musicVol * v
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, dest?: AudioNode, delay = 0) {
    if (!this.ctx || !this.master) return
    const t0 = this.ctx.currentTime + delay
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t0)
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g)
    g.connect(dest ?? this.master)
    o.start(t0)
    o.stop(t0 + dur + 0.05)
  }

  jump(level = 1) {
    const base = 300 + level * 60
    this.tone(base, 0.22, 'square', 0.06, base * 2.2)
  }
  land() {
    this.tone(120, 0.12, 'sine', 0.18, 50)
  }
  bounce() {
    this.tone(220, 0.4, 'triangle', 0.22, 900)
  }
  pound() {
    this.tone(180, 0.3, 'sawtooth', 0.12, 40)
  }
  splash() {
    this.tone(500, 0.35, 'sine', 0.12, 120)
  }
  blip(pitch: number) {
    this.tone(pitch * (0.85 + Math.random() * 0.4), 0.07, 'square', 0.035)
  }
  talkStart() {
    this.tone(660, 0.1, 'triangle', 0.1, 990)
  }
  bit() {
    this.tone(1175, 0.1, 'triangle', 0.09, 1760)
  }
  star() {
    const n = [784, 988, 1175, 1568]
    n.forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.12, undefined, undefined, i * 0.08))
  }

  crate() {
    this.tone(160, 0.22, 'sawtooth', 0.16, 45)
    this.tone(620, 0.1, 'square', 0.07, 180)
    this.tone(300, 0.14, 'triangle', 0.1, 90, undefined, 0.04)
  }
  /** скрип открывающейся двери */
  door() {
    this.tone(150, 0.55, 'sawtooth', 0.035, 240)
    this.tone(310, 0.5, 'triangle', 0.03, 190, undefined, 0.08)
    this.tone(95, 0.18, 'sine', 0.12, 60, undefined, 0.5)
  }
  /** «ой!» — удивление */
  gasp() {
    this.tone(420, 0.16, 'triangle', 0.1, 760)
    this.tone(640, 0.12, 'triangle', 0.08, 980, undefined, 0.1)
  }
  /** шаги */
  step() {
    this.tone(95 + Math.random() * 25, 0.07, 'sine', 0.09, 55)
  }
  teleport() {
    this.tone(260, 1.2, 'sawtooth', 0.06, 2600)
    this.tone(420, 1.2, 'triangle', 0.09, 3400)
    this.tone(130, 1.2, 'sine', 0.12, 1300)
  }

  private startMusic() {
    if (this.el) return
    const el = new Audio()
    el.loop = true
    el.preload = 'auto'
    el.volume = 0
    el.muted = this.muted
    this.el = el
    const go = () => {
      el.play().catch(() => this.onFirstGesture(() => void el.play().catch(() => {})))
      // плавное появление музыки
      const t0 = performance.now()
      const tick = () => {
        if (this.el !== el) return
        const k = Math.min(1, (performance.now() - t0) / 2500)
        el.volume = this.musicVol * this.musicScale * k
        if (k < 1) requestAnimationFrame(tick)
      }
      tick()
    }
    fetch(musicUrl)
      .then((r) => r.blob())
      .then((b) => {
        this.blobUrl = URL.createObjectURL(b)
        el.src = this.blobUrl
        go()
      })
      .catch(() => {
        el.src = musicUrl
        go()
      })
  }

  /** приглушить / вернуть музыку (диалоги, финал) */
  setMusicLevel(v: number) {
    this.musicVol = v
    if (this.el) this.el.volume = v * this.musicScale
  }

  dispose() {
    if (this.el) {
      this.el.pause()
      this.el.src = ''
      this.el = null
    }
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl)
    void this.ctx?.close()
    this.ctx = null
  }
}
