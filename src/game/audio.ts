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

  /** шум с фильтром: грохот, искры, удары */
  private noise(dur: number, freq: number, vol: number, q = 0.7, type: BiquadFilterType = 'lowpass', delay = 0, slideTo?: number) {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + delay
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    const f = ctx.createBiquadFilter()
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(freq, t0)
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.08, dur * 0.3))
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    src.connect(f)
    f.connect(g)
    g.connect(this.master)
    src.start(t0)
    src.stop(t0 + dur + 0.05)
  }

  /** землетрясение: низкий гул и грохот камней */
  rumble(dur = 4) {
    this.noise(dur, 150, 0.5, 0.8, 'lowpass', 0, 50)
    this.tone(48, dur, 'sawtooth', 0.09, 32)
    this.tone(62, dur * 0.9, 'triangle', 0.14, 38, undefined, 0.1)
    for (let i = 0; i < Math.floor(dur * 2.2); i++) this.noise(0.18, 700 + Math.random() * 800, 0.16, 1.2, 'lowpass', 0.2 + i * 0.45 + Math.random() * 0.2)
  }
  /** вращение-удар на земле */
  spin() {
    this.noise(0.32, 2400, 0.16, 0.9, 'bandpass', 0, 500)
    this.tone(420, 0.28, 'triangle', 0.06, 880)
  }
  /** удар по вирусу */
  hit() {
    this.tone(260, 0.16, 'square', 0.12, 70)
    this.noise(0.14, 1400, 0.22, 0.9, 'bandpass')
  }
  /** вирус заряжается */
  charge() {
    this.tone(140, 0.85, 'sawtooth', 0.07, 620)
    this.tone(280, 0.85, 'square', 0.03, 1240, undefined, 0.05)
  }
  /** разряд тока */
  zap() {
    this.noise(0.4, 3800, 0.32, 0.6, 'highpass', 0, 1500)
    this.tone(90, 0.36, 'sawtooth', 0.16, 40)
    this.tone(1500, 0.3, 'square', 0.05, 200, undefined, 0.02)
  }
  /** Лугаком получил ударом тока */
  hurt() {
    this.tone(520, 0.34, 'sawtooth', 0.14, 110)
    this.noise(0.24, 2200, 0.2, 0.8, 'highpass')
  }
  /** вирус лопнул */
  pop() {
    this.tone(700, 0.22, 'triangle', 0.14, 120)
    this.noise(0.3, 1800, 0.22, 0.8, 'bandpass', 0, 400)
    this.tone(1046, 0.18, 'triangle', 0.1, 1568, undefined, 0.08)
  }
  /** рассыпались / собрались пикселями */
  pixels(up = false) {
    for (let i = 0; i < 7; i++) {
      const f = 500 + Math.random() * 1500
      this.tone(up ? f : f * 1.4, 0.1, 'square', 0.035, up ? f * 1.6 : f * 0.5, undefined, i * 0.07)
    }
    if (!up) this.noise(0.4, 2600, 0.1, 0.8, 'highpass')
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
