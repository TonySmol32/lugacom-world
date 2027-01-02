import * as THREE from 'three'
import { glowTexture } from './packets'
import { buildGiantVirus } from './virus'

// =====================================================================
//  Эффекты катсцены «Похищение»: гигантский спиральный портал над площадью,
//  воронка, уносящая жителей в небо, молнии, ударная волна и сам мегавирус.
//  Всё собирается один раз и прячется до нужной сцены.
// =====================================================================

/** высота центра портала над площадью и его радиус, м */
export const PORTAL_Y = 100
export const PORTAL_R = 86
/** наклон оси портала к вертикали: диск висит над севером площади и смотрит на неё */
export const PORTAL_TILT = 0.75
const COS = Math.cos(PORTAL_TILT)
const SIN = Math.sin(PORTAL_TILT)

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`

/** спиральный диск: логарифмические рукава, горячее ядро, яркая кромка */
const SPIRAL_FRAG = `
uniform float uTime; uniform float uOpen; uniform float uPulse; uniform float uSpeed; uniform float uArms; uniform float uAlpha;
uniform vec3 uCol1; uniform vec3 uCol2; uniform vec3 uHot;
varying vec2 vUv;
void main(){
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float rr = r / max(uOpen, 0.001);
  if (rr > 1.0) discard;
  float a = atan(p.y, p.x);
  float lr = log(rr + 0.05);
  float swirl = a * uArms + lr * 3.4 - uTime * uSpeed * (1.0 + 1.6 * (1.0 - rr));
  float arm = pow(0.5 + 0.5 * sin(swirl), 1.6);
  float arm2 = 0.5 + 0.5 * sin(a * (uArms + 2.0) - lr * 5.5 + uTime * uSpeed * 1.8);
  float core = 1.0 - smoothstep(0.0, 0.45, rr);
  vec3 c = mix(uCol1, uCol2, arm);
  c += uHot * pow(arm2, 4.0) * 0.4 * (1.0 - rr * 0.6);
  c += uHot * core * core * 0.75;
  float rim = smoothstep(0.9, 0.975, rr) * (1.0 - smoothstep(0.975, 1.0, rr));
  c += uHot * rim * 1.3;
  float edge = 1.0 - smoothstep(0.78, 1.0, rr);
  float hole = smoothstep(0.03, 0.2, rr);
  float alpha = (0.22 + 0.78 * arm) * edge * hole * uAlpha + rim * 0.8 * uAlpha;
  gl_FragColor = vec4(c * (1.0 + uPulse), alpha);
  #include <colorspace_fragment>
}`

const VORTEX_FRAG = `
uniform float uTime; uniform float uPower;
varying vec2 vUv; varying float vH;
void main(){
  float h = vH;
  float b1 = sin((vUv.x * 14.0 - h * 7.0 + uTime * 0.9) * 6.2831);
  float b2 = sin((vUv.x * 6.0 - h * 3.0 + uTime * 1.8) * 6.2831);
  float v = smoothstep(0.15, 1.0, b1 * 0.5 + 0.5) * 0.62 + smoothstep(0.45, 1.0, b2 * 0.5 + 0.5) * 0.4;
  float fade = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.88, 1.0, h));
  vec3 col = mix(vec3(0.62, 0.28, 1.0), vec3(0.65, 0.97, 1.0), clamp(v * (0.35 + h) , 0.0, 1.0));
  gl_FragColor = vec4(col * (0.7 + v), v * fade * 0.42 * uPower);
  #include <colorspace_fragment>
}`

function spiralMat(o: { speed: number; arms: number; col1: number; col2: number; hot: number; alpha?: number }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpen: { value: 0 },
      uPulse: { value: 0 },
      uSpeed: { value: o.speed },
      uArms: { value: o.arms },
      uAlpha: { value: o.alpha ?? 1 },
      uCol1: { value: new THREE.Color(o.col1) },
      uCol2: { value: new THREE.Color(o.col2) },
      uHot: { value: new THREE.Color(o.hot) },
    },
    vertexShader: VERT,
    fragmentShader: SPIRAL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  })
}

export interface PortalFx {
  group: THREE.Group
  virus: THREE.Group
  /** 0..1 — раскрытие спирали */
  setOpen(k: number): void
  /** 0..1 — мощь воронки и частиц */
  setPower(k: number): void
  /** k: 0 — спрятан в центре портала, 1 — завис под ним; look — наклон лица вниз (рад.) */
  setVirus(k: number, look: number, yaw?: number): void
  /** удар молнии (через ~0.14 с гаснет) */
  strike(): void
  /** ударная волна по земле: 0..1, -1 — нет */
  setShock(k: number): void
  update(t: number, dt: number): void
  /** вспышка света для сцены (0..~2), сама затухает */
  flash: number
}

export function buildPortalFx(): PortalFx {
  const group = new THREE.Group()
  group.visible = false
  group.userData.noMerge = true
  // всё, что относится к самому порталу, живёт в наклонной системе координат: ось Y идёт от центра площади к порталу
  const tilt = new THREE.Group()
  tilt.rotation.x = -PORTAL_TILT
  group.add(tilt)
  const FLAT = new THREE.Euler(Math.PI / 2, 0, 0)

  // ---- спиральные диски: три слоя с разной скоростью и направлением, дают глубину тоннеля
  const layers: { m: THREE.Mesh; mat: THREE.ShaderMaterial; k: number }[] = []
  const defs = [
    { y: 0, k: 1.0, alpha: 0.9, speed: 1.1, arms: 3, col1: 0x3a0f9a, col2: 0xc23cff, hot: 0x9af4ff },
    { y: -2.2, k: 0.78, alpha: 0.45, speed: -1.7, arms: 4, col1: 0x5a1fd0, col2: 0xff5fd0, hot: 0xd8f8ff },
    { y: -4.4, k: 0.52, alpha: 0.35, speed: 2.4, arms: 5, col1: 0x7a35ff, col2: 0x59e0ff, hot: 0xffffff },
  ]
  for (const d of defs) {
    const mat = spiralMat({ speed: d.speed, arms: d.arms, col1: d.col1, col2: d.col2, hot: d.hot, alpha: d.alpha })
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
    m.rotation.copy(FLAT)
    m.scale.setScalar(PORTAL_R * d.k)
    m.position.y = PORTAL_Y + d.y
    m.renderOrder = 5
    m.frustumCulled = false
    tilt.add(m)
    layers.push({ m, mat, k: d.k })
  }
  // чёрная дыра в середине
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0x05000f, fog: false, side: THREE.DoubleSide }))
  hole.rotation.copy(FLAT)
  hole.position.y = PORTAL_Y - 5.2
  hole.frustumCulled = false
  tilt.add(hole)
  // кольцо света вокруг портала
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(PORTAL_R * 0.99, 1.4, 8, 120),
    new THREE.MeshBasicMaterial({ color: 0xb98cff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  )
  ring.rotation.copy(FLAT)
  ring.position.y = PORTAL_Y
  ring.frustumCulled = false
  tilt.add(ring)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xb05aff, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
  halo.scale.set(PORTAL_R * 3.4, PORTAL_R * 3.4, 1)
  halo.position.y = PORTAL_Y - 8
  tilt.add(halo)

  // ---- воронка: от земли по центру площади до самого портала, расширяется кверху
  const H = PORTAL_Y - 5
  const VR0 = 3.4
  const VR1 = 30
  const vg = new THREE.CylinderGeometry(1, 1, H, 64, 28, true)
  {
    const pos = vg.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getY(i) + H / 2) / H
      const r = VR0 + (VR1 - VR0) * Math.pow(u, 2.3)
      pos.setX(i, pos.getX(i) * r)
      pos.setZ(i, pos.getZ(i) * r)
    }
    vg.translate(0, H / 2, 0)
  }
  const vortexMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying float vH; void main(){ vUv = uv; vH = clamp(position.y / ${H.toFixed(1)}, 0.0, 1.0); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: VORTEX_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  })
  const vortex = new THREE.Mesh(vg, vortexMat)
  vortex.frustumCulled = false
  vortex.renderOrder = 4
  tilt.add(vortex)

  // светящийся диск-«присоска» на земле
  const groundMat = spiralMat({ speed: 2.6, arms: 3, col1: 0x4a1ab0, col2: 0xd05bff, hot: 0xbff8ff, alpha: 0.85 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.scale.setScalar(21)
  ground.position.y = 0.5
  ground.renderOrder = 6
  ground.frustumCulled = false
  group.add(ground)

  // ---- частицы: мусор, листья, искры — по спирали вверх
  const N = 900
  const pa = new Float32Array(N) // начальный угол
  const pr = new Float32Array(N) // доля радиуса
  const ps = new Float32Array(N) // скорость
  const pp = new Float32Array(N) // фаза
  const pos = new Float32Array(N * 3)
  const col = new Float32Array(N * 3)
  const palette = [0xff9ad0, 0xffe14a, 0x59e0ff, 0xffffff, 0xb48cff, 0x7dffb0, 0xff8a3d]
  const tc = new THREE.Color()
  for (let i = 0; i < N; i++) {
    pa[i] = Math.random() * 6.283
    pr[i] = 0.25 + Math.random() * 0.9
    ps[i] = 0.07 + Math.random() * 0.12
    pp[i] = Math.random()
    tc.setHex(palette[i % palette.length])
    col[i * 3] = tc.r
    col[i * 3 + 1] = tc.g
    col[i * 3 + 2] = tc.b
  }
  const pgeo = new THREE.BufferGeometry()
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  pgeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const pmat = new THREE.PointsMaterial({ size: 1.5, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
  const points = new THREE.Points(pgeo, pmat)
  points.frustumCulled = false
  group.add(points)

  // ---- молнии: ломаные цепочки тонких брусков от кромки портала к земле
  const boltMat = new THREE.MeshBasicMaterial({ color: 0xe9d8ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 1, depthWrite: false, fog: false })
  const SEG = 9
  const bolts: { g: THREE.Group; segs: THREE.Mesh[]; life: number }[] = []
  for (let b = 0; b < 3; b++) {
    const g = new THREE.Group()
    g.visible = false
    const segs: THREE.Mesh[] = []
    for (let i = 0; i < SEG; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 1), boltMat)
      s.frustumCulled = false
      g.add(s)
      segs.push(s)
    }
    group.add(g)
    bolts.push({ g, segs, life: 0 })
  }
  let boltCursor = 0
  const va = new THREE.Vector3()
  const vb = new THREE.Vector3()

  // ---- ударная волна по земле
  const shock = new THREE.Mesh(
    new THREE.RingGeometry(0.82, 1, 72).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xe0c8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  )
  shock.position.y = 0.6
  shock.visible = false
  shock.frustumCulled = false
  group.add(shock)

  // ---- мегавирус: выбирается из центра портала и зависает под ним
  const giant = buildGiantVirus()
  giant.group.visible = true
  const virus = new THREE.Group()
  virus.userData.noMerge = true
  virus.add(giant.group)
  tilt.add(virus)
  const VIRUS_S = 0.36

  let open = 0
  let power = 0
  let vk = 0
  let vLook = 0
  let vYaw = 0
  const fx: PortalFx = {
    group,
    virus,
    flash: 0,
    setOpen(k) {
      open = k
    },
    setPower(k) {
      power = k
    },
    setVirus(k, look, yaw = 0) {
      vk = k
      vLook = look
      vYaw = yaw
    },
    strike() {
      const b = bolts[boltCursor++ % bolts.length]
      const a = Math.random() * 6.283
      const rr = PORTAL_R * (0.35 + Math.random() * 0.55)
      const ly = PORTAL_Y - 4
      const lz = Math.sin(a) * rr
      va.set(Math.cos(a) * rr, ly * COS + lz * SIN, -ly * SIN + lz * COS)
      const ta = a + (Math.random() - 0.5) * 1.2
      const tr = 40 + Math.random() * 110
      vb.set(Math.cos(ta) * tr, 0.5, Math.sin(ta) * tr)
      let prev = va.clone()
      for (let i = 0; i < SEG; i++) {
        const u = (i + 1) / SEG
        const p = new THREE.Vector3().lerpVectors(va, vb, u)
        if (i < SEG - 1) p.add(new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 16).multiplyScalar(1 - u * 0.4))
        const s = b.segs[i]
        const len = prev.distanceTo(p)
        s.position.copy(prev).add(p).multiplyScalar(0.5)
        s.scale.set(1, 1, len)
        s.lookAt(p)
        prev = p
      }
      b.g.visible = true
      b.life = 0.16
      fx.flash = Math.max(fx.flash, 1)
    },
    setShock(k) {
      if (k < 0) {
        shock.visible = false
        return
      }
      shock.visible = true
      shock.scale.setScalar(2 + k * 170)
      ;(shock.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9
    },
    update(t, dt) {
      for (const l of layers) {
        l.mat.uniforms.uTime.value = t
        l.mat.uniforms.uOpen.value = open
        l.mat.uniforms.uPulse.value = 0.18 * Math.sin(t * 3.1) * open + fx.flash * 0.35
      }
      groundMat.uniforms.uTime.value = t
      groundMat.uniforms.uOpen.value = Math.min(1, power * 1.15)
      groundMat.uniforms.uPulse.value = 0.12 * Math.sin(t * 5)
      groundMat.uniforms.uAlpha.value = 0.85 * power
      ground.visible = power > 0.01
      hole.scale.setScalar(Math.max(0.001, PORTAL_R * 0.17 * open))
      hole.visible = open > 0.02
      ring.visible = open > 0.02
      ring.scale.setScalar(Math.max(0.001, open))
      ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.3 * Math.sin(t * 2.4)
      halo.visible = open > 0.02
      ;(halo.material as THREE.SpriteMaterial).opacity = 0.2 * open + fx.flash * 0.25
      vortexMat.uniforms.uTime.value = t
      vortexMat.uniforms.uPower.value = power
      vortex.visible = power > 0.01

      // частицы по спирали вверх
      pmat.opacity = Math.min(0.95, power * 1.2)
      points.visible = power > 0.01
      if (points.visible) {
        for (let i = 0; i < N; i++) {
          const u = (pp[i] + t * ps[i] * (0.5 + power)) % 1
          const y = Math.pow(u, 1.5) * (PORTAL_Y - 8)
          const yn = y / H
          const rad = (VR0 + (VR1 - VR0) * Math.pow(yn, 2.3)) * (0.55 + 0.6 * pr[i]) + 1.2
          const ang = pa[i] + t * (0.9 + 5.0 / (0.6 + y * 0.12)) * 0.6
          const lx = Math.cos(ang) * rad
          const lz = Math.sin(ang) * rad
          // из наклонной системы — в мировую; у самой земли мусор скользит по ней
          pos[i * 3] = lx
          pos[i * 3 + 1] = Math.max(0.3, (y + 0.4) * COS + lz * SIN)
          pos[i * 3 + 2] = -(y + 0.4) * SIN + lz * COS
        }
        pgeo.attributes.position.needsUpdate = true
      }

      // молнии гаснут
      for (const b of bolts) {
        if (b.life > 0) {
          b.life -= dt
          b.g.visible = b.life > 0 && Math.random() > 0.15
        }
      }
      fx.flash = Math.max(0, fx.flash - dt * 5)

      // вирус: растёт из центра портала и опускается
      const e = vk * vk * (3 - 2 * vk)
      virus.visible = vk > 0.01
      const sc = VIRUS_S * (0.04 + 0.96 * e)
      virus.scale.setScalar(sc)
      virus.position.set(0, PORTAL_Y - 7 - e * 36, 0)
      virus.rotation.set(vLook, vYaw, 0)
      // центр тела модели стоит на высоте 0.75 — сдвигаем, чтобы центр совпал с точкой группы
      giant.group.position.y = -0.75 * 66
      giant.update(t)
    },
  }
  return fx
}

/** Торт для катсцены (трёхъярусный, с вишенкой и свечками); размеры как в доме Филина */
export function buildCakeProp(): THREE.Group {
  const g = new THREE.Group()
  const lam = (c: number, e = 0) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: e, emissiveIntensity: 0.35 })
  const tier = (rad: number, h: number, y: number, c: number, drip: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 20), lam(c, c))
    m.position.y = y
    m.castShadow = true
    g.add(m)
    const d = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.03, rad + 0.03, h * 0.28, 20), lam(drip))
    d.position.y = y + h * 0.36
    g.add(d)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }))
      b.position.set(Math.cos(a) * rad, y + h / 2, Math.sin(a) * rad)
      g.add(b)
    }
  }
  tier(1.15, 0.6, 0, 0xffc2dc, 0x6b3a26)
  tier(0.82, 0.55, 0.58, 0xfff2c4, 0xff8fc0)
  tier(0.5, 0.5, 1.1, 0xff8fc0, 0xffffff)
  const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), lam(0xe0212e, 0xff2030))
  cherry.position.y = 1.5
  g.add(cherry)
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff }))
    c.position.set(Math.cos(a) * 0.3, 1.5, Math.sin(a) * 0.3)
    g.add(c)
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), new THREE.MeshBasicMaterial({ color: 0xffc400 }))
    f.position.set(Math.cos(a) * 0.3, 1.76, Math.sin(a) * 0.3)
    g.add(f)
  }
  g.userData.noMerge = true
  return g
}
