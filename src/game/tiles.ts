import * as THREE from 'three'

/**
 * Режет сетку PlaneGeometry (gx × gz клеток) на плитки tx × tz — у каждой свой bounding sphere,
 * поэтому камера не рисует рельеф, который не попал в кадр. Нормали должны быть посчитаны заранее
 * на целой сетке, тогда швы между плитками незаметны.
 */
export function splitGrid(geo: THREE.BufferGeometry, gx: number, gz: number, tx: number, tz: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  const stride = gx + 1
  const names = Object.keys(geo.attributes)
  for (let tj = 0; tj < tz; tj++) {
    const j0 = Math.floor((tj * gz) / tz)
    const j1 = Math.floor(((tj + 1) * gz) / tz)
    for (let ti = 0; ti < tx; ti++) {
      const i0 = Math.floor((ti * gx) / tx)
      const i1 = Math.floor(((ti + 1) * gx) / tx)
      const w = i1 - i0
      const h = j1 - j0
      const g = new THREE.BufferGeometry()
      const count = (w + 1) * (h + 1)
      for (const name of names) {
        const src = geo.getAttribute(name)
        const size = src.itemSize
        const arr = new Float32Array(count * size)
        let o = 0
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const v = j * stride + i
            for (let k = 0; k < size; k++) arr[o++] = src.getComponent(v, k)
          }
        }
        g.setAttribute(name, new THREE.BufferAttribute(arr, size))
      }
      const idx: number[] = []
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const a = j * (w + 1) + i
          const b = a + (w + 1)
          const c = b + 1
          const d = a + 1
          idx.push(a, b, d, b, c, d)
        }
      }
      g.setIndex(idx)
      g.computeBoundingSphere()
      out.push(g)
    }
  }
  return out
}

/** Плитки рельефа как одна группа мешей (склейка оптимизатором для них отключена) */
export function terrainTiles(geo: THREE.BufferGeometry, gx: number, gz: number, tx: number, tz: number, material: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  for (const tg of splitGrid(geo, gx, gz, tx, tz)) {
    const m = new THREE.Mesh(tg, material)
    m.receiveShadow = true
    m.userData.noMerge = true
    g.add(m)
  }
  g.userData.noMerge = true
  geo.dispose()
  return g
}
