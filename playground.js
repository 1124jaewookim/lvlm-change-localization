(() => {
  const get = id => document.getElementById('pg-' + id)
  const grid = get('grid'), layer = get('layer'), head = get('head')
  const scenes = [...get('scenes').children]
  const note = document.querySelector('#playground .pg-note')
  const defaultNote = note.textContent
  const size = 512, maskSize = size * size
  const cache = new Map()
  const revealedModels = new Set()
  let pulseStart = 0
  let sample, data, image, selected = new Set(), cursor = null, hovered = null, request = 0
  const bytes = str => Uint8Array.from(atob(str), c => c.charCodeAt(0))
  const runs = str => new Uint32Array(bytes(str).buffer)
  const format = i => 'L' + Math.floor(i / data.heads) + ' H' + i % data.heads

  // Load only the selected pair and model, and reuse the pair's SAM segments across models.
  function load(key, parse) {
    if (!cache.has(key)) {
      const task = fetch('assets/playground/' + key).then(r => {
        if (!r.ok) throw Error(r.status)
        return parse(r)
      }).catch(error => { cache.delete(key); throw error })
      cache.set(key, task)
    }
    return cache.get(key)
  }

  function paintRuns(out, edges) {
    for (let i = 0; i < edges.length; i += 2) out.fill(1, edges[i], edges[i + 1])
    return out
  }

  // Each view contains the sparse diffusion graph (including its 0.95 weight)
  // and the normalized positive responses, one row per attention head.
  async function readViews(response, record) {
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const buffer = await new Response(stream).arrayBuffer()
    const count = record.grid ** 2
    let offset = 0, segmentStart = 0
    function read(type, length) {
      const result = new type(buffer, offset, length)
      offset += result.byteLength
      return result
    }
    return Array.from({length: record.views}, () => {
      const [segments, edges] = read(Uint32Array, 2)
      const view = {
        start: segmentStart, end: segmentStart + segments,
        rows: read(Uint32Array, count + 1), columns: read(Uint32Array, edges),
        weights: read(Float32Array, edges),
        responses: read(Float32Array, count * record.layers * record.heads)
      }
      segmentStart += segments
      return view
    })
  }

  // A cell must respond in every chosen head. Accumulate logs to avoid underflow.
  function combine(view, ids, count) {
    const result = new Float32Array(count)
    for (let cell = 0; cell < count; cell++) {
      let sum = 0
      for (const id of ids) {
        const value = view.responses[id * count + cell]
        if (!value) { sum = -Infinity; break }
        sum += Math.log(Math.max(1e-12, value))
      }
      result[cell] = Math.exp(sum / ids.length)
    }
    return result
  }

  // Solve x = .05 * seed + .95 * W x on the stored nearest-neighbor graph.
  function diffuse(score, {rows, columns, weights}) {
    const total = score.length
    const mean = score.reduce((s, x) => s + x, 0) / total
    const seed = new Float64Array(total)
    let keep = 0
    for (let i = 0; i < total; i++) {
      if (score[i] >= mean) { seed[i] = .05 * score[i]; keep++ }
    }
    const cells = new Uint8Array(total)
    if (keep === total) return cells.fill(1)
    const x = seed.slice()
    for (let pass = 0; pass < 600; pass++) {
      let delta = 0
      for (let i = 0; i < total; i++) {
        let value = seed[i]
        for (let e = rows[i]; e < rows[i+1]; e++) value += weights[e] * x[columns[e]]
        delta = Math.max(delta, Math.abs(value - x[i]))
        x[i] = value
      }
      if (delta < 1e-14) break
    }
    const order = Array.from(x.keys()).sort((a,b) => x[b] - x[a])
    for (let i = 0; i < keep; i++) cells[order[i]] = 1
    return cells
  }

  // Interpolate each binary cell map at pixel centers (align_corners=false).
  function rasterize(plane, n) {
    const out = new Uint8Array(maskSize)
    const axis = Float64Array.from({length: size}, (_, i) =>
      Math.max(0, Math.min(n - 1, (i + .5) * n / size - .5)))
    const row = new Float32Array(n)
    for (let y = 0; y < size; y++) {
      const pos = axis[y], y0 = Math.floor(pos), y1 = Math.ceil(pos), fy = pos - y0
      for (let i = 0; i < n; i++) row[i] = plane[y0*n+i]*(1-fy) + plane[y1*n+i]*fy
      for (let x = 0; x < size; x++) {
        const q = axis[x], a = Math.floor(q), f = q - a
        if (row[a]*(1-f) + row[Math.ceil(q)]*f >= .5) out[y*size+x] = 1
      }
    }
    return out
  }

  function refine(view, coarse, result) {
    const sums = new Uint32Array(coarse.length + 1)
    for (let i = 0; i < coarse.length; i++) sums[i+1] = sums[i] + coarse[i]
    for (let i = view.start; i < view.end; i++) {
      const edges = sample.segments[i]
      let area = 0, covered = 0
      for (let j = 0; j < edges.length; j += 2) {
        area += edges[j+1] - edges[j]
        covered += sums[edges[j+1]] - sums[edges[j]]
      }
      if (area && covered / area >= .65) paintRuns(result, edges)
    }
  }

  function localize(ids) {
    const heat = new Float32Array(data.grid ** 2)
    const pseudo = new Uint8Array(maskSize), refined = new Uint8Array(maskSize)
    let noResponse = false
    for (const view of data.frames) {
      const score = combine(view, ids, heat.length)
      if (!score.some(Boolean)) noResponse = true
      const coarse = rasterize(diffuse(score, view), data.grid)
      refine(view, coarse, refined)
      for (let i = 0; i < maskSize; i++) pseudo[i] |= coarse[i]
      for (let i = 0; i < heat.length; i++) heat[i] = Math.max(heat[i], score[i])
    }
    const peak = Math.max(...heat)
    if (peak) for (let i = 0; i < heat.length; i++) heat[i] = Math.sqrt(heat[i] / peak)
    return {heat, pseudo, refined, noResponse}
  }

  const panels = ['Reference', 'Query', 'Bounding Box + SAM', 'Attention', 'Pseudo-mask', 'Final mask'].map((name, i) => {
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

  function heatPanel(heat) {
    const n = data.grid
    const tile = document.createElement('canvas')
    tile.width = tile.height = n
    const ctx = tile.getContext('2d')
    const pixels = ctx.createImageData(n, n)
    for (let i = 0; i < n*n; i++) {
      const t = heat[i]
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
    const focus = hovered ?? cursor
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
    for (const i of selected) dot(i, r*.85, '#7348ce38')
    for (const i of selected) dot(i, r*.46, '#6835bd')
    if (focus !== null && !selected.has(focus)) dot(focus, r*.44, '#312052')
  }

  function syncAdd() {
    const ready = layer.value !== '' && head.value !== ''
    const remove = ready && selected.has(Number(layer.value)*data.heads + Number(head.value))
    const text = remove ? 'Remove head' : 'Add head'
    get('add').disabled = !ready
    get('add').title = text
    get('add').setAttribute('aria-label', text)
    get('add').querySelector('path').setAttribute('d', remove ? 'M5 12h14' : 'M5 12h14M12 5v14')
  }

  // Use the same cell centers for the hover label and the three reference markers.
  function cellCenter(i) {
    return {
      x: (Math.floor(i / data.heads) + .5) * 100 / data.layers + '%',
      y: (i % data.heads + .5) * 100 / data.heads + '%'
    }
  }

  function render() {
    const ids = [...selected]
    const joint = ids.length === 3 && data.top.every(i => selected.has(i))
    const title = joint ? 'Our 3 heads' : ids.length === 0 ? 'Results' :
      ids.length === 1 ? format(ids[0]) : ids.length + ' heads selected'
    get('selection').textContent = title
    grid.setAttribute('aria-label', title + '. Move with the arrow keys and press Space to toggle a head.')
    get('ours').setAttribute('aria-pressed', joint)
    if (joint) revealedModels.add(data.model)
    const revealed = revealedModels.has(data.model)
    const highlights = get('highlights')
    // Keep the markers mounted so editing the selection never restarts their pulses.
    if (!revealed) highlights.replaceChildren()
    if (revealed) {
      if (!highlights.childElementCount) pulseStart = performance.now()
      data.top.forEach((i, rank) => {
        const marker = highlights.children[rank] || highlights.appendChild(document.createElement('span'))
        const {x, y} = cellCenter(i)
        marker.style.left = x
        marker.style.top = y
        marker.classList.toggle('unselected', !selected.has(i))
      })
      // Rebuilt chips join the current pulse instead of starting a new one.
      get('picks').style.setProperty('--phase', (pulseStart - performance.now()) + 'ms')
    }
    get('clear').disabled = !ids.length
    get('random').disabled = ids.length === data.layers * data.heads
    get('picks').replaceChildren(...ids.map(i => {
      const chip = document.createElement('button')
      const rank = revealed ? data.top.indexOf(i) : -1
      if (rank >= 0) chip.dataset.rank = rank
      chip.textContent = format(i)
      chip.setAttribute('aria-label', 'Remove ' + format(i))
      chip.onclick = () => toggle(i)
      return chip
    }))
    get('picks').scrollLeft = get('picks').scrollWidth
    syncAdd()
    drawGrid()
    get('panels').classList.toggle('pg-empty', !ids.length)
    note.textContent = defaultNote
    if (!ids.length) {
      panels[3].querySelector('canvas').getContext('2d').clearRect(0, 0, size, size)
      for (const i of [4,5]) {
        panels[i].querySelector('.pg-mask').getContext('2d').clearRect(0, 0, size, size)
        panels[i].querySelector('span').hidden = true
      }
      return
    }
    const {heat, pseudo, refined, noResponse} = localize(ids)
    if (noResponse) note.textContent = 'The heads share no response in at least one view. Its zero threshold selects the full image. Try fewer heads.'
    heatPanel(heat)
    maskPanel(4, pseudo)
    maskPanel(5, refined)
  }

  function choose(ids) {
    if (!data) return
    selected = new Set(ids)
    layer.value = head.value = ''
    cursor = null
    render()
  }

  function toggle(i) {
    if (!data) return
    if (selected.has(i)) selected.delete(i)
    else selected.add(i)
    layer.value = Math.floor(i / data.heads)
    head.value = i % data.heads
    cursor = selected.has(i) ? i : null
    render()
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
      const key = slug + '-' + model
      const [pair, record] = await Promise.all([
        load(slug + '.json', async response => {
          const pair = await response.json()
          return {...pair, segments: pair.segments.map(runs)}
        }),
        load(key + '.json?v=2', async response => {
          const meta = await response.json()
          return {...meta, bbox: paintRuns(new Uint8Array(maskSize), runs(meta.bbox))}
        })
      ])
      const frames = await load(key + '.bin', response => readViews(response, record))
      const id = slug + '-' + pair.sample
      const photo = new Image()
      photo.src = 'assets/demo/' + id + '.webp?v=2'
      await photo.decode()
      if (ticket !== request) return
      const keep = !reset && data?.heads === record.heads
      data = {...record, frames, model}
      sample = pair
      image = photo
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
      choose(keep ? selected : [])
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
    const {x, y} = cellCenter(hovered)
    tip.style.left = 'clamp(48px, ' + x + ', 100% - 48px)'
    tip.style.top = 'calc(' + y + ' - 8px)'
    drawGrid()
  }
  grid.onpointerleave = () => {
    hovered = null
    get('tip').hidden = true
    drawGrid()
  }
  grid.onclick = e => { if (data) { const i = hit(e); grid.onpointerleave(); toggle(i) } }
  grid.onkeydown = e => {
    if (!data) return
    const i = cursor ?? 0
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!e.repeat) toggle(i)
      return
    }
    if (!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const l = Math.floor(i/data.heads) + (e.key==='ArrowLeft' ? -1 : e.key==='ArrowRight' ? 1 : 0)
    const h = i%data.heads + (e.key==='ArrowUp' ? -1 : e.key==='ArrowDown' ? 1 : 0)
    layer.value = Math.min(data.layers-1, Math.max(0,l))
    head.value = Math.min(data.heads-1, Math.max(0,h))
    preview()
  }
  function preview() {
    cursor = layer.value && head.value ? Number(layer.value)*data.heads + Number(head.value) : null
    syncAdd()
    drawGrid()
  }
  new ResizeObserver(drawGrid).observe(grid)
  layer.onchange = head.onchange = preview
  get('add').onclick = () => toggle(Number(layer.value)*data.heads + Number(head.value))
  get('random').onclick = () => {
    if (!data) return
    const available = Array.from({length:data.layers*data.heads}, (_,i) => i).filter(i => !selected.has(i))
    if (available.length) toggle(available[Math.floor(Math.random()*available.length)])
  }
  get('clear').onclick = () => choose([])
  get('ours').onclick = () => { if (data) choose(data.top) }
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
