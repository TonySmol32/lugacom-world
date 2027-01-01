import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { createAnimal } from '../game/animals'
import { createRaccoon } from '../game/raccoon'
import { HEROES, type Hero } from '../game/heroes'
import type { NavDir } from './nav'

interface Props {
  onBack: () => void
  /** сюда панель кладёт обработчик команд геймпада / клавиатуры */
  navRef: MutableRefObject<((d: NavDir) => void) | null>
}

/** маленькая сцена для показа одного героя: свет, камера и «вертушка» с моделью */
function makeStage() {
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x8a7a9a, 1.9))
  const sun = new THREE.DirectionalLight(0xffffff, 2.3)
  sun.position.set(3, 5, 6)
  scene.add(sun)
  const back = new THREE.DirectionalLight(0x9fd8ff, 0.8)
  back.position.set(-4, 2, -5)
  scene.add(back)
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
  const pivot = new THREE.Group()
  scene.add(pivot)
  let model: THREE.Object3D | null = null
  const setHero = (h: Hero) => {
    if (model) pivot.remove(model)
    model = h.kind === 'raccoon' ? createRaccoon().root : createAnimal(h.kind, h.outfit).root
    model.position.set(0, 0, 0)
    model.rotation.set(0, 0, 0)
    model.scale.setScalar(1)
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const size = box.getSize(new THREE.Vector3())
    const c = box.getCenter(new THREE.Vector3())
    model.position.sub(c)
    pivot.add(model)
    const t = Math.tan((cam.fov * Math.PI) / 360)
    const dist = Math.max((size.y * 0.62) / t, (size.x * 0.66) / (t * cam.aspect)) + size.z * 0.5
    cam.position.set(0, size.y * 0.06, dist)
    cam.lookAt(0, 0, 0)
  }
  return { scene, cam, pivot, setHero }
}

export function HeroesPanel({ onBack, navRef }: Props) {
  const [idx, setIdx] = useState(0)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [cols, setCols] = useState(3)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<ReturnType<typeof makeStage> | null>(null)
  const drag = useRef<{ id: number; x: number } | null>(null)
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])
  const hero = HEROES[idx]

  // миниатюры всех героев: один раз рисуем каждого отдельным кадром
  useEffect(() => {
    let ok = true
    try {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true })
      r.setPixelRatio(1)
      r.setSize(200, 200)
      r.setClearColor(0x000000, 0)
      const st = makeStage()
      st.cam.aspect = 1
      st.cam.updateProjectionMatrix()
      const out: Record<string, string> = {}
      for (const h of HEROES) {
        st.setHero(h)
        st.pivot.rotation.y = 0.45
        r.render(st.scene, st.cam)
        out[h.id] = r.domElement.toDataURL('image/png')
      }
      r.dispose()
      r.forceContextLoss()
      if (ok) setThumbs(out)
    } catch {
      /* без миниатюр — останутся только подписи */
    }
    return () => {
      ok = false
    }
  }, [])

  // большой просмотр: модель медленно вращается, её можно покрутить пальцем / мышью
  useEffect(() => {
    const canvas = canvasRef.current
    const box = boxRef.current
    if (!canvas || !box) return
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    r.setClearColor(0x000000, 0)
    const st = makeStage()
    stageRef.current = st
    st.setHero(HEROES[0])
    const fit = () => {
      const w = Math.max(40, box.clientWidth)
      const h = Math.max(40, box.clientHeight)
      r.setSize(w, h, false)
      st.cam.aspect = w / h
      st.cam.updateProjectionMatrix()
      st.setHero(HEROES[curIdx.current])
    }
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    let raf = 0
    let last = performance.now()
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const now = performance.now()
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!drag.current) st.pivot.rotation.y += dt * 0.7
      r.render(st.scene, st.cam)
    }
    loop()
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      r.dispose()
      stageRef.current = null
    }
  }, [])

  const curIdx = useRef(0)
  useEffect(() => {
    curIdx.current = idx
    stageRef.current?.setHero(HEROES[idx])
    cardRefs.current[idx]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [idx])

  useEffect(() => {
    const f = () => setCols(window.innerWidth >= 900 ? 4 : window.innerWidth >= 640 ? 3 : 3)
    f()
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])

  const n = HEROES.length
  navRef.current = (d) => {
    if (d === 'back') onBack()
    else if (d === 'left') setIdx((i) => (i + n - 1) % n)
    else if (d === 'right') setIdx((i) => (i + 1) % n)
    else if (d === 'up') setIdx((i) => (i - cols >= 0 ? i - cols : i))
    else if (d === 'down') setIdx((i) => (i + cols < n ? i + cols : i))
  }

  return (
    <div className="anim-pop pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0c0838]/65 p-2 backdrop-blur-sm sm:p-4">
      <div
        className="relative flex max-h-[96vh] w-[min(96vw,940px)] flex-col overflow-hidden rounded-[28px] border-[5px] border-white bg-[#120c46]/95 shadow-2xl"
        style={{ height: 'min(96vh, 640px)' }}
        role="dialog"
        aria-label="Герои"
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-3">
          <h2 className="title-main text-4xl leading-none sm:text-5xl">ГЕРОИ</h2>
          <div className="hidden text-xs text-white/55 sm:block">{idx + 1} / {n}  ·  ← → ↑ ↓ — выбор  ·  Esc — назад</div>
          <button
            onClick={onBack}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-[#1d1458] bg-[#2b2090] text-lg shadow-[0_4px_0_#1d1458] hover:brightness-125 active:translate-y-0.5"
            aria-label="Закрыть"
          >
            ✕
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 pt-2 landscape:flex-row sm:flex-row">
          {/* большая карточка героя */}
          <div className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-3xl bg-white/6 sm:w-[46%] landscape:w-[46%]" style={{ borderTop: `6px solid ${hero.color}` }}>
            <div ref={boxRef} className="relative h-[34vh] min-h-[150px] w-full sm:h-auto sm:min-h-[200px] sm:flex-1 landscape:h-auto landscape:flex-1">
              <canvas
                ref={canvasRef}
                className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drag.current = { id: e.pointerId, x: e.clientX }
                }}
                onPointerMove={(e) => {
                  const d = drag.current
                  const st = stageRef.current
                  if (!d || !st || d.id !== e.pointerId) return
                  st.pivot.rotation.y += (e.clientX - d.x) * 0.012
                  d.x = e.clientX
                }}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
              />
            </div>
            <div className="overflow-y-auto px-4 pb-3 pt-1" style={{ maxHeight: '46%' }}>
              <div className="flex items-baseline gap-2">
                <div className="text-2xl leading-none sm:text-3xl" style={{ color: hero.color }}>
                  {hero.name}
                </div>
                <div className="text-sm text-white/70">{hero.species}</div>
              </div>
              <div className="mt-0.5 text-xs font-extrabold text-[#9ff3ff]">📍 {hero.home}</div>
              <p className="mt-1.5 text-sm font-extrabold leading-snug text-white/90">{hero.desc}</p>
            </div>
          </div>

          {/* список всех зверей */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1" style={{ touchAction: 'pan-y' }}>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {HEROES.map((h, i) => (
                <button
                  key={h.id}
                  ref={(el) => {
                    cardRefs.current[i] = el
                  }}
                  tabIndex={-1}
                  onClick={() => setIdx(i)}
                  onMouseEnter={() => undefined}
                  className={`flex flex-col items-center rounded-2xl border-4 px-1 pb-1.5 pt-1 transition ${
                    i === idx ? 'scale-[1.03] border-[#ffd93b] bg-white/15' : 'border-transparent bg-white/6 hover:bg-white/12'
                  }`}
                >
                  <div className="aspect-square w-full max-w-[96px]">
                    {thumbs[h.id] ? <img src={thumbs[h.id]} alt="" draggable={false} className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-2xl opacity-40">🐾</div>}
                  </div>
                  <div className="w-full truncate text-center text-sm leading-tight" style={{ color: h.color }}>
                    {h.name}
                  </div>
                  <div className="w-full truncate text-center text-[10px] font-extrabold leading-tight text-white/60">{h.species}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
