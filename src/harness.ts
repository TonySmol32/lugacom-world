import * as THREE from 'three'
import { createAnimal } from './game/animals'
import { createRaccoon } from './game/raccoon'
import { NPCS } from './game/dialogs'
import { buildVirusModel } from './game/virus'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'front' // front | side | back | top
const from = +(params.get('from') ?? 0)
const count = +(params.get('n') ?? 12)
const zoom = +(params.get('zoom') ?? 1)
const cols = +(params.get('cols') ?? 4)
const CW = 330
const CH = 380
const items: { name: string; obj: THREE.Object3D; h: number }[] = []
items.push({ name: 'raccoon', ...(() => { const r = createRaccoon(); r.root.scale.setScalar(0.85); return { obj: r.root, h: 2.1 } })() })
for (const n of NPCS) {
  try {
    const a = createAnimal(n.kind, n.outfit ?? {})
    items.push({ name: n.id, obj: a.root, h: a.height })
  } catch (e) { console.log('ERR ' + n.id + e) }
}
{ const v = buildVirusModel(); items.push({ name: 'virus', obj: v.root, h: 1.8 }) }
const sel = items.slice(from, from + count)
const rows = Math.ceil(sel.length / cols)
const canvas = document.getElementById('c') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
renderer.setSize(CW * cols, CH * rows)
renderer.setScissorTest(true)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
renderer.setClearColor(0xbcd8f5)
const scene = new THREE.Scene()
scene.add(new THREE.HemisphereLight(0xc9e6ff, 0x7bbf7a, 1.45))
const sun = new THREE.DirectionalLight(0xfff0d0, 2.4)
sun.position.set(32, 52, 24)
sun.castShadow = true
sun.shadow.mapSize.set(+(params.get('sm') ?? 1024), +(params.get('sm') ?? 1024))
const sc = sun.shadow.camera
sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 1; sc.far = 150
sun.shadow.bias = -0.0006
sun.shadow.normalBias = 0.05
scene.add(sun, sun.target)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ color: 0x9bd67a }))
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)
const cam = new THREE.PerspectiveCamera(40, CW / CH, 0.1, 100)
sel.forEach((it, i) => {
  const cx = i % cols
  const cy = Math.floor(i / cols)
  it.obj.position.set(0, 0, 0)
  scene.add(it.obj)
  const yaw = view === 'front' ? 0.0 : view === 'side' ? Math.PI / 2 : view === 'back' ? Math.PI : view === 'q' ? 0.6 : -0.6
  const d = (it.h * 2.6) / zoom
  const fy = it.h * 0.52
  cam.position.set(Math.sin(yaw) * d, fy + (view === 'top' ? d * 0.5 : d * 0.18), Math.cos(yaw) * d)
  cam.lookAt(0, fy, 0)
  renderer.setViewport(cx * CW, (rows - 1 - cy) * CH, CW, CH)
  renderer.setScissor(cx * CW, (rows - 1 - cy) * CH, CW, CH)
  // only this object visible
  for (const o of items) o.obj.visible = o === it
  renderer.render(scene, cam)
})
;(window as unknown as { __done: boolean; __names: string[] }).__done = true
;(window as unknown as { __names: string[] }).__names = sel.map((s) => s.name)
