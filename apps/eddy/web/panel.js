// Builds the controls from the table the simulation hands over. A knob added in Blood shows up
// here by itself.

const ICONS = {
  undo: '<path d="M9 7 4.5 11.5 9 16"/><path d="M5 11.5h9a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 7 4.500 4.500L15 16"/><path d="M19 11.500h-9a5 5 0 0 0 0 10h3"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.500v13l11-6.500z"/>',
  hide: '<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/>',
  surprise: '<path d="M4 7h3.500c5 0 4.500 10 9.500 10h3"/><path d="M4 17h3.500c1.700 0 2.800-1.100 3.600-2.600M13 9.300C13.800 8 15 7 17 7h3"/><path d="m17.500 4.500 2.500 2.500-2.500 2.500M17.500 14.500 20 17l-2.500 2.500"/>',
  photo: '<path d="M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.500-2.500h5L16 7h2.500A1.500 1.500 0 0 1 20 8.500v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500z"/><circle cx="12" cy="13" r="3.500"/>',
  clear: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  find: '<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4"/>',
  ear: '<rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v2.500"/>',
  close: '<path d="m6.500 6.500 11 11M17.500 6.500l-11 11"/>',
  more: '<path d="M4 12h2.500c1.500 0 2-6 3.500-6s2.500 12 4 12 2-6 3.500-6H20"/>',
  Fountain: '<path d="M12 20V9M12 9C12 6 9.500 5 8 5.500S5.500 8 5.500 10M12 9c0-3 2.500-4 4-3.500s2.500 2.500 2.500 4.500M8 20h8"/>',
  Magnet: '<path d="M6 5v7a6 6 0 0 0 12 0V5h-4v7a2 2 0 0 1-4 0V5zM6 9h4M14 9h4"/>',
  Whirl: '<path d="M12 12c0-1.500 2.500-1.500 2.500.5S11 16 9 14s-1-7 3.500-7S19 11 18 14.500 13 20 9.500 19"/>',
}
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name].replace(/(\.\d)00/g, '$1')}</svg>`
const $ = id => document.getElementById(id)

function el(tag, props = {}, ...inside) {
  const node = document.createElement(tag)
  for (const key in props) {
    const v = props[key]
    // `disabled="false"` still disables, but `aria-checked="false"` means what it says.
    if (v === undefined || v === null || (v === false && !key.startsWith('aria-'))) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), v)
    else if (key === 'html') node.innerHTML = v
    else if (key === 'text') node.textContent = v
    else if (key === 'class') node.className = v
    else node.setAttribute(key, v === true && !key.startsWith('aria-') ? '' : v)
  }
  node.append(...inside.filter(Boolean))
  return node
}

const hex = v => '#' + Math.round(v).toString(16).padStart(6, '0')
const strip = stops => `linear-gradient(100deg, ${stops.map(hex).join(', ')})`

function show(spec, v) {
  if (spec.kind === 'whole') return String(Math.round(v))
  if (spec.kind === 'angle') return Math.round(v) + '\u00b0'
  const a = Math.abs(v), places = spec.high <= .3 ? 3 : a >= 10 ? 1 : 2
  return v.toFixed(places).replace('-', '\u2212')
}

// A bar is a slider you drag from anywhere on it: the value moves by how far the finger goes, so
// touching one never makes it jump. The number on the right can be typed over.
function bar(spec, value, on) {
  const curve = spec.curve || 1
  const place = v => Math.min(Math.max((v - spec.low) / (spec.high - spec.low), 0), 1) ** (1 / curve)
  const at = p => {
    const v = spec.low + p ** curve * (spec.high - spec.low)
    return spec.kind === 'whole' || spec.kind === 'angle' ? Math.round(v) : v
  }
  const fill = el('div', { class: 'fill' }), now = el('div', { class: 'now', hidden: true })
  const zero = spec.low < 0 ? el('div', { class: 'zero', style: `left:${place(0) * 100}%` }) : null
  const number = el('button', { class: 'value', type: 'button', 'aria-label': `Type a value for ${spec.label}` })
  const node = el('div', { class: 'bar', role: 'slider', tabindex: 0, 'aria-label': spec.label, 'aria-valuemin': spec.low, 'aria-valuemax': spec.high }, fill, zero, now, el('span', { class: 'name', text: spec.label }), number)
  const paint = v => {
    value = v
    const p = place(v), from = spec.low < 0 ? place(0) : 0
    fill.style.transform = `translateX(${Math.min(p, from) * 100}%) scaleX(${Math.abs(p - from)})`
    number.textContent = show(spec, v)
    node.setAttribute('aria-valuenow', +v.toFixed(4))
    node.setAttribute('aria-valuetext', show(spec, v))
  }
  const send = v => { if (v !== value) { paint(v); on.change(v) } }
  let hold = null
  node.addEventListener('pointerdown', e => { if (e.button === 0) hold = { id: e.pointerId, x: e.clientX, p: place(value), moving: false } })
  node.addEventListener('pointermove', e => {
    if (!hold || e.pointerId !== hold.id) return
    if (!hold.moving) {
      if (Math.abs(e.clientX - hold.x) < 5) return
      hold.moving = true
      hold.x = e.clientX
      node.setPointerCapture(e.pointerId)
      node.classList.add('held')
      on.begin()
    }
    send(at(Math.min(Math.max(hold.p + (e.clientX - hold.x) / node.clientWidth, 0), 1)))
  })
  const release = e => {
    if (!hold) return
    const tapped = !hold.moving && e.type === 'pointerup'
    hold = null
    node.classList.remove('held')
    if (tapped && number.contains(e.target)) type()
    else if (tapped && on.tap) on.tap()
  }
  node.addEventListener('pointerup', release)
  node.addEventListener('pointercancel', release)
  node.addEventListener('keydown', e => {
    if (e.target !== node && e.target !== number) return
    const step = { ArrowRight: .02, ArrowUp: .02, ArrowLeft: -.02, ArrowDown: -.02, PageUp: .1, PageDown: -.1 }[e.key]
    if (e.key === 'Enter') { e.preventDefault(); return type() }
    if (!step) return
    e.preventDefault()
    on.begin()
    const whole = spec.kind === 'whole' || spec.kind === 'angle', moved = at(Math.min(Math.max(place(value) + step, 0), 1))
    send(whole && moved === Math.round(value) ? Math.min(Math.max(value + Math.sign(step), spec.low), spec.high) : moved)
  })
  function type() {
    const input = el('input', { class: 'value', type: 'text', inputmode: spec.low < 0 ? 'text' : 'decimal', enterkeyhint: 'done', 'aria-label': spec.label, value: String(+value.toFixed(4)) })
    let done = false
    const finish = keep => {
      if (done) return
      done = true
      const v = parseFloat(input.value.replace(',', '.').replace('\u2212', '-'))
      input.replaceWith(number)
      if (keep && Number.isFinite(v)) { on.begin(); send(Math.min(Math.max(spec.kind === 'whole' ? Math.round(v) : v, spec.low), spec.high)) }
    }
    input.addEventListener('blur', () => finish(true))
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false) })
    input.addEventListener('pointerdown', e => e.stopPropagation())
    number.replaceWith(input)
    input.focus()
    input.select()
  }
  paint(value)
  return { node, paint, live(v) { now.hidden = v === null; if (v !== null) now.style.left = place(v) * 100 + '%' } }
}

function chips(label, names, chosen, pick) {
  const group = el('div', { class: 'chips', role: 'radiogroup', 'aria-label': label })
  names.forEach((name, i) => group.append(el('button', { type: 'button', role: 'radio', 'aria-checked': i === chosen, text: name, onclick: () => {
    for (const [k, b] of [...group.children].entries()) b.setAttribute('aria-checked', k === i)
    pick(i)
  } })))
  return group
}

// One knob with everything that belongs to it: its control, what it does, its own motion, and a
// lock that presets and Surprise respect.
function knobRow(app, i) {
  const spec = app.schema.knobs[i], state = app.knob(i)
  const node = el('div', { class: 'knob', id: 'knob-' + spec.key })
  const set = v => app.setKnob(i, v)
  const more = el('button', { class: 'more', type: 'button', 'aria-label': `More for ${spec.label}`, 'aria-expanded': false, html: icon('more'), onclick: () => toggle() })
  const mark = () => more.classList.toggle('set', app.knob(i).wave > 0 || app.knob(i).locked)
  let extra = null, control = null
  const options = spec.options ? spec.options.split(',') : []

  if (spec.kind === 'slide' || spec.kind === 'whole' || spec.kind === 'angle') {
    control = bar(spec, state.base, { begin: () => app.checkpoint(), change: set, tap: () => toggle() })
    node.append(el('div', { class: 'row' }, control.node, more))
  } else if (spec.kind === 'switch') {
    const button = el('button', { class: 'plain', type: 'button', role: 'switch', 'aria-checked': state.base > .5, onclick: () => {
      const on = button.getAttribute('aria-checked') !== 'true'
      app.checkpoint()
      button.setAttribute('aria-checked', on)
      set(+on)
      app.switched(spec.key, on)
    } }, el('span', { text: spec.label }), el('span', { class: 'toggle' }))
    node.append(el('div', { class: 'row' }, button, more))
  } else if (spec.kind === 'swatch') {
    let fresh = true
    const input = el('input', { type: 'color', value: hex(state.base), 'aria-label': spec.label, oninput: () => {
      if (fresh) app.checkpoint()
      fresh = false
      set(parseInt(input.value.slice(1), 16))
    }, onchange: () => { fresh = true } })
    node.append(el('div', { class: 'row' }, el('label', { class: 'plain' }, el('span', { text: spec.label }), el('span', { class: 'swatch' }, input)), more))
  } else {
    node.append(el('div', { class: 'row' }, el('div', { class: 'plain' }, el('span', { text: spec.label })), more))
    if (spec.key === 'palette') {
      const tiles = el('div', { class: 'tiles', role: 'radiogroup', 'aria-label': spec.label, style: 'padding:0 8px 10px' })
      options.forEach((name, k) => tiles.append(el('button', { class: 'tile', type: 'button', role: 'radio', 'aria-checked': k === state.base, style: `--strip:${strip(app.stops(k))}`, onclick: () => {
        app.checkpoint()
        set(k)
        app.refresh()
      } }, el('i'), el('span', { text: name }))))
      node.append(tiles)
    } else node.append(chips(spec.label, options, state.base, k => { app.checkpoint(); set(k) }))
  }

  function toggle() {
    if (extra) { extra.remove(); extra = null } else node.append(extra = details())
    more.setAttribute('aria-expanded', !!extra)
  }
  function details() {
    const now = app.knob(i), box = el('div', { class: 'extra' }, el('p', { text: spec.help }))
    if (spec.moves) {
      box.append(el('div', { class: 'label', text: 'Moves by itself' }))
      const sliders = el('div', { class: 'extra', style: 'padding:0' })
      const send = () => { app.setMotion(i, now); mark() }
      const paint = () => {
        sliders.replaceChildren()
        if (!now.wave) return
        const part = (key, label, high, curve) => bar({ label, low: 0, high, kind: 'slide', curve }, now[key], { begin: () => app.checkpoint(), change: v => { now[key] = v; send() } }).node
        sliders.append(part('depth', 'How far', 1, 1.5))
        if (app.schema.waves.split(',')[now.wave] !== 'Sound') sliders.append(part('rate', 'How often', 8, 2.5), part('phase', 'Head start', 1, 1))
      }
      box.append(chips('Moves by itself', app.schema.waves.split(','), now.wave, k => {
        app.checkpoint()
        now.wave = k
        if (k && !now.depth) Object.assign(now, { depth: .4, rate: .25 })
        send()
        paint()
        if (app.schema.waves.split(',')[k] === 'Sound') app.listen()
      }), sliders)
      paint()
    }
    const lock = el('button', { class: 'wide', type: 'button', 'aria-pressed': now.locked, text: now.locked ? 'Locked' : 'Lock', onclick: () => {
      now.locked = !now.locked
      app.setLock(i, now.locked)
      lock.setAttribute('aria-pressed', now.locked)
      lock.textContent = now.locked ? 'Locked' : 'Lock'
      mark()
    } })
    box.append(el('div', { class: 'line' }, lock, el('button', { class: 'wide', type: 'button', text: 'Reset', onclick: () => {
      app.checkpoint()
      set(spec.start)
      app.setMotion(i, { wave: 0, depth: 0, rate: 0, phase: 0 })
      const fresh = knobRow(app, i)
      node.replaceWith(fresh.node)
      app.swapRow(i, fresh)
    } })))
    return box
  }
  mark()
  return { i, node, live(v, moving) { if (control) control.live(moving ? v : null) }, paint(v) { if (control) control.paint(v) } }
}

const PROP_PARTS = [
  ['power', 'Power', -6, 6, 1], ['size', 'Reach', .03, 1, 1.5], ['angle', 'Direction', -180, 180, 1],
  ['spread', 'Spread', 0, 1, 1], ['tone', 'Colour', 0, 1, 1], ['heat', 'Heat', 0, 4, 1],
]

function objectsPage(app, page) {
  const names = app.schema.props.split(','), list = app.props()
  page.append(el('p', { text: 'Fountains pour whatever is switched on. Magnets pull, or push when the power is below zero. Whirls spin things round.' }))
  page.append(el('h2', { text: 'Add' }))
  const add = el('div', { class: 'line', style: 'margin-bottom:10px' })
  names.forEach((name, k) => add.append(el('button', { class: 'wide', type: 'button', text: name, 'aria-label': 'Add ' + name.toLowerCase(), disabled: list.length >= 16, onclick: () => app.addProp(k) })))
  page.append(add)
  if (!list.length) return
  list.forEach((p, n) => {
    const open = n === app.chosen
    const box = el('div', { class: 'knob' }, el('div', { class: 'row' }, el('button', { class: 'plain', type: 'button', 'aria-expanded': open, onclick: () => app.choose(open ? -1 : n) },
      el('span', { text: `${names[p.kind]} ${list.slice(0, n + 1).filter(q => q.kind === p.kind).length}` }), el('span', { html: icon(names[p.kind]), style: 'padding-right:12px' }))))
    if (open) {
      const inside = el('div', { class: 'extra' })
      const parts = names[p.kind] === 'Fountain' ? PROP_PARTS : PROP_PARTS.slice(0, 2)
      for (const [key, label, low, high, curve] of parts) {
        inside.append(bar({ label, low, high, curve, kind: key === 'angle' ? 'angle' : 'slide' }, p[key], { begin: () => app.checkpoint(), change: v => app.setProp(n, key, v) }).node)
      }
      inside.append(el('div', { class: 'line' }, el('button', { class: 'wide', type: 'button', text: 'Remove', onclick: () => app.dropProp(n) })))
      box.append(inside)
    }
    page.append(box)
  })
}

function presetsPage(app, page) {
  const { presets } = app.schema
  const tiles = (list, pick) => {
    const grid = el('div', { class: 'tiles' })
    for (const p of list) {
      const palette = +(p.code.match(/ palette=(\d+)/) || [0, 1])[1]
      grid.append(el('button', { class: 'tile', type: 'button', 'aria-pressed': app.playing === p.name, style: `--strip:${strip(app.stops(palette, p.code))}`, onclick: () => pick(p) }, el('i'), el('span', { text: p.name })))
    }
    return grid
  }
  page.append(el('h2', { text: 'Built in' }), tiles(presets, p => app.playPreset(presets.indexOf(p))))

  page.append(el('h2', { text: 'Surprise me' }))
  page.append(el('div', { class: 'knob' }, el('div', { class: 'row' }, bar({ label: 'How wild', low: .05, high: 1, kind: 'slide' }, app.wildness, { begin() {}, change: v => app.setWildness(v) }).node)))
  page.append(el('div', { class: 'line' }, el('button', { class: 'wide', type: 'button', text: 'Surprise me', onclick: () => app.surprise() })))

  page.append(el('h2', { text: 'Yours' }))
  for (const [n, s] of app.saved.entries()) {
    const name = el('input', { value: s.name, 'aria-label': 'Preset name', enterkeyhint: 'done', maxlength: 40, onchange: () => app.renameSaved(n, name.value) })
    page.append(el('div', { class: 'saved' }, name, el('button', { class: 'wide grow', style: 'flex:none', type: 'button', text: 'Open', onclick: () => app.playCode(s.code, s.name) }),
      el('button', { class: 'square', type: 'button', 'aria-label': `Delete ${s.name}`, html: icon('clear'), onclick: () => app.deleteSaved(n) })))
  }
  page.append(el('div', { class: 'line' }, el('button', { class: 'wide', type: 'button', text: 'Save what\u2019s on screen', onclick: () => app.saveNow() })))

  page.append(el('h2', { text: 'Share' }), el('p', { text: 'This text is everything on screen: every setting, motion and object. Copy it to share a look, or paste one in and open it.' }))
  const text = el('textarea', { id: 'share-code', spellcheck: 'false', autocapitalize: 'none', autocorrect: 'off', 'aria-label': 'Look as text' })
  text.value = app.code()
  page.append(text, el('div', { class: 'line' },
    el('button', { class: 'wide', type: 'button', text: 'Copy', onclick: () => app.copy(text) }),
    el('button', { class: 'wide', type: 'button', text: 'Open', onclick: () => app.playCode(text.value.trim(), null) })),
    el('claude-share'))
}
