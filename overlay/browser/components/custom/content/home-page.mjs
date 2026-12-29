/* The home page: hello, one field, the places of this person, and where they stopped last time, each where they want it. All it knows it hears from
 * the window (home.mjs). Its field is only drawn, the window lays the real box over it. */

const WORDS = {
  el: {
    title: 'Αρχική',
    greetings: [
      [5, 'Καλημέρα'],
      [12, 'Καλησπέρα'],
    ],
    question: 'Τι θέλετε να βρείτε;',
    places: 'Τα μέρη σας',
    remove: 'Να μη φαίνεται εδώ',
    more: 'Πατήστε το αστέρι σε μια σελίδα και θα τη βρίσκετε εδώ',
    last: 'Εκεί που σταματήσατε',
    restore: 'Άνοιγμα όλων όσα είχατε ανοιχτά',
    phone: 'Από το κινητό σας',
    elsewhere: 'Από άλλη συσκευή',
    all: 'Όλα',
    noPhone: 'Δεν ήρθε τίποτα από εκεί ακόμη.',
    needs: 'Δείτε τι χρειάζεται',
    justNow: 'μόλις τώρα',
    whole: count => `Όλα (${count})`,
    fewer: 'Λιγότερα',
    back: 'Πίσω',
    waits: 'Θα φαίνονται εδώ μόλις υπάρξουν.',
    photo: { before: 'Προηγούμενη φωτογραφία', next: 'Επόμενη φωτογραφία', refuse: 'Να μη φαίνεται ξανά', change: 'Αλλαγή εικόνας' },
    privateTitle: 'Ιδιωτικό παράθυρο',
    privateGreeting: 'Εδώ δεν κρατάμε ιστορικό',
    private: [
      ['circle-check', 'Ξεχνιούνται όταν κλείσει', ['Οι σελίδες που ανοίξατε', 'Όσα αναζητήσατε', 'Οι συνδέσεις σας σε σελίδες']],
      ['download', 'Μένουν στον υπολογιστή', ['Τα αρχεία που κατεβάσατε', 'Οι σελίδες που βάλατε στα αγαπημένα']],
      ['eye', 'Μπορούν ακόμα να σας δουν', ['Οι σελίδες που ανοίγετε', 'Η εταιρεία του διαδικτύου σας', 'Η δουλειά ή το σχολείο, αν είναι δικό τους το δίκτυο']],
    ],
  },
  en: {
    title: 'Home',
    greetings: [
      [5, 'Good morning'],
      [12, 'Good afternoon'],
      [18, 'Good evening'],
    ],
    question: 'What are you looking for?',
    places: 'Your places',
    remove: 'Do not show this here',
    more: 'Press the star on a page and you will find it here',
    last: 'Where you stopped',
    restore: 'Open everything you had open',
    phone: 'From your phone',
    elsewhere: 'From another device',
    all: 'All of it',
    noPhone: 'Nothing has come from there yet.',
    needs: 'See what is needed',
    justNow: 'just now',
    whole: count => `All (${count})`,
    fewer: 'Fewer',
    back: 'Back',
    waits: 'They will be here as soon as there are any.',
    photo: { before: 'The photograph before', next: 'Next photograph', refuse: 'Do not show this one again', change: 'Change the picture' },
    privateTitle: 'Private window',
    privateGreeting: 'No history is kept here',
    private: [
      ['circle-check', 'Forgotten when it closes', ['The pages you opened', 'What you searched for', 'Where you were signed in']],
      ['download', 'Stays on the computer', ['The files you downloaded', 'The pages you made favourites']],
      ['eye', 'Can still see you', ['The pages you open', 'Your internet company', 'Your work or school, if the network is theirs']],
    ],
  },
}

/** Whoever keeps fewer places than this reads how to keep one. */
const FEW = 8
const language = navigator.language.startsWith('el') ? 'el' : 'en'
const text = WORDS[language]
const root = document.documentElement
const byId = id => document.getElementById(id)
const main = document.querySelector('main')
const header = main.querySelector('header')
/** Somebody can take these out of the page, and then the document does not find them any more. */
const [hello, greeting, today, clock, field] = ['hello', 'greeting', 'today', 'clock', 'field'].map(byId)

const say = (name, data = null) => document.dispatchEvent(new CustomEvent('home:say', { detail: JSON.stringify({ name, data }), bubbles: true }))

function make(tag, { className, on = {}, ...attributes } = {}, ...children) {
  const element = document.createElement(tag)
  if (className) element.className = className
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  for (const [name, listener] of Object.entries(on)) element.addEventListener(name, listener)
  element.append(...children.filter(Boolean))
  return element
}

const setIcon = (element, name) => element.style.setProperty('--icon', `url("${import.meta.resolve(`./icons/${name}.svg`)}")`)

function icon(name) {
  const element = make('span', { className: 'icon', 'aria-hidden': 'true' })
  setIcon(element, name)
  return element
}

/* ---- What never changes, and the clock */

root.lang = language
byId('question').textContent = text.question
document.querySelector('kbd').textContent = navigator.platform.startsWith('Mac') ? '⌘K' : 'Ctrl K'
for (const element of document.querySelectorAll('.icon')) setIcon(element, element.dataset.icon)

// In a private window nothing is behind it, and that has to be so from the first moment on.
let isPrivate = location.href.startsWith('about:privatebrowsing')
root.toggleAttribute('private', isPrivate)
function tick() {
  const now = new Date()
  const { greetings } = text
  const [, words] = greetings.findLast(([hour]) => now.getHours() >= hour) ?? greetings.at(-1)
  document.title = isPrivate ? text.privateTitle : text.title
  greeting.textContent = isPrivate ? text.privateGreeting : words
  today.textContent = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
  clock.textContent = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
  setTimeout(tick, 60_000 - (now % 60_000))
}
tick()

/* ---- The field */

const tellField = () => {
  const { left, top, width } = field.getBoundingClientRect()
  // It can lie further up than somebody sees, or not be there at all.
  say('field', width && top >= 0 ? { left, top, width } : null)
}
new ResizeObserver(tellField).observe(field)
window.addEventListener('resize', tellField)
document.addEventListener('scroll', tellField, { passive: true })

field.addEventListener('click', () => say('ask', ''))
// Whoever starts to type means the field, wherever they clicked before.
document.addEventListener('keydown', event => {
  const { key, ctrlKey, altKey, metaKey } = event
  if ([...key].length !== 1 || key === ' ' || ctrlKey || altKey || metaKey) return
  event.preventDefault()
  say('ask', key)
})

/* ---- The places */

/** The colour that stands out in a picture, or nothing for black and white ones. */
async function colourOf(image) {
  const size = 16
  const canvas = new OffscreenCanvas(size, size)
  const pen = canvas.getContext('2d')
  pen.drawImage(image, 0, 0, size, size)
  const { data } = pen.getImageData(0, 0, size, size)
  const sum = [0, 0, 0]
  let weight = 0
  for (let at = 0; at < data.length; at += 4) {
    const rgb = data.subarray(at, at + 3)
    // Strong colours count most. White, grey and empty corners hardly at all.
    const strength = ((Math.max(...rgb) - Math.min(...rgb)) / 255) ** 2 * (data[at + 3] / 255)
    rgb.forEach((value, index) => (sum[index] += value * strength))
    weight += strength
  }
  return weight > 2 ? `rgb(${sum.map(value => Math.round(value / weight)).join(' ')})` : null
}

function badge({ icon: name, image, colour }, element) {
  if (name) {
    element.style.setProperty('--colour', colour)
    return make('span', { className: 'badge' }, icon(name))
  }
  if (!image) return make('span', { className: 'badge' }, icon('globe'))
  const picture = make('img', { src: image, alt: '' })
  picture.decode().then(
    async () => {
      // A small picture would only look blurred if it were made larger.
      picture.toggleAttribute('small', picture.naturalWidth < 32)
      const found = await colourOf(picture)
      if (found) element.style.setProperty('--colour', found)
    },
    () => picture.replaceWith(icon('globe')),
  )
  return make('span', { className: 'badge' }, picture)
}

/** One of many, as a picture with its name below it. */
function tile({ address, name, ...look }) {
  const element = make('li', { className: 'place' })
  element.append(make('a', { href: address, title: address }, badge(look, element), make('span', { className: 'name' }, name)))
  return element
}

let dragged = null
function place(one) {
  const { address, name } = one
  const element = tile(one)
  const remove = make('button', { type: 'button', className: 'remove', title: text.remove, 'aria-label': `${text.remove}: ${name}`, on: { click: () => say('without', address) } }, icon('x'))
  element.append(remove)
  element.dataset.address = address
  element.addEventListener('dragstart', () => {
    dragged = element
    setTimeout(() => element.setAttribute('dragged', ''))
  })
  element.addEventListener('dragover', event => {
    if (!dragged) return
    event.preventDefault()
    if (dragged === element) return
    const all = [...element.parentElement.children]
    element[all.indexOf(dragged) < all.indexOf(element) ? 'after' : 'before'](dragged)
  })
  element.addEventListener('drop', event => {
    if (!dragged) return
    event.preventDefault()
    say('order', [...element.parentElement.querySelectorAll('.place')].map(({ dataset }) => dataset.address))
  })
  element.addEventListener('dragend', () => {
    dragged?.removeAttribute('dragged')
    dragged = null
  })
  return element
}

const heading = (words, more) => make('header', {}, make('h2', {}, words), more)

/** A list of tiles, or of lines with names. An uneven last row is filled up, so that no line ends in nothing. */
function tiles(items, id) {
  const { as, across, said } = shape.ways[id]
  // Beside something else there is less room.
  const { length: beside } = shape.rows.find(line => line.includes(id))
  const wide = as === 'rows' ? (beside > 1 ? 1 : 2) : said.includes('across') ? across : Math.max(2, Math.round(across / beside))
  const list = make('ul', { className: 'places', 'data-as': as }, ...items)
  const { length: count } = list.children
  const fill = many => many - ((count - 1) % many)
  for (const [name, value] of Object.entries({ across: wide, rest: fill(wide), 'rest-narrow': fill(as === 'rows' ? 1 : 2) })) list.style.setProperty(`--${name}`, value)
  return list
}

const places = (list, id) => {
  const hint = list.length < Math.min(FEW, shape.ways[id].many) ? make('li', { className: 'hint' }, icon('star'), make('span', { className: 'name' }, text.more)) : null
  return make('section', {}, heading(text.places), tiles([...list.map(place), hint], id))
}

/* ---- A folder of favourites. The folders in it open in its place. */

/** Where somebody is in each of them, as the numbers of the folders that they went through, and which ones show all they have. */
const inside = new Map()
const whole = new Set()

function kept({ title, items }, id) {
  const way = inside.get(id) ?? []
  const names = [title]
  let now = items
  for (const at of way) {
    const next = now[at]
    // Meanwhile it can have changed.
    if (!next?.items) break
    names.push(next.name)
    now = next.items
  }
  const here = way.slice(0, names.length - 1)
  const go = (...to) => {
    inside.set(id, to)
    whole.delete(id)
    show(id, '.back, .places > li > :first-child')
  }
  const folder = ({ name }, at) => {
    const element = make('li', { className: 'place' })
    element.append(make('button', { type: 'button', title: name, on: { click: () => go(...here, at) } }, make('span', { className: 'badge' }, icon('folder')), make('span', { className: 'name' }, name)))
    return element
  }
  const { many } = shape.ways[id]
  const isWhole = whole.has(id)
  const more =
    now.length > many
      ? wordButton(isWhole ? 'chevron-up' : 'chevron-down', isWhole ? text.fewer : text.whole(now.length), () => {
          whole[isWhole ? 'delete' : 'add'](id)
          show(id, '.restore')
        })
      : null
  const head = heading(names.at(-1), more)
  if (names.length > 1) head.prepend(make('button', { type: 'button', className: 'back', title: text.back, 'aria-label': text.back, on: { click: () => go(...here.slice(0, -1)) } }, icon('arrow-left')))
  return make('section', {}, head, now.length ? tiles((isWhole ? now : now.slice(0, many)).map((one, at) => (one.items ? folder(one, at) : tile(one))), id) : make('p', { className: 'nothing' }, text.waits))
}

/* ---- Where this person stopped */

const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
function ago(when) {
  const minutes = Math.round((Date.now() - when) / 60_000)
  if (minutes < 2) return text.justNow
  if (minutes < 60) return relative.format(-minutes, 'minute')
  const midnight = new Date().setHours(0, 0, 0, 0)
  if (when >= midnight) return relative.format(-Math.round(minutes / 60), 'hour')
  return relative.format(-Math.ceil((midnight - when) / 86_400_000), 'day')
}

function lastPage({ address, name, site, when, ...look }) {
  const element = make('li')
  element.append(
    make(
      'a',
      { href: address, title: name },
      badge(look, element),
      make('span', { className: 'words' }, make('span', { className: 'name' }, name), make('span', { className: 'note' }, `${site}  ·  ${ago(when)}`)),
    ),
  )
  return element
}

const wordButton = (picture, words, press) => make('button', { type: 'button', className: 'restore', title: words, on: { click: press } }, icon(picture), make('span', {}, words))

const last = (list, canRestore) =>
  make(
    'section',
    {},
    heading(text.last, canRestore ? wordButton('history', text.restore, () => say('restore')) : null),
    list.length ? make('ul', { className: 'last' }, ...list.map(lastPage)) : null,
  )

/** What this person did last on the phone, or on another device. */
const phone = list =>
  make(
    'section',
    {},
    heading(list.some(({ kind }) => ['phone', 'tablet'].includes(kind)) ? text.phone : text.elsewhere, wordButton('smartphone', text.all, () => say('phone'))),
    make('ul', { className: 'last' }, ...list.map(lastPage)),
  )

/** They want its pages, but none came. */
const noPhone = () =>
  make(
    'section',
    { className: 'no-phone' },
    heading(text.phone, wordButton('smartphone', text.needs, () => say('phone'))),
    make('p', {}, text.noPhone, make('button', { type: 'button', className: 'remove', title: text.remove, 'aria-label': text.remove, on: { click: () => say('enough') } }, icon('x'))),
  )

/* ---- A private window says what it hides and what it does not */

const promises = () =>
  make(
    'section',
    { className: 'promises' },
    ...text.private.map(([picture, title, lines]) =>
      make('div', {}, icon(picture), make('h2', {}, title), make('ul', {}, ...lines.map(line => make('li', {}, line)))),
    ),
  )

/* ---- The photograph behind it (home-pictures.sys.mjs), and the corner that says what it shows and leads to the next one */

const behind = byId('behind')
/** So long the next one takes to appear (home.css). */
const APPEARS = 800
let photo = null

const leave = layers => {
  for (const layer of layers) {
    layer.remove()
    URL.revokeObjectURL(layer.dataset.address)
  }
}
document.addEventListener('home:picture', async ({ detail: address }) => {
  // It appears as a whole.
  const image = new Image()
  image.src = address
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(address)
    return
  }
  const before = [...behind.children]
  const layer = make('div')
  layer.dataset.address = address
  layer.style.backgroundImage = `url("${address}")`
  behind.append(layer)
  setTimeout(() => leave(before), APPEARS)
})

function corner(one) {
  const { photo: words } = text
  const button = (picture, label, press) => make('button', { type: 'button', title: label, 'aria-label': label, on: { click: press } }, icon(picture))
  const link = (address, name) => (address ? make('a', { href: address, target: '_blank', rel: 'noopener noreferrer' }, name) : name)
  const parts = [button('palette', words.change, () => say('look'))]
  if (one?.isMany) parts.unshift(button('chevron-left', words.before, () => say('step', -1)), button('chevron-right', words.next, () => say('step', 1)))
  if (one?.page) {
    parts.splice(-1, 0, button('eye-off', words.refuse, () => say('refuse', one.id)))
    parts.unshift(make('span', { className: 'about' }, make('strong', { title: one.title }, link(one.page, one.title)), make('span', {}, `${one.maker}  ·  `, link(one.licenceAddress, one.licence))))
  }
  byId('corner').toggleAttribute('photo', Boolean(one))
  byId('corner').replaceChildren(...parts)
}

document.addEventListener('home:photo', ({ detail }) => {
  const told = JSON.parse(detail)
  const before = photo
  photo = told
  root.toggleAttribute('bare', !told)
  behind.style.setProperty('--much', (told?.much ?? 100) / 100)
  behind.style.setProperty('--blur', `${told?.blur ?? 0}px`)
  behind.toggleAttribute('blurred', Boolean(told?.blur))
  // Whoever has the keyboard on one of these buttons keeps it there.
  const at = [...byId('corner').querySelectorAll('button')].indexOf(document.activeElement)
  corner(told)
  if (at >= 0) byId('corner').querySelectorAll('button')[at]?.focus()
  if (!told) leave([...behind.children])
  else if (told.id !== before?.id) say('picture', told.id)
})

/* ---- Where everything stands. Each part is one element, which stays the same one wherever it goes. */

const fixed = { 'home:hello': hello, 'home:clock': clock, 'home:field': field }
/** As this page is written (home.html), and as most people have it. */
let shape = { rows: [['home:hello', 'home:clock'], ['home:field'], ['home:places'], ['home:last', 'home:phone']], ways: {}, wide: 'usual', stands: 'top' }
/** What there is to show, once the window has said it. */
let told = null
/** Somebody moves the parts just now, so each of them has to be there. */
const isArranged = () => root.hasAttribute('arranged')

const MAKERS = {
  places: id => told.places && places(told.places, id),
  last: () => (told.last.length || told.canRestore ? last(told.last, told.canRestore) : null),
  phone: () => (told.phone.length ? phone(told.phone) : told.lacksPhone ? noPhone() : null),
  kept: id => told.folders[id.slice('home:kept:'.length)] && kept(told.folders[id.slice('home:kept:'.length)], id),
}
const waits = name => make('section', {}, heading(text[name] ?? ''), make('p', { className: 'nothing' }, text.waits))

const sections = new Map()
function partOf(id) {
  if (!fixed[id] && !told) return null
  const name = id.split(':')[1]
  if (!fixed[id] && !sections.has(id)) sections.set(id, MAKERS[name](id) || null)
  const element = fixed[id] ?? sections.get(id) ?? (isArranged() ? waits(name) : null)
  if (element) element.dataset.part = id
  return element
}

/** Puts these there in this order. Whatever stands at its place already is left alone, or it would lose the keyboard. */
function lay(parent, children) {
  const wanted = new Set(children)
  for (const one of [...parent.children]) if (!wanted.has(one)) one.remove()
  children.forEach((one, at) => parent.children[at] === one || parent.insertBefore(one, parent.children[at] ?? null))
}

const isWords = one => one === hello || one === clock
const lines = new Map()
/** The line with these in it, the same one each time. */
function lineOf(kind, key) {
  if (!lines.has(key)) lines.set(key, kind === 'header' ? make('header') : make('div', { className: 'two' }))
  return lines.get(key)
}

function draw() {
  let isUsed = false
  const rows = shape.rows.flatMap(ids => {
    const some = ids.map(partOf).filter(Boolean)
    if (!some.length) return []
    const isHeader = some.every(isWords)
    if (some.length === 1 && !isHeader) return some
    const line = isHeader && !isUsed ? header : lineOf(isHeader ? 'header' : 'div', ids.join())
    if (isHeader) isUsed = true
    else line.style.setProperty('--across', some.length)
    lay(line, some)
    return [line]
  })
  header.hidden = !isUsed
  lay(main, isUsed ? rows : [header, ...rows])
  main.toggleAttribute('bare', !rows.length)
  tellField()
  tellBoxes()
}

/** Somebody wants to see something else in one of the parts. What they have pressed is gone then, so the keyboard goes to `next` in it. */
function show(id, next) {
  sections.delete(id)
  draw()
  sections.get(id)?.querySelector(next)?.focus()
}

let said = ''
document.addEventListener('home:shape', ({ detail }) => {
  // Whoever comes back to the page mostly finds it as it was.
  if (detail === said) return
  said = detail
  shape = JSON.parse(detail)
  main.dataset.wide = shape.wide
  root.dataset.stands = shape.stands
  for (const id of ['home:hello', 'home:clock']) fixed[id].dataset.at = shape.ways[id]?.said.includes('at') ? shape.ways[id].at : ''
  today.hidden = shape.ways['home:hello']?.day === false
  clock.dataset.size = shape.ways['home:clock']?.size ?? 'usual'
  sections.clear()
  draw()
  root.setAttribute('laid', '')
})

document.addEventListener('home:hear', ({ detail }) => {
  told = JSON.parse(detail)
  root.toggleAttribute('easy', told.easy)
  if (told.isPrivate) {
    isPrivate = true
    root.setAttribute('private', '')
    tick()
    lay(main, [header, field, promises()])
    tellField()
    return
  }
  sections.clear()
  draw()
})

/* ---- Somebody arranges the page (arrange-home.mjs). The window draws a frame around each part, and only has to know where they are. */

function tellBoxes() {
  if (!isArranged()) return
  const boxOf = element => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return { left, top, width, height }
  }
  const parts = [...main.querySelectorAll('[data-part]')].map(one => [one.dataset.part, boxOf(one)])
  say('boxes', { all: boxOf(main), parts: Object.fromEntries(parts) })
}
// Something above the field can become higher later.
new ResizeObserver(() => (tellField(), tellBoxes())).observe(main)
window.addEventListener('resize', tellBoxes)
document.addEventListener('scroll', tellBoxes, { passive: true })

document.addEventListener('home:arrange', ({ detail }) => {
  const { isOn, room } = JSON.parse(detail)
  root.toggleAttribute('arranged', isOn)
  root.style.setProperty('--room', `${room}px`)
  draw()
})
document.addEventListener('home:scroll', ({ detail }) => window.scrollBy(0, JSON.parse(detail)))

// Whoever comes back to it sees how things are now, but no other photograph just for that.
document.addEventListener('visibilitychange', () => document.hidden || say('ready', Boolean(photo)))
say('ready', false)
