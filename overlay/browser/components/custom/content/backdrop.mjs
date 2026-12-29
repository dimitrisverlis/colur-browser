/* What stands behind the home page: the row for it in the settings and in the guide, and the window in which somebody changes everything about it. A
 * drawing can be another one than that of the theme, with other measures, colours and things in it, and these can be pulled to where they should be.
 * Photographs are the person's own, or new ones from the internet, and come one after the other. */

import { backdropWords as words } from './backdrop-words.mjs'
import { inTheMiddle } from './geometry.mjs'
import { KINDS, LOOKS, lookNow, lookWords, PHOTO_MEASURES, TIMES, TOPICS } from './home-look.mjs'
import { fetchMore } from './home-net.mjs'
import { choosePictures } from './home-picture.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { change, SETTINGS } from './setting-list.mjs'
import { choiceRow, listRow, watch } from './setting-rows.mjs'
import { detailsOf, drawingsOf, MEASURES, SCENES, spotsIn, THINGS, thingsIn, WIDE } from './theme-art.mjs'
import { themeOf, THEMES } from './theme-colours.mjs'
import { dress, rainbow } from './theme-row.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { albums: 'resource://custom/home-pictures.sys.mjs' })

const { prefs } = Services
const THEME = 'custom.theme'
/** Another photograph shows now, or there are more or fewer of them (home-pictures.sys.mjs). */
const OTHER_PHOTO = 'custom-home-picture'


/** Changes some of it, in a way that can be taken back. */
const set = part => change(SETTINGS.homePicture, lookWords(part))

const themeNow = () => {
  const chosen = prefs.getStringPref(THEME, 'blue')
  return [chosen.split(' ')[0], themeOf(chosen), chosen.slice(4)]
}
const paint = (element, drawings) => ['--drawing-day', '--drawing-night'].forEach((part, at) => element.style.setProperty(part, drawings[at]))

/* ---- The four kinds, as small windows of the browser */

function dressKind(element, kind) {
  const [name, theme, own] = themeNow()
  dress(element, name, own)
  if (kind === 'theme') paint(element, drawingsOf(name, theme, lookNow().drawing))
  else if (kind === 'none') paint(element, ['none', 'none'])
  // A photograph has other colours than all the rest.
  else paint(element, drawingsOf('own', THEMES[kind === 'net' ? 'sunset' : 'sea'], { ...detailsOf(''), scene: kind === 'net' ? 'mountains' : 'sea', tall: 220, size: 60, much: 200, things: ['sun'] }))
}

/** The choice between them, with pictures or only with words. */
const kindRow = (parts, picture) =>
  choiceRow(parts, KINDS.map(value => ({ value, title: words.kinds[value], picture })), kind => set({ kind }), { look: picture ? 'pictures' : 'pills', label: words.title })

const PHOTOGRAPHS = { net: 'globe', own: 'image' }

/** In the settings and in the guide: the choice, and the way to everything else. */
export function backdropRow(parts) {
  const row = kindRow(parts, 'backdrop')
  const button = iconButton('sliders-horizontal', words.open, openBackdrop)
  row.element.append(make('span', { className: 'set-actions look-actions' }, button))
  let dressed = null
  return {
    element: row.element,
    async show() {
      const { kind } = lookNow()
      button.hidden = kind === 'none'
      await row.show(kind)
      const look = prefs.getStringPref(THEME, '')
      for (const card of row.element.querySelectorAll('.set-choice')) {
        const { value } = card.dataset
        const picture = card.firstElementChild
        if (dressed === null && PHOTOGRAPHS[value]) picture.append(icon(PHOTOGRAPHS[value]))
        // While somebody pulls at the drawing only that one changes.
        if (look !== dressed || value === 'theme') dressKind(picture, value)
      }
      dressed = look
    },
  }
}

/* ---- Parts that both a drawing and photographs have */

function iconButton(picture, label, press) {
  const one = wordButton(label, press)
  one.prepend(icon(picture))
  return one
}

const part = (title, ...children) => make('section', { className: 'look-part' }, title ? make('h4', {}, title) : null, ...children)

/** A rule to pull. It is set at most once for each picture that the screen shows. */
function rule(label, [min, max], press) {
  const field = make('input', { type: 'range', min, max, step: 1, 'aria-label': label })
  let isWaiting = false
  field.addEventListener('input', () => {
    if (isWaiting) return
    isWaiting = true
    requestAnimationFrame(() => {
      isWaiting = false
      press(Number(field.value))
    })
  })
  return {
    line: make('label', {}, make('span', {}, label), field),
    field,
    /** What lies behind the thumb is filled, unless the rule shows something else, such as all colours. */
    show(value, isFilled = true) {
      // Whoever pulls it now is ahead of this.
      if (!isWaiting) field.value = value
      if (isFilled) field.style.setProperty('--all', `linear-gradient(to right, var(--look-primary) ${((field.value - min) / (max - min)) * 100}%, var(--look-control-hover) 0)`)
    },
  }
}

/** Several that can be there or not. */
function checks(label, names, titles, press) {
  const all = names.map(value => make('button', { type: 'button', role: 'checkbox', className: 'set-choice', dataset: { value }, on: { click: () => press(value) } }, titles[value]))
  return {
    element: make('span', { className: 'set-choices', role: 'group', 'aria-label': label }, ...all),
    show(are, could = names) {
      for (const one of all) {
        one.ariaChecked = String(are.includes(one.dataset.value))
        one.hidden = !could.includes(one.dataset.value)
      }
    },
  }
}

const toggled = (all, one) => (all.includes(one) ? all.filter(other => other !== one) : [...all, one])

/* ---- A drawing */

/** So much of the paper shows in the small page, counted from its foot (backdrop.css). */
const SEEN = 560

/** The page as it will look, with a handle on everything that can be somewhere else. */
function smallPage(move) {
  const handles = new Map()
  const page = make('div', { className: 'look-page' }, make('i', { 'aria-hidden': 'true' }))

  function handleFor(id, name) {
    const element = make('button', { type: 'button', className: 'look-handle', title: words.thing[name], 'aria-label': words.pullOne(words.thing[name]) })
    const to = (x, y) => {
      const { flip } = lookNow().drawing
      move(id, Math.round(Math.min(WIDE, Math.max(0, flip ? WIDE - x : x))), Math.round(Math.min(SEEN - 10, Math.max(0, y))))
    }
    element.addEventListener('pointerdown', event => {
      if (event.button) return
      const { left, bottom, width } = page.getBoundingClientRect()
      const own = element.getBoundingClientRect()
      const [dx, dy] = [event.clientX - (own.left + own.width / 2), event.clientY - (own.top + own.height / 2)]
      const times = WIDE / width
      const pulling = new AbortController()
      const { signal } = pulling
      let last = null
      element.setPointerCapture(event.pointerId)
      // The mouse can be faster than what it pulls, so the whole window is listened to.
      window.addEventListener(
        'pointermove',
        ({ clientX, clientY }) => {
          const isWaiting = last
          last = [clientX, clientY]
          if (!isWaiting) requestAnimationFrame(draw)
        },
        { signal },
      )
      const draw = () => {
        if (!last) return
        const [x, y] = last
        last = null
        to((x - dx - left) * times, (bottom - y + dy) * times)
      }
      for (const type of ['pointerup', 'pointercancel', 'blur']) {
        window.addEventListener(
          type,
          () => {
            draw()
            pulling.abort()
          },
          { signal },
        )
      }
    })
    element.addEventListener('keydown', event => {
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? []
      if (dx === undefined) return
      event.preventDefault()
      const { x, y } = handles.get(id).at
      const step = event.shiftKey ? 4 : 20
      to(x + dx * step, y + dy * step)
    })
    page.append(element)
    return { element, at: null }
  }

  return {
    element: page,
    show(name, theme, details) {
      paint(page, drawingsOf(name, theme, details))
      const spots = spotsIn(name, details)
      for (const [id, { element }] of handles) {
        if (spots.some(spot => spot.id === id)) continue
        element.remove()
        handles.delete(id)
      }
      for (const { id, name: thing, x, y, half } of spots) {
        if (!handles.has(id)) handles.set(id, handleFor(id, thing))
        const one = handles.get(id)
        const seenAt = details.flip ? WIDE - x : x
        const reach = Math.max(34, half || (56 * details.size) / 100)
        one.at = { x: seenAt, y }
        Object.assign(one.element.style, { left: `${((seenAt - reach) / WIDE) * 100}%`, width: `${((reach * 2) / WIDE) * 100}%`, bottom: `${((y - reach) / SEEN) * 100}%`, height: `${((reach * 2) / SEEN) * 100}%` })
      }
      return spots.length
    },
  }
}

function drawingPart(signal) {
  const draw = drawing => set({ drawing })
  const now = () => lookNow().drawing
  const page = smallPage((id, x, y) => draw({ spots: { ...now().spots, [id]: [x, y] } }))
  const hint = make('p', { className: 'look-note' }, words.pull)

  const cards = ['theme', ...Object.keys(SCENES)].map(value =>
    make('button', { type: 'button', role: 'radio', className: 'set-choice', dataset: { value }, on: { click: () => draw({ scene: value === 'theme' ? null : value }) } }, make('span', { className: 'look-card' }), make('span', {}, words.scene[value])),
  )
  const gallery = make('span', { className: 'set-choices look-gallery', role: 'radiogroup', 'aria-label': words.scenes }, ...cards)
  gallery.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    cards.at((cards.indexOf(event.target.closest('.set-choice')) + step) % cards.length).focus()
  })

  const rules = Object.fromEntries(Object.entries(MEASURES).map(([name, [from, to]]) => [name, rule(words.measures[name], [from, to], value => draw({ [name]: value }))]))
  const colours = Object.entries(words.colours).map(([value, title]) => ({ value, title }))
  const colour = choiceRow(make('span', { className: 'look-name' }, words.colour), colours, value => draw({ hue: value === 'theme' ? null : (now().hue ?? 30) }), { label: words.colour })
  colour.element.classList.add('look-line')
  const hue = rule(words.hue, [0, 359], value => draw({ hue: value }))
  hue.field.style.setProperty('--all', rainbow(80))

  const things = checks(words.things, Object.keys(THINGS), words.thing, value => draw({ things: toggled(thingsIn(themeNow()[0], now()).are, value) }))

  const reset = iconButton('rotate-ccw', words.asBefore, () => draw(detailsOf('')))
  const mix = iconButton('wand-sparkles', words.mix, () => draw({ mix: (now().mix % 998) + 1 }))
  const flip = iconButton('move-horizontal', words.flip, () => draw({ flip: !now().flip }))

  const hueLine = make('div', { className: 'set-mixer look-mixer' }, hue.line)

  let dressed = ''
  const show = () => {
    if (signal.aborted) return
    const [name, theme] = themeNow()
    const { kind, drawing: details } = lookNow()
    if (kind !== 'theme') return
    hint.hidden = !page.show(name, theme, details)
    // The small ones only change with the colours.
    const look = `${prefs.getStringPref(THEME, '')} ${details.hue}`
    for (const card of cards) {
      const isChosen = card.dataset.value === (details.scene ?? 'theme')
      card.ariaChecked = String(isChosen)
      card.tabIndex = isChosen ? 0 : -1
      if (look !== dressed) paint(card.firstElementChild, drawingsOf(name, theme, { ...detailsOf(''), hue: details.hue, scene: card.dataset.value === 'theme' ? null : card.dataset.value }))
    }
    dressed = look
    for (const [name, one] of Object.entries(rules)) one.show(details[name])
    colour.show(details.hue === null ? 'theme' : 'own')
    hueLine.hidden = details.hue === null
    hue.show(details.hue ?? 30, false)
    const { are, could } = thingsIn(name, details)
    things.show(are, could)
    reset.hidden = JSON.stringify(details) === JSON.stringify(detailsOf(''))
  }
  watch([...LOOKS, THEME], show, signal)
  show()
  return {
    // It stays in sight while somebody goes on to the rules.
    head: make('div', {}, page.element, hint),
    rest: [
      part(words.scenes, gallery),
      make('span', { className: 'set-actions look-actions' }, mix, flip, reset),
      make('div', { className: 'set-mixer look-mixer' }, ...Object.values(rules).map(({ line }) => line)),
      colour.element,
      hueLine,
      part(words.things, things.element),
    ],
  }
}

/* ---- Photographs */

/** An address for a photograph of the album that lasts as long as this part of the window. */
async function addressOf(album, id, signal) {
  const address = URL.createObjectURL(await File.createFromFileName(album.pathOf(id)))
  signal.addEventListener('abort', () => URL.revokeObjectURL(address), { once: true })
  return address
}

function whileShown(signal, show) {
  const hear = () => signal.aborted || show().catch(console.error)
  Services.obs.addObserver(hear, OTHER_PHOTO)
  signal.addEventListener('abort', () => Services.obs.removeObserver(hear, OTHER_PHOTO), { once: true })
  watch(LOOKS, hear, signal)
  hear()
}

/** When the next one comes, how much of it shows, and how far it is blurred. */
function photoRules(signal) {
  const photo = photos => set({ photos })
  const every = listRow(
    make('span', { className: 'look-name' }, words.every),
    () => TIMES.map(value => ({ value: String(value), title: words.time[value] })),
    value => photo({ every: value === 'page' ? value : Number(value) }),
    { label: words.every },
  )
  every.element.classList.add('look-line')
  const rules = Object.entries(PHOTO_MEASURES).map(([name, measures]) => [name, rule(words.photo[name], measures, value => photo({ [name]: value }))])
  const show = () => {
    const { photos } = lookNow()
    every.show(String(photos.every))
    for (const [name, one] of rules) one.show(photos[name])
  }
  watch(LOOKS, show, signal)
  show()
  return [every.element, make('div', { className: 'set-mixer look-mixer' }, ...rules.map(([, { line }]) => line))]
}

function netPart(signal) {
  const { net } = lazy.albums
  const image = make('img', { alt: '' })
  const [title, maker] = [make('strong'), make('span', { className: 'set-hint' })]
  const [before, next, refuse] = [
    pictureButton('chevron-left', words.before, () => net.step(-1)),
    pictureButton('chevron-right', words.next, () => net.step(1).then(fetchMore)),
    pictureButton('eye-off', words.refuse, () => net.current().then(one => one && net.remove(one.id)).then(fetchMore)),
  ]
  const state = make('p', { className: 'look-state', role: 'status' })
  const again = wordButton(words.again, () => {
    net.tryAgain()
    fetchMore()
  })
  const now = make('div', { className: 'look-now' }, make('span', { className: 'look-photo' }, image), make('div', {}, title, maker, make('span', { className: 'set-actions' }, before, next, refuse), state, again))
  const topics = checks(words.topics, TOPICS, words.topic, async value => {
    const wanted = toggled(lookNow().photos.topics, value)
    // Without any there would be nothing to show.
    if (!wanted.length) return
    await set({ photos: { topics: TOPICS.filter(one => wanted.includes(one)) } })
    await net.newTopics()
    fetchMore()
  })
  let shown = null
  whileShown(signal, async () => {
    topics.show(lookNow().photos.topics)
    const [one, all] = [await net.current({ shown }), await net.all()]
    if (signal.aborted) return
    const isOther = (one?.id ?? null) !== shown
    shown = one?.id ?? null
    image.hidden = !one
    title.textContent = one?.title ?? ''
    maker.textContent = one ? `${one.maker}  ·  ${one.licence}  ·  Wikimedia Commons` : ''
    before.hidden = next.hidden = all.length < 2
    refuse.hidden = !one
    state.textContent = net.isBusy ? words.busy : net.hasFailed ? words.failed : ''
    state.hidden = !state.textContent
    again.hidden = !net.hasFailed || net.isBusy
    if (one && isOther) image.src = await addressOf(net, one.id, signal)
  })
  fetchMore()
  return { rest: [now, part(words.topics, topics.element), ...photoRules(signal), make('p', { className: 'look-note' }, words.source)] }
}

function ownPart(signal) {
  const { own } = lazy.albums
  const grid = make('div', { className: 'look-album', role: 'list' })
  const add = iconButton('image-plus', words.add, async () => {
    try {
      await choosePictures(() => {
        add.disabled = true
        add.lastChild.textContent = words.adding
      })
    } finally {
      add.disabled = false
      add.lastChild.textContent = words.add
    }
  })
  const there = new Map()
  whileShown(signal, async () => {
    const [now, all] = [await own.current({ shown: null }), await own.all()]
    if (signal.aborted) return
    for (const [id, element] of there) {
      if (all.some(one => one.id === id)) continue
      element.remove()
      there.delete(id)
    }
    for (const { id, name = '' } of all) {
      if (!there.has(id)) {
        const image = make('img', { alt: '', loading: 'lazy' })
        const element = make(
          'div',
          { className: 'look-photo', role: 'listitem' },
          make('button', { type: 'button', title: words.show(name), 'aria-label': words.show(name), on: { click: () => own.show(id) } }, image),
          pictureButton('x', words.remove(name), async () => {
            await own.remove(id)
            // Without any of their own the drawing comes back.
            if (!(await own.all()).length) set({ kind: 'theme' })
          }),
        )
        there.set(id, element)
        addressOf(own, id, signal).then(address => (image.src = address), console.error)
      }
      there.get(id).toggleAttribute('chosen', id === now?.id)
    }
    grid.replaceChildren(...all.map(({ id }) => there.get(id)))
  })
  return { rest: [grid, make('span', { className: 'set-actions look-actions' }, add), make('p', { className: 'look-note' }, words.ownNote), ...photoRules(signal)] }
}

/* ---- The window */

const PARTS = { theme: drawingPart, net: netPart, own: ownPart, none: () => ({ rest: [make('p', { className: 'look-note' }, words.nothing)] }) }

function fillBackdrop(win) {
  const { signal } = win.closed
  const row = kindRow(null)
  const [top, place] = [make('div', { className: 'look-top' }, row.element), make('div', { className: 'look-parts' })]
  let kind = null
  let shown = new AbortController()
  signal.addEventListener('abort', () => shown.abort())
  const show = () => {
    row.show(lookNow().kind)
    if (lookNow().kind === kind) return
    ;({ kind } = lookNow())
    shown.abort()
    shown = new AbortController()
    const { head, rest } = PARTS[kind](shown.signal)
    top.replaceChildren(row.element, ...(head ? [head] : []))
    place.replaceChildren(...rest)
    place.scrollTop = 0
  }
  win.body.classList.add('look-body')
  win.body.append(top, place)
  watch(LOOKS, show, signal)
  show()
}

const backdrop = {
  id: 'backdrop',
  title: words.title,
  icon: 'wallpaper',
  size: { width: 760, height: 760 },
  place: inTheMiddle,
  isSimple: true,
  fill: fillBackdrop,
}

export const openBackdrop = () => openWindow(backdrop)
