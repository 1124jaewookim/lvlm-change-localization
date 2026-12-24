(() => {
  const get = id => document.getElementById('pg-' + id)
  const grid = get('grid'), layer = get('layer'), head = get('head')
  const scenes = [...get('scenes').children]
  const size = 512, maskSize = size * size
  const cache = new Map()
  let sample, data, image, selected = null, hovered = null, request = 0
  const bit = (bytes, i) => (bytes[i >> 3] >> (7 - (i & 7))) & 1
  const bytes = str => Uint8Array.from(atob(str), c => c.charCodeAt(0))
  const runs = str => new Uint32Array(bytes(str).buffer)
  const format = i => 'L' + Math.floor(i / data.heads) + ' H' + i % data.heads

  // Each row stores one recorded head. The last row is the actual joint three-head run.
  // Load only the selected pair and model, and reuse the pair's SAM segments across models.
  function load(key, parse) {
    if (!cache.has(key)) {
      const task = fetch('assets/playground/' + key + '.json').then(r => {
        if (!r.ok) throw Error(r.status)
        return r.json()
      }).then(parse).catch(error => { cache.delete(key); throw error })
      cache.set(key, task)
    }
    return cache.get(key)
  }

  function paintRuns(out, edges) {
    for (let i = 0; i < edges.length; i += 2) out.fill(1, edges[i], edges[i + 1])
    return out
  }

  function finalMask(index) {
    const out = new Uint8Array(maskSize)
    sample.segments.forEach((edges, i) => {
      if (bit(data.picks, index * sample.segments.length + i)) paintRuns(out, edges)
    })
    return out
  }

  // Rasterize the recorded binary cell maps at pixel centers, matching bilinear
  // upsampling with align_corners=false. Street samples have two views to union.
  function pseudoMask(index) {
    const {grid: n, views, cells} = data
    const out = new Uint8Array(maskSize)
    const axis = Array.from({length: size}, (_, i) => {
      const pos = Math.max(0, Math.min(n - 1, (i + .5) * n / size - .5))
      return [Math.floor(pos), Math.ceil(pos), pos % 1]
    })
    for (let v = 0; v < views; v++) {
      const offset = (index * views + v) * n * n
      const plane = Uint8Array.from({length: n*n}, (_, i) => bit(cells, offset + i))
      for (let y = 0; y < size; y++) {
        const [y0, y1, fy] = axis[y]
        const row = new Float32Array(n)
        for (let i = 0; i < n; i++) row[i] = plane[y0*n+i]*(1-fy) + plane[y1*n+i]*fy
        for (let x = 0; x < size; x++) {
          const [a, b, f] = axis[x]
          if (row[a]*(1-f) + row[b]*f >= .5) out[y*size+x] = 1
        }
      }
    }
    return out
  }

  const panels = ['Reference', 'Query', 'BBox + SAM', 'Attention', 'Pseudo-mask', 'SAM2 refined'].map((name, i) => {
    const fig = document.createElement('figure')
    fig.innerHTML = '<figcaption>' + name + '</figcaption><div><canvas width="512" height="512"></canvas></div>'
    if ([2, 4, 5].includes(i)) {
      fig.lastChild.insertAdjacentHTML('beforeend', '<canvas width="512" height="512" class="pg-mask"></canvas>' +
        '<svg viewBox="0 0 512 512" aria-hidden="true"><use></use></svg><span hidden>Empty mask</span>')
    }
    get('panels').append(fig)
    return fig
  })

  function maskPanel(index, mask) {
    const panel = panels[index]
    const ctx = panel.querySelector('.pg-mask').getContext('2d')
    const pixels = ctx.createImageData(size, size)
    const rgba = pixels.data
    let any = false
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      any = true
      rgba[4*i+1] = 233
      rgba[4*i+2] = 255
      rgba[4*i+3] = 188
    }
    ctx.putImageData(pixels, 0, 0)
    panel.querySelector('span').hidden = any
  }

  function heatPanel(index) {
    const n = data.grid
    const tile = document.createElement('canvas')
    tile.width = tile.height = n
    const ctx = tile.getContext('2d')
    const pixels = ctx.createImageData(n, n)
    for (let i = 0; i < n*n; i++) {
      const t = data.response[n*n*index+i] / 255
      pixels.data.set([255, 215*t, 55*(1-t), 230*Math.min(1,t*1.25)], 4*i)
    }
    ctx.putImageData(pixels, 0, 0)
    const target = panels[3].querySelector('canvas').getContext('2d')
    target.drawImage(image, size, 0, size, size, 0, 0, size, size)
    target.drawImage(tile, 0, 0, size, size)
  }

  function drawGrid() {
    if (!data) return
    const {width, height} = grid.getBoundingClientRect()
    const scale = window.devicePixelRatio || 1
    const dx = width / data.layers, dy = height / data.heads
    grid.width = Math.round(width * scale)
    grid.height = Math.round(height * scale)
    const ctx = grid.getContext('2d')
    ctx.scale(scale, scale)
    const focus = hovered ?? selected
    if (focus !== null) {
      ctx.fillStyle = '#ece6fa'
      ctx.fillRect(Math.floor(focus / data.heads) * dx, 0, dx, height)
      ctx.fillRect(0, (focus % data.heads) * dy, width, dy)
    }
    const dot = (i, radius, color) => {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc((Math.floor(i/data.heads)+.5)*dx, (i%data.heads+.5)*dy, radius, 0, Math.PI*2)
      ctx.fill()
    }
    const r = Math.min(dx, dy)
    for (let i = 0; i < data.layers * data.heads; i++) dot(i, r*.265, '#c8c5d6')
    for (const i of data.top) dot(i, r*.85, '#7348ce38')
    for (const i of data.top) dot(i, r*.46, '#6835bd')
    if (selected !== null) dot(selected, r*.48, '#eb5216')
    if (hovered !== null) dot(hovered, r*.44, '#312052')
  }

  function select(index) {
    if (!data) return
    selected = index
    const joint = index === null
    const row = index ?? data.layers * data.heads
    layer.value = joint ? '' : Math.floor(index / data.heads)
    head.value = joint ? '' : index % data.heads
    get('ours').setAttribute('aria-pressed', joint)
    get('selection').textContent = joint ? 'Our 3 heads' : 'Layer ' + layer.value + ' · Head ' + head.value
    for (const [i, button] of [...get('picks').children].entries()) {
      button.setAttribute('aria-pressed', index === data.top[i])
    }
    grid.setAttribute('aria-label', get('selection').textContent + '. Use arrow keys to inspect neighboring heads.')
    drawGrid()
    heatPanel(row)
    maskPanel(4, pseudoMask(row))
    maskPanel(5, finalMask(row))
  }

  function options(element, count) {
    const placeholder = new Option('—', '')
    placeholder.disabled = true
    element.replaceChildren(placeholder, ...Array.from({length:count}, (_, i) => new Option(i, i)))
  }

  async function change(scene, reset = false) {
    const ticket = ++request
    const model = get('model').value
    const slug = scene.dataset.scene
    scenes.forEach(button => button.setAttribute('aria-pressed', button === scene))
    get('body').setAttribute('aria-busy', 'true')
    get('status').textContent = 'Loading examples…'
    try {
      const [pair, record] = await Promise.all([
        load(slug, pair => ({ ...pair, segments: pair.segments.map(runs) })),
        load(slug + '-' + model, record => ({
          ...record, picks: bytes(record.picks), cells: bytes(record.cells),
          response: bytes(record.response), bbox: paintRuns(new Uint8Array(maskSize), runs(record.bbox))
        }))
      ])
      const id = slug + '-' + pair.sample
      const photo = new Image()
      photo.src = 'assets/demo/' + id + '.webp?v=2'
      await photo.decode()
      if (ticket !== request) return
      const keep = !reset && data?.heads === record.heads
      data = record
      sample = pair
      image = photo
      panels[5].firstChild.textContent = slug === 'brain' ? 'MedSAM2 refined' : 'SAM2 refined'
      panels.forEach((panel, i) => {
        const ctx = panel.querySelector('canvas').getContext('2d')
        ctx.drawImage(image, i === 0 ? 0 : size, 0, size, size, 0, 0, size, size)
        panel.querySelector('use')?.setAttribute('href', 'assets/demo/gt.svg?v=2#' + id)
      })
      maskPanel(2, data.bbox)
      options(layer, data.layers)
      options(head, data.heads)
      grid.parentElement.dataset.x = 'Layers 0–' + (data.layers - 1)
      grid.parentElement.dataset.y = 'Heads 0–' + (data.heads - 1)
      get('count').textContent = (data.layers*data.heads).toLocaleString('en-US') + ' heads'
      get('picks').replaceChildren(...data.top.map(i => {
        const button = document.createElement('button')
        button.textContent = format(i)
        button.onclick = () => select(i)
        return button
      }))
      select(keep ? selected : null)
      get('body').setAttribute('aria-busy', 'false')
      get('status').textContent = ''
    } catch (error) {
      if (ticket !== request) return
      get('status').innerHTML = 'Could not load this example. <button>Retry</button>'
      get('status').querySelector('button').onclick = () => change(scene, reset)
    }
  }

  function hit(event) {
    const b = grid.getBoundingClientRect()
    const col = Math.min(data.layers-1, Math.floor((event.clientX-b.left)*data.layers/b.width))
    const row = Math.min(data.heads-1, Math.floor((event.clientY-b.top)*data.heads/b.height))
    return Math.max(0, col)*data.heads + Math.max(0, row)
  }
  grid.onpointermove = e => {
    if (!data || e.pointerType === 'touch') return
    hovered = hit(e)
    const tip = get('tip')
    tip.textContent = format(hovered)
    tip.hidden = false
    tip.style.left = Math.min(grid.clientWidth-48, Math.max(48, e.offsetX)) + 'px'
    tip.style.top = (e.offsetY-8) + 'px'
    drawGrid()
  }
  grid.onpointerleave = () => {
    hovered = null
    get('tip').hidden = true
    drawGrid()
  }
  grid.onclick = e => { if (data) { const i = hit(e); grid.onpointerleave(); select(i) } }
  grid.onkeydown = e => {
    if (!data || !['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const i = selected ?? data.top[0]
    const l = Math.floor(i/data.heads) + (e.key==='ArrowLeft' ? -1 : e.key==='ArrowRight' ? 1 : 0)
    const h = i%data.heads + (e.key==='ArrowUp' ? -1 : e.key==='ArrowDown' ? 1 : 0)
    select(Math.min(data.layers-1, Math.max(0,l))*data.heads + Math.min(data.heads-1, Math.max(0,h)))
  }
  new ResizeObserver(drawGrid).observe(grid)
  layer.onchange = head.onchange = () => select(Number(layer.value)*data.heads + Number(head.value))
  get('random').onclick = () => { if (data) select(Math.floor(Math.random()*data.layers*data.heads)) }
  get('ours').onclick = () => select(null)
  get('truth').onchange = e => get('panels').classList.toggle('hide-truth', !e.target.checked)
  const currentScene = () => scenes.find(button => button.getAttribute('aria-pressed') === 'true')
  get('model').onchange = () => change(currentScene(), true)
  scenes.forEach(scene => { scene.onclick = () => change(scene) })
  new IntersectionObserver(([entry], observer) => {
    if (entry.isIntersecting) {
      observer.disconnect()
      if (!request) change(currentScene())
    }
  }, {rootMargin:'500px'}).observe(get('body'))
})()
