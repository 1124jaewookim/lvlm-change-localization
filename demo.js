(() => {
  // Pixel F1 (%) per example, in [BBox + SAM, Ours] order.
  const datasets = [
    {name: 'SF-XL',    slug: 'sfxl',     scores: [[40.7,95.8], [40.1,95.8], [30.4,96.0], [18.2,92.3]]},
    {name: 'MVTec AD', slug: 'mvtec',    scores: [[1.1,91.7],  [9.6,88.8],  [24.3,91.1], [24.3,88.1]]},
    {name: 'Nordland', slug: 'nordland', scores: [[40.5,94.7], [16.5,88.1], [0.0,95.2],  [0.0,89.3]]},
    {name: 'Brain AD', slug: 'brain',    scores: [[29.4,96.6], [27.9,92.0], [0.1,94.4],  [55.7,95.2]]}
  ]
  const labels = ['Reference', 'Query', 'BBox + SAM', 'Ours', 'Ground truth']
  const count = datasets[0].scores.length
  const get = id => document.getElementById('demo-' + id)
  const grid = get('grid'), detail = get('detail'), play = get('play')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let current = 0, playing = !motion.matches, visible = false, timer

  function schedule() {
    clearTimeout(timer)
    play.setAttribute('aria-label', playing ? 'Pause slideshow' : 'Play slideshow')
    play.querySelector('path').setAttribute('d', playing ? 'M7 5v14M17 5v14' : 'M7 5v14l11-7z')
    if (playing && visible && !document.hidden && !detail.open)
      timer = setTimeout(() => show(current + 1), 4000)
  }

  function show(index) {
    current = (index + count) % count
    get('position').textContent = (current + 1) + ' / ' + count
    datasets.forEach(({name, slug, scores}, i) => {
      const [base, ours] = scores[current].map(n => n.toFixed(1))
      const panel = grid.children[i]
      panel.setAttribute('aria-label', 'Enlarge ' + name + ' comparison. BBox + SAM F1 ' + base + '%, Ours ' + ours + '%.')
      panel.querySelector('.demo-base').textContent = base
      panel.querySelector('strong').textContent = ours
      panel.querySelectorAll('img').forEach(img => img.src = 'assets/demo/' + slug + '-' + current + '.webp')
    })
    schedule()
  }

  for (const {name, scores} of datasets) {
    const panel = document.createElement('button')
    panel.className = 'demo-panel'
    panel.innerHTML = '<span class="demo-head"><b>' + name + '</b><span>F1</span><span class="demo-base"></span>→<strong></strong></span>' +
      '<span class="demo-images">' + labels.map((label, i) =>
        '<span><span class="demo-tile"><img alt="" style="left:-' + i*100 + '%"></span>' + label + '</span>'
      ).join('') + '</span>'
    panel.onclick = () => {
      get('detail-title').textContent = name + ' · InternVL3-14B'
      const tiles = panel.querySelector('.demo-images').cloneNode(true)
      scores[current].forEach((score, i) => {
        const value = document.createElement('span')
        value.textContent = 'F1 ' + score.toFixed(1) + '%'
        tiles.children[i+2].append(value)
      })
      detail.querySelector('.demo-images').replaceWith(tiles)
      detail.showModal()
      schedule()
    }
    grid.append(panel)
  }

  get('prev').onclick = () => { playing = false; show(current - 1) }
  get('next').onclick = () => { playing = false; show(current + 1) }
  play.onclick = () => { playing = !playing; schedule() }
  detail.onclose = schedule
  detail.onclick = e => {
    const box = detail.getBoundingClientRect()
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) detail.close()
  }
  motion.onchange = () => { playing = !motion.matches; schedule() }
  document.addEventListener('visibilitychange', schedule)
  show(0)
  let prefetched = false
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible && !prefetched) {
      prefetched = true
      for (const {slug} of datasets) {
        for (let i = 1; i < count; i++) {
          const img = new Image()
          img.src = 'assets/demo/' + slug + '-' + i + '.webp'
        }
      }
    }
    schedule()
  }).observe(grid)
})()
