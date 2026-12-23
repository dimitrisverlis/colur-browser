/* The colours that open at a field of a page: ready ones that go together, and all the others under them. Firefox opens
 * and closes this, and carries the colour to the page: "PickerInit", "PickerPopupChanged", "ClosePopup". */

import { nameOf } from './colour-names.mjs'
import { icon, make } from './make.mjs'

const WORDS = {
  el: {
    title: 'Χρώματα',
    ready: 'Έτοιμα χρώματα',
    fromPage: 'Χρώματα της σελίδας',
    strength: 'Πόσο έντονο και πόσο φωτεινό',
    hue: 'Ποιο χρώμα',
    seeThrough: 'Πόσο φαίνεται από πίσω',
    code: 'Κωδικός του χρώματος',
    before: 'Όπως ήταν',
    done: 'Έτοιμο',
  },
  en: {
    title: 'Colours',
    ready: 'Ready colours',
    fromPage: 'Colours of the page',
    strength: 'How strong and how bright',
    hue: 'Which colour',
    seeThrough: 'How much shows through',
    code: 'Code of the colour',
    before: 'As it was',
    done: 'Done',
  },
}

const COLUMNS = 10
const READY = [
  'ffffff f1f3f5 dde1e6 c1c7cd a2a9b0 878d96 697077 4d5358 2b2f33 000000',
  'ffd6d6 ffe3c7 fff3b8 e6f5b8 cdf2d3 c5f0ec cdebfb d3e0ff e7dafb fbd7ea',
  'ff8a8a ffb066 ffdd55 bfe05a 6fd68a 5cd0c6 6cc5f5 7fa5ff b98cf2 f286bf',
  'e5252a f57c00 f5c400 84b81c 1e9e4a 0e9c92 0a93db 1f5eff 7c3aed db2780',
  '8e1216 8a4200 806300 4a6b0b 0f5c2b 07574f 07527d 12339c 47198f 7f1449',
].flatMap(row => row.split(' '))

const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
const words = WORDS[language]
const root = document.documentElement
const card = document.getElementById('card')
/** The panel in our window that holds this page. It knows how large all of it is, and which colours the page suggests. */
const frame = window.frameElement
const panel = frame.parentNode
const tell = (name, detail) => window.postMessage({ name, detail }, '*')
const close = () => tell('ClosePopup')

const toCode = rgb => rgb.map(part => Math.round(part * 255).toString(16).padStart(2, '0')).join('')
const fromCode = code => code.match(/../g).map(part => parseInt(part, 16) / 255)
const toCss = ([red, green, blue], alpha = 1) => `rgb(${[red, green, blue].map(part => Math.round(part * 255)).join(' ')} / ${alpha})`
const named = rgb => nameOf(rgb, language).replace(/^./u, letter => letter.toUpperCase())

/** The colour as a place on the wheel, how strong it is, and how bright. Without the wheel black would forget
 * which colour it came from. */
let now
let alpha
let before

const rgbNow = () => InspectorUtils.hsvToRgb(...now)

function choose(rgb, more = alpha) {
  const [hue, strength, light] = InspectorUtils.rgbToHsv(...rgb)
  set(strength && light ? [hue, strength, light] : [now[0], strength, light], more)
}

function set(place, more = alpha) {
  now = place
  alpha = more
  tell('PickerPopupChanged', { rgb: [...rgbNow(), alpha ?? 1] })
  show()
}

/* ---- What stands on the card */

const swatch = make('span', { className: 'swatch' })
const name = make('strong')
const code = make('input', {
  type: 'text',
  maxlength: 7,
  spellcheck: 'false',
  'aria-label': words.code,
  on: {
    input() {
      const [, found] = /^#?([\da-f]{6})$/i.exec(code.value.trim()) ?? []
      if (found) choose(fromCode(found))
    },
    focus: () => code.select(),
    blur: () => show(),
  },
})

function tile(hex) {
  const rgb = fromCode(hex)
  const element = make('button', { type: 'button', role: 'option', className: 'colour', tabindex: '-1', 'aria-label': named(rgb), dataset: { hex }, on: { click: () => choose(rgb) } }, icon('check'))
  element.style.setProperty('--colour', `#${hex}`)
  element.toggleAttribute('light', (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 0.62)
  return element
}
const tiles = (label, list) => make('div', { className: 'tiles', role: 'listbox', 'aria-label': label }, ...list.map(tile))

const knob = make('span', { className: 'knob' })
const area = make('div', { id: 'area', role: 'slider', tabindex: '0', 'aria-label': words.strength, 'aria-valuemin': '0', 'aria-valuemax': '100' }, knob)
const range = (id, label, max, change) => make('input', { type: 'range', id, min: 0, max, step: 1, 'aria-label': label, on: { input: ({ target }) => change(target.valueAsNumber) } })
const hue = range('hue', words.hue, 359, value => set([value / 360, now[1], now[2]]))
const seeThrough = range('see-through', words.seeThrough, 100, value => set(now, value / 100))

const pull = ({ clientX, clientY }) => {
  const { left, top, width, height } = area.getBoundingClientRect()
  const share = (at, from, size) => Math.min(Math.max((at - from) / size, 0), 1)
  set([now[0], share(clientX, left, width), 1 - share(clientY, top, height)])
}
area.addEventListener('pointerdown', event => {
  area.setPointerCapture(event.pointerId)
  pull(event)
})
area.addEventListener('pointermove', event => area.hasPointerCapture(event.pointerId) && pull(event))
area.addEventListener('keydown', ({ key, shiftKey }) => {
  const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[key] ?? []
  if (x === undefined) return
  const step = shiftKey ? 0.1 : 0.02
  const within = value => Math.min(Math.max(value, 0), 1)
  set([now[0], within(now[1] + x * step), within(now[2] + y * step)])
})

const backSwatch = make('span', { className: 'swatch' })
const back = make('button', { type: 'button', className: 'button back', on: { click: () => choose(before.rgb, before.alpha) } }, backSwatch, words.before)
const done = make('button', { type: 'button', className: 'button primary', on: { click: close } }, words.done)

function show() {
  const rgb = rgbNow()
  const hex = toCode(rgb)
  swatch.style.setProperty('--colour', toCss(rgb, alpha ?? 1))
  name.textContent = named(rgb)
  if (document.activeElement !== code) code.value = `#${hex}`
  for (const one of card.querySelectorAll('.colour')) one.ariaSelected = String(one.dataset.hex === hex)
  // One of them can be reached with the keyboard: the chosen one, or the first.
  const all = [...card.querySelectorAll('.colour')]
  const at = document.activeElement.closest?.('.colour') ?? all.find(one => one.ariaSelected === 'true') ?? all[0]
  for (const one of all) one.tabIndex = one === at ? 0 : -1

  root.style.setProperty('--wheel', toCss(InspectorUtils.hsvToRgb(now[0], 1, 1)))
  root.style.setProperty('--solid', toCss(rgb))
  knob.style.left = `${now[1] * 100}%`
  knob.style.top = `${(1 - now[2]) * 100}%`
  area.setAttribute('aria-valuenow', Math.round(now[1] * 100))
  area.setAttribute('aria-valuetext', name.textContent)
  hue.value = Math.round(now[0] * 360) % 360
  hue.setAttribute('aria-valuetext', name.textContent)
  seeThrough.value = Math.round((alpha ?? 1) * 100)
  back.disabled = hex === toCode(before.rgb) && alpha === before.alpha
}

/* ---- The keyboard. Escape gives the page its colour back. */

window.addEventListener('keydown', event => {
  const { key, target, shiftKey } = event
  if (!now) return
  if (key === 'Escape') return tell('ClosePopup', true)
  if (key === 'Enter' && !target.matches('.button')) {
    if (target.matches('.colour')) choose(fromCode(target.dataset.hex))
    return close()
  }
  if (key === 'Tab') {
    const all = [...card.querySelectorAll('button:not([disabled], [tabindex="-1"]), input, #area')].filter(one => one.checkVisibility())
    if (target !== (shiftKey ? all[0] : all.at(-1))) return
    event.preventDefault()
    return (shiftKey ? all.at(-1) : all[0]).focus()
  }
  if (!target.matches('.colour')) return
  const all = [...card.querySelectorAll('.colour')]
  const forward = document.dir === 'rtl' ? -1 : 1
  const step = { ArrowLeft: -forward, ArrowRight: forward, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[key]
  const next = step && all[all.indexOf(target) + step]
  if (!next) return
  event.preventDefault()
  target.tabIndex = -1
  next.tabIndex = 0
  next.focus()
})

/* ---- */

async function begin({ value }) {
  root.lang = language
  root.style.fontSize = frame.style.fontSize
  const fromPage = ((await panel.colours) ?? []).slice(0, COLUMNS).map(toCode)

  const rgb = [value.component1, value.component2, value.component3]
  alpha = Number.isNaN(value.alpha) ? null : value.alpha
  before = { rgb, alpha }
  now = [...InspectorUtils.rgbToHsv(...rgb)]
  backSwatch.style.setProperty('--colour', toCss(rgb, alpha ?? 1))
  seeThrough.hidden = alpha === null
  card.setAttribute('aria-label', words.title)
  card.replaceChildren(
    make('header', { id: 'head' }, swatch, name, code),
    ...(fromPage.length ? [make('h2', {}, words.fromPage), tiles(words.fromPage, fromPage)] : []),
    tiles(words.ready, READY),
    area,
    hue,
    seeThrough,
    make('footer', {}, back, make('span', { className: 'space' }), done),
  )
  show()
  card.querySelector('.colour[tabindex="0"]').focus({ focusVisible: panel.byKeyboard })
}

window.addEventListener('message', ({ data }) => data.name === 'PickerInit' && begin(data.detail))
