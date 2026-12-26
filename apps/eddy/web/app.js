// The page: fingers in, frames out.

const PROP_KEYS = ['kind', 'x', 'y', 'power', 'size', 'angle', 'spread', 'tone', 'heat']
const KEEP = 'eddy.now', SAVED = 'eddy.saved', WILD = 'eddy.wild', OPENING = 'eddy.opening', COUNTER = 'eddy.counter'
const LAYERS = { Particles: 'sparks_on', Liquid: 'liquid_on', Ink: 'ink_on' }, SWITCHES = { ...LAYERS, Swarm: 'swarm_on' }
const memory = {
  get(key) { try { return localStorage.getItem(key) } catch { return null } },
  set(key, value) { try { localStorage.setItem(key, value) } catch { /* private browsing: nothing to keep it in */ } },
}
const capability = async name => { try { return await window.claude?.use?.(name) ?? null } catch { return null } }

const app = {
  playing: null, paused: false, tool: 0, chosen: -1, wildness: Math.min(Math.max(parseFloat(memory.get(WILD)) || .35, .05), 1),
  saved: [], rows: [], past: [], future: [], tab: 0, page: null, ease: 0, crashes: [], live: {}, meter: new Meter(),

  async begin() {
    this.stage = $('stage')
    this.gate = capability('permissions')
    this.engine = await Engine.load($('simulation').textContent.trim())
    $('simulation').remove()
    this.schema = this.engine.schema()
    this.at = Object.fromEntries(this.schema.knobs.map((k, i) => [k.key, i]))
    this.picture = new Picture(this.stage)
    this.stage.addEventListener('webglcontextlost', e => e.preventDefault())
    this.stage.addEventListener('webglcontextrestored', () => this.picture.open())
    try { this.saved = (JSON.parse(memory.get(SAVED)) || []).filter(s => typeof s?.name === 'string' && typeof s?.code === 'string') } catch { this.saved = [] }
    this.engine.open(this.stage.clientWidth, this.stage.clientHeight)
    // Everyone sees the opening preset once, also when it changes; their own last look stays an Undo away.
    const opening = this.schema.presets[0].name, now = window.claude?.hot?.data?.code, before = now || memory.get(KEEP)
    const known = before && this.engine.writeCode(before, false), seen = now || memory.get(OPENING) === opening
    if (known) this.engine.code.eddy_clear(this.engine.world, true)
    if (known && !seen) this.past.push(this.code())
    if (!known || !seen) { this.playing = opening; this.engine.code.eddy_preset(this.engine.world, 0) }
    memory.set(OPENING, opening)
    this.sync()
    new ResizeObserver(() => this.engine.code.eddy_resize(this.engine.world, this.stage.clientWidth, this.stage.clientHeight)).observe(this.stage)
    this.controls()
    this.arrows()
    this.fingers()
    try { window.claude?.hot?.snapshot?.(() => ({ code: this.code() })) } catch { /* not inside claude.ai */ }
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.keep(); else this.woken = true })
    setInterval(() => this.keep(), 4000)
    if (known && !seen) this.say('Particles first now. Undo brings your last look back')
    else if (!this.resume() && !before) this.say('Drag through the particles')
    this.began = this.last = performance.now()
    requestAnimationFrame(t => this.frame(t))
  },

  // ---- Each frame

  frame(t) {
    requestAnimationFrame(next => this.frame(next))
    const gap = t - this.last, seconds = Math.min(gap / 1000, .25), took = []
    this.last = t
    if (document.hidden || seconds <= 0) return
    const start = performance.now()
    let mark = start
    const lap = () => { const now = performance.now(); took.push(now - mark); mark = now }
    try {
      for (let share = 0; share < 4; share++) { this.engine.code.eddy_step(this.engine.world, share, this.paused ? 0 : seconds, this.ease); lap() }
      this.readKnobs()
      this.info = this.engine.info()
      this.picture.draw(this.engine, this.live, this.info, this.ease, seconds)
      lap()
      if (this.shoot) { const take = this.shoot; this.shoot = null; this.stage.toBlob(take, 'image/png') }
      this.good = true
    } catch (error) { return this.recover(error) }
    this.govern(seconds, performance.now() - start)
    // Starting up and coming back to the page are not the simulation's speed.
    if (this.woken || t < this.began + 1000) this.woken = false
    else this.meter.note(gap, took)
    if (t - (this.counted || 0) > 400) {
      this.counted = t
      const { sparks, drops } = this.picture.shown
      $('rate').textContent = Math.round(this.meter.fps()) || '\u2013'
      $('tally').textContent = (sparks + drops).toLocaleString()
      if (this.showMeter) this.showMeter()
    }
    if (this.page === 'settings' && (this.beat = (this.beat | 0) + 1) % 3 === 0) {
      for (const row of this.rows) row.live(this.live[this.schema.knobs[row.i].key], this.knobs[row.i].wave > 0)
    }
  },

  // Lightens the load when frames run late and gives detail back when there is time to spare. A
  // phone that holds the whole browser to 30 frames looks slow but isn't, so that is spotted.
  govern(seconds, busy) {
    this.pace = (this.pace || .0167) * .93 + seconds * .07
    this.busy = (this.busy || 6) * .93 + busy * .07
    const now = this.last
    if (!this.live.auto_quality) { this.ease = 0; return }
    if (now - (this.eased || 0) < 1400) return
    const goal = this.goal || .0168
    if (this.pace > goal * 1.22 && this.ease < 1) {
      this.ease = Math.min(this.ease + .25, 1)
      this.eased = now
      this.fell = now
    } else if (this.pace > goal * 1.22 && this.busy < 9 && this.ease >= 1 && !this.goal) {
      this.goal = .0334
      this.ease = 0
      this.eased = now
    } else if (this.ease > 0 && this.pace < goal * 1.06 && this.busy < 7 && now - (this.fell || 0) > 9000) {
      this.ease -= .25
      this.eased = now
    }
  },

  // The simulation stopped on a bug. Start a fresh one with the same setup, or a plain one if
  // that setup keeps doing it.
  async recover(error) {
    const where = this.engine.trap()
    console.error('Eddy stopped in', where, error)
    if (this.mending) return
    this.mending = true
    this.crashes = this.crashes.filter(t => performance.now() - t < 12000).concat(performance.now())
    if (!this.good || this.crashes.length > 3) return this.fail('Eddy hit a problem it can\u2019t get past. Reload the page to try again.')
    await this.engine.start()
    this.engine.open(this.stage.clientWidth, this.stage.clientHeight)
    this.picture.rampSeen = -1
    if (this.crashes.length > 2 || !this.lastCode) this.engine.code.eddy_preset(this.engine.world, 0)
    else this.engine.writeCode(this.lastCode, false)
    this.engine.code.eddy_tool(this.engine.world, this.tool)
    this.sync()
    this.refresh()
    this.say('That combination broke the simulation, so it started over')
    this.mending = false
  },

  fail(text) {
    $('stuck').hidden = false
    $('stuck').firstElementChild.textContent = text
  },

  // ---- Knobs

  readKnobs() {
    const v = this.engine.floats('knobs', this.schema.knobs.length * 7), live = this.live
    this.schema.knobs.forEach((k, i) => { live[k.key] = v[i * 7 + 1] })
  },

  // Reads every setting back after something other than a slider changed them.
  sync() {
    const v = this.engine.floats('knobs', this.schema.knobs.length * 7)
    this.knobs = this.schema.knobs.map((k, i) => {
      const [base, , wave, depth, rate, phase, locked] = v.subarray(i * 7, i * 7 + 7)
      return { base, wave, depth, rate, phase, locked: locked > 0 }
    })
    this.lastCode = this.code()
    this.tint()
    this.marks()
    this.layers()
  },

  knob(i) { return this.knobs[i] },
  value(key) { return this.knobs[this.at[key]].base },

  setKnob(i, v) {
    this.knobs[i].base = v
    this.engine.code.eddy_set(this.engine.world, i, v)
    this.playing = null
    const key = this.schema.knobs[i].key
    if (key === 'palette' || key.startsWith('stop')) this.tint()
    if (key.endsWith('_on')) this.tabs()
  },

  setMotion(i, m) {
    Object.assign(this.knobs[i], m)
    this.engine.code.eddy_move(this.engine.world, i, m.wave, m.depth, m.rate, m.phase)
    this.playing = null
  },

  setLock(i, on) {
    this.knobs[i].locked = on
    this.engine.code.eddy_lock(this.engine.world, i, on)
  },

  // A palette's five colours. Palette 0 is the person's own, which a code may carry with it.
  stops(palette, code) {
    if (palette > 0) return this.schema.palettes.slice((palette - 1) * 5, palette * 5)
    return [1, 2, 3, 4, 5].map(n => {
      const said = code && code.match(new RegExp(` stop${n}=(\\d+)`))
      return said ? +said[1] : code ? this.schema.knobs[this.at['stop' + n]].start : this.value('stop' + n)
    })
  },

  // The controls borrow a bright colour from the palette in use.
  tint() {
    const light = c => (.2126 * (c >> 16 & 255) + .7152 * (c >> 8 & 255) + .0722 * (c & 255)) / 255
    const rich = c => Math.max(c >> 16 & 255, c >> 8 & 255, c & 255) - Math.min(c >> 16 & 255, c >> 8 & 255, c & 255)
    const best = this.stops(this.value('palette')).filter(c => light(c) > .42).sort((a, b) => rich(b) - rich(a))[0] ?? 0xf3f2ee
    document.documentElement.style.setProperty('--accent', hex(best))
  },

  // ---- Whole setups

  code() { return this.engine.readCode() },
  keep() { if (!this.mending && this.good) { this.lastCode = this.code(); memory.set(KEEP, this.lastCode) } },

  checkpoint() {
    const code = this.code()
    if (this.past.at(-1) === code) return
    this.past.push(code)
    if (this.past.length > 80) this.past.shift()
    this.future = []
    this.arrows()
  },
  arrows() { $('undo').disabled = !this.past.length; $('redo').disabled = !this.future.length },
  travel(from, to) {
    const here = this.code()
    let code = from.pop()
    while (code === here && from.length) code = from.pop()
    if (code && code !== here) {
      to.push(here)
      this.engine.writeCode(code, false)
      this.playing = null
      this.sync()
      this.refresh()
    }
    this.arrows()
  },

  playPreset(n) {
    this.checkpoint()
    this.engine.code.eddy_preset(this.engine.world, n)
    this.landed(this.schema.presets[n].name)
  },
  playCode(code, name) {
    this.checkpoint()
    if (!this.engine.writeCode(code, true)) return this.say('That text isn\u2019t an Eddy look')
    this.engine.code.eddy_clear(this.engine.world, true)
    this.landed(name)
  },
  landed(name) {
    this.playing = name
    this.chosen = -1
    this.sync()
    this.refresh(true)
    this.resume()
  },
  surprise() {
    this.checkpoint()
    this.engine.code.eddy_shake(this.engine.world, Math.random() * 4294967296 >>> 0, this.wildness)
    this.playing = null
    this.sync()
    this.refresh(true)
  },
  setWildness(v) { this.wildness = v; memory.set(WILD, v) },
  store() { memory.set(SAVED, JSON.stringify(this.saved)) },
  saveNow() {
    let n = this.saved.length + 1
    while (this.saved.some(s => s.name === 'Look ' + n)) n++
    this.saved.push({ name: 'Look ' + n, code: this.code() })
    this.store()
    this.refresh(true)
    this.say(`Saved as Look ${n}`)
  },
  renameSaved(n, name) { this.saved[n].name = name.trim() || this.saved[n].name; this.store() },
  deleteSaved(n) {
    const [gone] = this.saved.splice(n, 1)
    this.store()
    this.refresh(true)
    this.say(`Deleted ${gone.name}`, 'Undo', () => { this.saved.splice(n, 0, gone); this.store(); this.refresh(true) })
  },
  async copy(field) {
    try { await navigator.clipboard.writeText(field.value); this.say('Copied') } catch {
      field.focus()
      field.setSelectionRange(0, field.value.length)
      this.say(document.execCommand?.('copy') ? 'Copied' : 'Selected. Tap Copy in the menu')
    }
  },

  // ---- Objects

  props() {
    const count = this.engine.count('props', 16 * 9), v = this.engine.seen
    return Array.from({ length: count }, (_, n) => Object.fromEntries(PROP_KEYS.map((key, k) => [key, v[n * 9 + k]])))
  },
  setProp(n, key, v) { this.engine.code.eddy_prop_set(this.engine.world, n, PROP_KEYS.indexOf(key), v); this.playing = null; if (key === 'angle') this.marks() },
  addProp(kind) {
    this.checkpoint()
    const n = this.engine.code.eddy_prop_add(this.engine.world, kind, .3 + Math.random() * .4, kind === 0 ? .42 : .15 + Math.random() * .25)
    if (n >= 0) this.choose(n)
  },
  dropProp(n) {
    this.checkpoint()
    this.engine.code.eddy_prop_drop(this.engine.world, n)
    this.choose(-1)
  },
  choose(n) { this.chosen = n; this.marks(); this.refresh() },

  // Handles over the picture, shown while the Objects page is open.
  marks() {
    const box = $('marks')
    box.replaceChildren()
    if (!(this.page === 'settings' && this.tabName() === 'Objects')) return
    const names = this.schema.props.split(',')
    this.props().forEach((p, n) => {
      const mark = el('button', { type: 'button', 'aria-label': `${names[p.kind]}, drag to move`, 'aria-pressed': n === this.chosen, html: icon(names[p.kind]), style: `left:${p.x * 100}%;top:${p.y * 100}%` })
      if (names[p.kind] === 'Fountain') mark.firstChild.style.transform = `rotate(${p.angle + 180}deg)`
      let drag = null
      mark.addEventListener('pointerdown', e => { mark.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: false } })
      mark.addEventListener('pointermove', e => {
        if (!drag) return
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
        if (!drag.moved) this.checkpoint()
        drag.moved = true
        const area = this.stage.getBoundingClientRect(), x = Math.min(Math.max((e.clientX - area.left) / area.width, 0), 1), y = Math.min(Math.max((e.clientY - area.top) / area.height, 0), 1)
        mark.style.left = x * 100 + '%'
        mark.style.top = y * 100 + '%'
        this.setProp(n, 'x', x)
        this.setProp(n, 'y', y)
      })
      const end = () => { if (drag) { drag = null; if (this.chosen !== n) this.choose(n) } }
      mark.addEventListener('pointerup', end)
      mark.addEventListener('pointercancel', () => { drag = null })
      box.append(mark)
    })
  },

  // ---- Controls

  controls() {
    for (const [id, name] of Object.entries({ undo: 'undo', redo: 'redo', pause: 'pause', hide: 'hide', surprise: 'surprise', photo: 'photo', clear: 'clear', find: 'find', close: 'close', ear: 'ear' })) $(id).innerHTML = icon(name)
    const tools = $('tools')
    this.schema.tools.split(',').forEach((name, n) => tools.append(el('button', { type: 'button', role: 'radio', 'aria-checked': n === 0, text: name, onclick: e => {
      this.tool = n
      this.engine.code.eddy_tool(this.engine.world, n)
      for (const [k, b] of [...tools.children].entries()) b.setAttribute('aria-checked', k === n)
      e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
    } })))
    $('undo').onclick = () => this.travel(this.past, this.future)
    $('redo').onclick = () => this.travel(this.future, this.past)
    $('pause').onclick = () => {
      this.paused = !this.paused
      $('pause').innerHTML = icon(this.paused ? 'play' : 'pause')
      $('pause').setAttribute('aria-pressed', this.paused)
      $('pause').setAttribute('aria-label', this.paused ? 'Play' : 'Pause')
    }
    $('hide').onclick = () => {
      const bare = $('app').classList.toggle('bare')
      $('hide').setAttribute('aria-label', bare ? 'Show controls' : 'Hide controls')
    }
    $('surprise').onclick = () => this.surprise()
    $('clear').onclick = () => { this.engine.code.eddy_clear(this.engine.world, true) }
    $('photo').onclick = () => { this.shoot = blob => this.develop(blob) }
    $('shot-close').onclick = () => { $('shot').hidden = true; URL.revokeObjectURL($('shot-image').src) }
    $('open-presets').onclick = () => this.open('presets')
    $('open-settings').onclick = () => this.open('settings')
    $('close').onclick = () => this.open(null)
    $('fps').hidden = memory.get(COUNTER) === 'off'
    $('fps').onclick = () => { this.tab = this.tabNames().indexOf('Performance'); this.open('settings'); $('body').scrollTop = 0; $('tabs').children[this.tab].scrollIntoView({ inline: 'center', block: 'nearest' }) }
    $('find').onclick = () => { this.finding = this.finding === undefined ? '' : undefined; this.refresh(); if (this.finding !== undefined) $('search').focus() }
    this.grip()
    addEventListener('keydown', e => {
      if (e.target.closest?.('input, textarea, [role=slider]')) return
      if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('pause').click() }
      if (e.key === 'Escape') this.open(null)
    })
  },

  open(page) {
    this.page = page
    this.showMeter = null
    this.finding = undefined
    $('low').classList.toggle('open', !!page)
    $('sheet').hidden = !page
    $('open-presets').setAttribute('aria-expanded', page === 'presets')
    $('open-settings').setAttribute('aria-expanded', page === 'settings')
    this.refresh()
    // Coming back to a page keeps its place; the other page starts at its top.
    if (page && page !== this.lastPage) { this.lastPage = page; $('body').scrollTop = 0 }
    this.marks()
  },

  // The sheet can be pulled taller, or down and away.
  grip() {
    let from = null
    const sheet = $('sheet'), handle = $('grip'), whole = () => $('app').clientHeight
    handle.addEventListener('pointerdown', e => { handle.setPointerCapture(e.pointerId); from = { y: e.clientY, tall: sheet.clientHeight } })
    handle.addEventListener('pointermove', e => { if (from) sheet.style.setProperty('--tall', Math.max(from.tall + from.y - e.clientY, 90) + 'px') })
    const end = () => {
      if (!from) return
      const share = sheet.clientHeight / whole()
      from = null
      if (share < .22) { sheet.style.removeProperty('--tall'); this.open(null) }
    }
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  },

  tabNames() {
    const [world, touch, ink, particles, swarm, liquid, ...rest] = this.schema.groups
    return [particles, swarm, liquid, ink, world, touch, 'Objects', ...rest]
  },
  tabName() { return this.finding !== undefined ? 'Search' : this.tabNames()[this.tab] },

  tabs() {
    const box = $('tabs')
    $('find').hidden = this.page !== 'settings'
    $('find').setAttribute('aria-pressed', this.finding !== undefined)
    if (this.page !== 'settings') return box.replaceChildren(el('button', { type: 'button', role: 'tab', 'aria-selected': true, text: 'Presets' }))
    if (this.finding !== undefined) {
      if (!$('search')) box.replaceChildren(el('input', { id: 'search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', autocapitalize: 'none', autocorrect: 'off', enterkeyhint: 'search', oninput: e => { this.finding = e.target.value; this.fillBody() } }))
      return
    }
    const scroll = box.scrollLeft
    box.replaceChildren(...this.tabNames().map((name, n) => el('button', { type: 'button', role: 'tab', 'aria-selected': n === this.tab, class: SWITCHES[name] && this.value(SWITCHES[name]) > .5 ? 'live' : '', text: name, onclick: e => {
      this.tab = n
      this.tabs()
      this.fillBody()
      this.marks()
      $('body').scrollTop = 0
      box.children[n].scrollIntoView({ inline: 'center', block: 'nearest' })
    } })))
    box.scrollLeft = scroll
  },

  refresh(keepPlace) {
    if (!this.page) return
    const top = $('body').scrollTop
    this.tabs()
    this.fillBody()
    if (keepPlace !== false) $('body').scrollTop = top
  },

  fillBody() {
    const body = $('body')
    this.rows = []
    this.showMeter = null
    body.replaceChildren()
    if (this.page === 'presets') return presetsPage(this, body)
    const name = this.tabName()
    if (name === 'Objects') return objectsPage(this, body)
    const all = this.schema.knobs.map((k, i) => ({ ...k, i }))
    let list, heading
    if (name === 'Search') {
      const words = this.finding.toLowerCase().split(/\s+/).filter(Boolean)
      list = words.length ? all.filter(k => words.every(w => `${k.label} ${k.section} ${this.schema.groups[k.group]} ${k.help} ${k.options}`.toLowerCase().includes(w))) : all.filter(k => this.knobs[k.i].wave || this.knobs[k.i].locked || this.knobs[k.i].base !== Math.fround(k.start))
      heading = k => this.schema.groups[k.group]
      if (!words.length) body.append(el('p', { text: list.length ? 'Changed from the starting look:' : 'Type to look through every setting.' }))
      else if (!list.length) body.append(el('p', { text: `Nothing matches \u201c${this.finding}\u201d. Try a plainer word, like glow or speed.` }))
    } else {
      list = all.filter(k => k.group === this.schema.groups.indexOf(name))
      heading = k => k.section
    }
    if (name === 'Performance') meterPage(this, body)
    if (name === 'Swarm' && this.value('sparks_on') < .5) body.append(el('p', { text: 'Swarm rules work on particles, and particles are off.' }))
    const sections = new Map()
    for (const k of list) { const h = heading(k); sections.has(h) ? sections.get(h).push(k) : sections.set(h, [k]) }
    for (const [title, knobs] of sections) {
      body.append(el('h2', { text: title }))
      for (const k of knobs) { const row = knobRow(this, k.i); this.rows.push(row); body.append(row.node) }
    }
    if (name !== 'Search') body.append(el('div', { class: 'line', style: 'padding-top:10px' }, el('button', { class: 'wide', type: 'button', text: `Reset ${name.toLowerCase()}`, onclick: () => {
      this.checkpoint()
      for (const k of list) if (!this.knobs[k.i].locked) { this.setKnob(k.i, k.start); this.setMotion(k.i, { wave: 0, depth: 0, rate: 0, phase: 0 }) }
      this.sync()
      this.refresh()
    } })))
    if (name === 'Performance') {
      const counter = el('button', { class: 'plain', type: 'button', role: 'switch', 'aria-checked': !$('fps').hidden, onclick: () => { this.count($('fps').hidden); counter.setAttribute('aria-checked', !$('fps').hidden) } }, el('span', { text: 'FPS and particle count on the main screen' }), el('span', { class: 'toggle' }))
      const report = el('textarea', { id: 'report', readonly: '', 'aria-label': 'Performance report', hidden: '' })
      body.append(el('h2', { text: 'Counter and report' }), el('div', { class: 'knob' }, el('div', { class: 'row' }, counter)), report, el('div', { class: 'line' },
        el('button', { class: 'wide', type: 'button', text: 'Copy report', onclick: () => { report.value = meterReport(this); report.hidden = false; this.copy(report) } }),
        el('button', { class: 'wide', type: 'button', text: 'Start over', onclick: () => this.meter.clear() })))
    }
    this.dim()
  },

  count(on) { $('fps').hidden = !on; memory.set(COUNTER, on ? 'on' : 'off') },

  // Sets the quality knobs together; without values they go back to where they start.
  setMode(mode) {
    this.checkpoint()
    for (const key of Object.keys(MODES.Faster)) this.setKnob(this.at[key], mode ? mode[key] : this.schema.knobs[this.at[key]].start)
    this.ease = 0
    this.meter.clear()
    this.refresh()
  },

  swapRow(i, row) { this.rows = this.rows.map(r => r.i === i ? row : r) },

  // A layer that is off keeps its settings, shown faded.
  dim() {
    const off = SWITCHES[this.tabName()]
    for (const row of this.rows) row.node.classList.toggle('off', !!off && this.value(off) < .5 && this.schema.knobs[row.i].key !== off)
  },

  // The three layers, one tap each on the main screen.
  layers() {
    $('layers').replaceChildren(...Object.entries(LAYERS).map(([name, key]) => {
      const on = this.value(key) > .5
      return el('button', { type: 'button', role: 'switch', 'aria-checked': on, text: name, onclick: () => {
        this.checkpoint()
        this.playing = null
        this.setKnob(this.at[key], on ? 0 : 1)
        this.switched(key, !on)
      } })
    }))
  },

  switched(key, on) {
    this.dim()
    this.layers()
    if (key === 'tilt' && on) this.lean()
    if (key === 'swarm_on' && on && this.value('sparks_on') < .5) { this.setKnob(this.at.sparks_on, 1); this.refresh() }
  },

  say(text, action, then) {
    const toast = $('toast')
    clearTimeout(this.hush)
    toast.replaceChildren(text)
    if (action) toast.append(el('button', { type: 'button', text: action, onclick: () => { toast.hidden = true; then() } }))
    toast.hidden = false
    this.hush = setTimeout(() => { toast.hidden = true }, action ? 7000 : 3200)
  },

  // ---- The phone

  fingers() {
    const ids = new Map(), stage = this.stage
    const send = (e, lifted) => {
      const area = stage.getBoundingClientRect()
      this.engine.code.eddy_touch(this.engine.world, ids.get(e.pointerId), lifted, (e.clientX - area.left) / area.width, (e.clientY - area.top) / area.height)
    }
    stage.addEventListener('pointerdown', e => {
      if (e.button) return
      let id = 0
      while ([...ids.values()].includes(id)) id++
      ids.set(e.pointerId, id)
      stage.setPointerCapture(e.pointerId)
      send(e, 0)
      if (document.activeElement?.blur && document.activeElement !== document.body) document.activeElement.blur()
    })
    stage.addEventListener('pointermove', e => { if (ids.has(e.pointerId)) send(e, 0) })
    const lift = e => { if (ids.has(e.pointerId)) { send(e, 1); ids.delete(e.pointerId) } }
    stage.addEventListener('pointerup', lift)
    stage.addEventListener('pointercancel', lift)
    // Safari zooms and shows the magnifier through these, whatever touch-action says.
    for (const name of ['gesturestart', 'touchstart', 'contextmenu']) stage.addEventListener(name, e => e.preventDefault(), { passive: false })
  },

  canLean() { return 'DeviceMotionEvent' in window && matchMedia('(pointer: coarse)').matches },

  // Feeds the phone's own gravity in. An iPhone only answers its question inside the tap itself, so
  // that comes first. On claude.ai the site also has to let motion through: saying yes there
  // reloads the page, and `resume` picks up from it.
  async lean() {
    if (this.leaning) return
    const stop = text => { this.leaning = false; this.say(text) }
    const absent = 'Tilt isn\u2019t available here. Open this page in Safari and allow motion'
    if (!('DeviceMotionEvent' in window)) return stop(absent)
    this.leaning = true
    this.keep()
    const ask = DeviceMotionEvent.requestPermission
    const answer = ask ? await ask.call(DeviceMotionEvent).catch(() => 'blocked') : 'blocked'
    if (answer === 'denied') return stop('Tilt is off for this page. Close it and open it again to be asked')
    if (answer === 'blocked') {
      const gate = await this.gate
      try {
        if (await gate?.state?.('motion') === 'unavailable') return stop(absent)
        await gate?.request?.(['motion'])
      } catch { return stop(absent) }
      if (ask) {
        if (!gate) return stop(absent)
        this.leaning = false
        return this.say('Motion is allowed now', 'Start tilting', () => this.lean())
      }
    }
    // iPhones report the pull itself; other phones report the push that answers it.
    const sign = /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) ? 1 : -1
    let heard = false
    const feel = e => {
      const g = e.accelerationIncludingGravity
      if (!g || g.x === null) return
      heard = true
      const turn = -(screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180
      const x = g.x * sign / 9.81, y = -g.y * sign / 9.81
      this.engine.code.eddy_lean(this.engine.world, x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn))
    }
    addEventListener('devicemotion', feel)
    setTimeout(() => { if (!heard) { removeEventListener('devicemotion', feel); stop(absent) } }, 1200)
  },

  // Loudness for knobs that follow sound. Nothing is recorded or sent anywhere, and the button at
  // the top shows that the microphone is on and turns it off.
  async listen() {
    if (this.hearing) return
    this.hearing = true
    this.keep()
    try {
      const sound = new (window.AudioContext || window.webkitAudioContext)()
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      await sound.resume()
      const meter = sound.createAnalyser(), wave = new Float32Array(1024)
      meter.fftSize = 1024
      sound.createMediaStreamSource(stream).connect(meter)
      let level = 0, loudest = .05
      const beat = setInterval(() => {
        meter.getFloatTimeDomainData(wave)
        const now = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length)
        loudest = Math.max(loudest * .9985, now, .02)
        level = Math.max(now / loudest, level * .86)
        this.engine.code.eddy_hear(this.engine.world, level)
      }, 16)
      $('ear').hidden = false
      $('ear').onclick = () => {
        clearInterval(beat)
        for (const track of stream.getTracks()) track.stop()
        sound.close()
        this.engine.code.eddy_hear(this.engine.world, 0)
        $('ear').hidden = true
        this.hearing = false
        this.say('The microphone is off')
      }
    } catch {
      this.hearing = false
      this.say('The microphone isn\u2019t available here. Open this page in Safari and allow it')
    }
  },

  // A look can call for the phone's motion or its microphone, and both need a tap to begin.
  resume() {
    const sound = this.schema.waves.split(',').indexOf('Sound')
    if (this.value('tilt') > .5 && !this.leaning && this.canLean()) this.say('This look pours when you tilt the phone', 'Turn on', () => this.lean())
    else if (!this.hearing && this.knobs.some(k => k.wave === sound)) this.say('This look moves to sound', 'Turn on', () => this.listen())
    else return false
    return true
  },

  async develop(blob) {
    if (!blob) return this.say('The picture didn\u2019t come out. Try again')
    $('shot-image').src = URL.createObjectURL(blob)
    $('shot').hidden = false
    const save = $('shot-save'), files = await capability('downloads')
    save.hidden = !files
    save.onclick = async () => {
      try { await files.save({ filename: `eddy-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`, data: blob }) } catch (error) { if (error?.code !== 'declined') this.say('Couldn\u2019t save it. Press and hold the picture instead') }
    }
  },
}

const start = () => app.begin().catch(error => {
  console.error(error)
  app.fail(/WebGL/.test(error.message) ? error.message : 'Eddy couldn\u2019t start in this browser. Update iOS or try Safari.')
})
if (window.claude?.hot?.ready) window.claude.hot.ready(start)
else start()
