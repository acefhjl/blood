// Where each frame's time goes: the counter on the main screen and the Performance page.

const PARTS = ['Forces and touch', 'Ink', 'Particles', 'Liquid', 'Drawing']
const MODES = {
  Faster: { ink_detail: 56, ink_fine: 2, precision: 10, render_scale: .5 },
  Balanced: null,
  Sharper: { ink_detail: 120, ink_fine: 4, precision: 26, render_scale: 1 },
}
const CURES = {
  'Forces and touch': 'Turn down Turbulence layers, or remove some objects.',
  Ink: 'Lower Flow detail or Colour detail.',
  Particles: 'Lower Particle count, or Sight under Swarm.',
  Liquid: 'Lower Drop count.',
  Drawing: 'Lower Particle count or Picture sharpness.',
}

class Meter {
  constructor() { this.clear() }

  clear() {
    this.gaps = []
    this.parts = PARTS.map(() => [])
  }

  // One frame: the wait since the last one and what each part took, in milliseconds. A browser may
  // round its clock to a whole millisecond, so only averages over many frames mean anything.
  note(gap, parts) {
    this.gaps.push(gap)
    parts.forEach((ms, n) => this.parts[n].push(ms))
    if (this.gaps.length > 600) for (const list of [this.gaps, ...this.parts]) list.shift()
  }

  // The frames of the last `ms` milliseconds, newest last.
  since(ms) {
    let n = this.gaps.length, sum = 0
    while (n > 0 && sum < ms) sum += this.gaps[--n]
    return { from: n, sum, count: this.gaps.length - n }
  }

  fps(ms = 1000) {
    const { sum, count } = this.since(ms)
    return sum ? count * 1000 / sum : 0
  }

  read() {
    const mean = list => list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1)
    const { from } = this.since(2000), gaps = this.gaps.slice(from), slow = [...this.gaps].sort((a, b) => b - a)
    const parts = this.parts.map(list => mean(list.slice(from))), work = parts.reduce((a, b) => a + b, 0)
    return { fps: this.fps(2000), gap: mean(gaps), parts, work, worst: slow[0] || 0, low: 1000 / (mean(slow.slice(0, Math.ceil(slow.length / 100))) || Infinity), frames: this.gaps.length }
  }
}

// What holds the picture back, in a sentence, and what would help.
function verdict(r) {
  if (r.frames < 30) return 'Measuring\u2026'
  if (r.fps > 55) return `Full speed. Eddy uses ${r.work.toFixed(1)} of the ${r.gap.toFixed(1)} milliseconds each frame has.`
  const top = r.parts.indexOf(Math.max(...r.parts))
  if (r.work > r.gap * .7) return `${PARTS[top]} ${top === 2 ? 'take' : 'takes'} the most time. ${CURES[PARTS[top]]}`
  if (r.fps > 28 && r.fps < 32 && r.work < 12) return 'Held at 30 frames a second. Low Power Mode does this, so check that first.'
  return 'Eddy has time to spare, so the graphics chip is most likely the slow part. Lower Picture sharpness, Glow or Trails.'
}

function meterPage(app, page) {
  const speed = el('b'), tally = el('b'), about = el('p', { role: 'status', class: 'verdict' }), graph = el('canvas', { width: 720, height: 160, role: 'img', 'aria-label': 'Time taken by recent frames' })
  const facts = el('dl'), split = el('div', { class: 'split' })
  const fact = name => { const v = el('dd'); facts.append(el('div', {}, el('dt', { text: name }), v)); return v }
  const shown = { low: fact('Slowest 1%'), gap: fact('Each frame'), worst: fact('Longest frame'), detail: fact('Detail') }
  const lanes = [...PARTS, 'Graphics chip and waiting'].map(name => {
    const fill = el('i'), v = el('span')
    split.append(el('div', {}, fill, el('span', { text: name }), v))
    return { fill, v }
  })
  page.append(el('div', { class: 'speed' }, el('div', {}, speed, el('span', { text: 'frames a second' })), el('div', {}, tally, el('span', { text: 'particles on screen' }))), about, graph)
  for (const key of ['spark_count', 'liquid_count']) { const row = knobRow(app, app.at[key]); app.rows.push(row); page.append(row.node) }
  const things = el('p')
  page.append(facts, things, el('h2', { text: 'Where each frame goes' }), split)

  page.append(el('h2', { text: 'Quality' }), el('div', { class: 'chips modes' }, ...Object.keys(MODES).map(name => el('button', { type: 'button', text: name, onclick: () => app.setMode(MODES[name]) }))))

  app.showMeter = () => {
    const r = app.meter.read(), i = app.info, { sparks, drops } = app.picture.shown
    speed.textContent = Math.round(r.fps)
    tally.textContent = (sparks + drops).toLocaleString()
    about.textContent = verdict(r)
    shown.low.textContent = Math.round(r.low) + ' fps'
    shown.gap.textContent = r.gap.toFixed(1) + ' ms'
    shown.worst.textContent = Math.round(r.worst) + ' ms'
    shown.detail.textContent = app.ease ? `Lowered ${Math.round(app.ease * 4)} of 4` : 'Full'
    const all = [...r.parts, Math.max(r.gap - r.work, 0)]
    lanes.forEach((lane, n) => {
      lane.fill.style.transform = `scaleX(${Math.min(all[n] / (r.gap || 1), 1)})`
      lane.v.textContent = (all[n] > 0 && all[n] < .05 ? '< 0.1' : all[n].toFixed(1)) + ' ms'
    })
    if (i) things.textContent = `${sparks.toLocaleString()} free particles, ${drops.toLocaleString()} drops of liquid, ${app.value('ink_on') > .5 ? `${i.flowX} by ${i.flowY} ink cells` : 'no ink'}. Picture ${app.stage.width} by ${app.stage.height}.`
    drawGraph(graph, app.meter.gaps)
  }
  app.showMeter()
}

// The last 180 frames as bars, with lines at 60 and 30 frames a second.
function drawGraph(canvas, gaps) {
  const g = canvas.getContext('2d'), { width, height } = canvas, last = gaps.slice(-180), most = 50, y = ms => height - Math.min(ms / most, 1) * height
  const style = getComputedStyle(document.documentElement), colour = name => style.getPropertyValue(name)
  g.clearRect(0, 0, width, height)
  last.forEach((ms, n) => {
    g.fillStyle = ms > 21 ? colour('--text') : colour('--accent')
    g.fillRect(width - (last.length - n) * 4, y(ms), 3, height - y(ms))
  })
  g.font = '26px system-ui'
  for (const [ms, name] of [[1000 / 60, '60'], [1000 / 30, '30']]) {
    g.fillStyle = colour('--dim')
    g.fillRect(0, y(ms) - 1, width, 2)
    g.fillStyle = colour('--raised')
    g.fillRect(0, y(ms) - 32, 44, 30)
    g.fillStyle = colour('--text')
    g.fillText(name, 7, y(ms) - 8)
  }
}

// The numbers as text, to paste to whoever is helping make it faster.
function meterReport(app) {
  const r = app.meter.read(), i = app.info, { sparks, drops } = app.picture.shown
  return [`Eddy performance: ${Math.round(r.fps)} fps, slowest 1% ${Math.round(r.low)} fps, frame ${r.gap.toFixed(1)} ms, longest ${Math.round(r.worst)} ms, over ${r.frames} frames`,
    [...PARTS.map((name, n) => `${name} ${r.parts[n].toFixed(2)} ms`), `rest ${Math.max(r.gap - r.work, 0).toFixed(2)} ms`].join(', '),
    `${sparks} free particles, ${drops} drops, ink ${i.flowX}x${i.flowY}, picture ${app.stage.width}x${app.stage.height}, detail eased ${Math.round(app.ease * 100)}%`,
    navigator.userAgent, app.code()].join('\n')
}
