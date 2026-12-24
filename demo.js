(() => {
  const datasets = [
    {name: 'SF-XL', slug: 'sfxl'},
    {name: 'MVTec AD', slug: 'mvtec'},
    {name: 'Nordland', slug: 'nordland'},
    {name: 'Brain AD', slug: 'brain'}
  ]
  const labels = ['Reference', 'Query', 'InternVL3-14B', 'Ours']
  const count = 4
  const get = id => document.getElementById('demo-' + id)
  const grid = get('grid'), detail = get('detail'), play = get('play')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const sampleId = (dataset, sample) => dataset.slug + '-' + sample
  const url = (dataset, sample) => 'assets/demo/' + sampleId(dataset, sample) + '.webp?v=2'
  let current = 0, playing = !motion.matches, visible = false, timer

  function schedule() {
    clearTimeout(timer)
    play.setAttribute('aria-label', playing ? 'Pause slideshow' : 'Play slideshow')
    play.querySelector('path').setAttribute('d', playing ? 'M7 5v14M17 5v14' : 'M7 5v14l11-7z')
    if (playing && visible && !document.hidden && !detail.open)
      timer = setTimeout(() => show(current + 1), 3000)
  }

  function show(index) {
    current = (index + count) % count
    get('position').textContent = (current + 1) + ' / ' + count
    datasets.forEach((dataset, i) => {
      const panel = grid.children[i]
      panel.setAttribute('aria-label', 'Enlarge ' + dataset.name + ' example ' + (current + 1) + '. ' + labels.join(', ') + '. Green outlines show ground truth on Ours.')
      const img = panel.querySelector('img')
      const outline = panel.querySelector('use')
      const id = sampleId(dataset, current)
      // Keep the previous outline in place until its replacement image is loaded.
      img.onload = () => outline.setAttribute('href', 'assets/demo/gt.svg#' + id)
      img.src = url(dataset, current)
    })
    schedule()
  }

  // One header per four-column group, shared by all rows underneath.
  const header = document.createElement('div')
  header.className = 'demo-labels'
  for (const label of labels) {
    const column = document.createElement('span')
    column.textContent = label
    header.append(column)
  }
  get('columns').append(header, header.cloneNode(true))
  detail.querySelector('.demo-images').prepend(header.cloneNode(true))

  const strip = detail.querySelector('.demo-strip')
  for (const {name} of datasets) {
    // A single composite keeps the four views aligned even at fractional CSS widths.
    const panel = document.createElement('button')
    panel.className = 'demo-panel'
    panel.append(strip.cloneNode(true))
    panel.onclick = () => {
      get('detail-title').textContent = name
      detail.querySelector('.demo-strip').replaceWith(panel.firstElementChild.cloneNode(true))
      detail.showModal()
      detail.querySelector('.demo-scroll').scrollLeft = 0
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
      for (const dataset of datasets) {
        for (let i = 1; i < count; i++) {
          const img = new Image()
          img.src = url(dataset, i)
        }
      }
    }
    schedule()
  }).observe(grid)
})()
