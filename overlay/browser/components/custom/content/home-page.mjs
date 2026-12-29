/* The home page: hello, one field, the places of this person, and where they stopped last time. All it
 * knows it hears from the window. Its field is only drawn, the window lays the real box over it. */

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

const PLACES = 8
const language = navigator.language.startsWith('el') ? 'el' : 'en'
const text = WORDS[language]
const root = document.documentElement
const byId = id => document.getElementById(id)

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
  const [, hello] = greetings.findLast(([hour]) => now.getHours() >= hour) ?? greetings.at(-1)
  document.title = isPrivate ? text.privateTitle : text.title
  byId('greeting').textContent = isPrivate ? text.privateGreeting : hello
  byId('today').textContent = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
  byId('clock').textContent = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
  setTimeout(tick, 60_000 - (now % 60_000))
}
tick()

/* ---- The field */

const field = byId('field')
const tellField = () => {
  const { left, top, width } = field.getBoundingClientRect()
  say('field', top >= 0 ? { left, top, width } : null)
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

let dragged = null
function place({ address, name, ...look }) {
  const element = make('li', { className: 'place' })
  const link = make('a', { href: address, title: address }, badge(look, element), make('span', { className: 'name' }, name))
  const remove = make('button', { type: 'button', className: 'remove', title: text.remove, 'aria-label': `${text.remove}: ${name}`, on: { click: () => say('without', address) } }, icon('x'))
  element.append(link, remove)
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

const places = list =>
  make(
    'section',
    {},
    heading(text.places),
    make('ul', { className: 'places' }, ...list.map(place), list.length < PLACES ? make('li', { className: 'hint' }, icon('star'), make('span', { className: 'name' }, text.more)) : null),
  )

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

document.addEventListener('home:hear', ({ detail }) => {
  const told = JSON.parse(detail)
  root.toggleAttribute('easy', told.easy)
  if (told.isPrivate) {
    isPrivate = true
    root.setAttribute('private', '')
    tick()
    byId('below').replaceChildren(promises())
    return
  }
  document.querySelector('main > header').hidden = !told.hasClock
  const lists = []
  if (told.last.length || told.canRestore) lists.push(last(told.last, told.canRestore))
  if (told.phone.length) lists.push(phone(told.phone))
  else if (told.lacksPhone) lists.push(noPhone())
  byId('below').replaceChildren(...[told.places && places(told.places), ...(lists.length > 1 ? [make('div', { className: 'two' }, ...lists)] : lists)].filter(Boolean))
})
// Whoever comes back to it sees how things are now, but no other photograph just for that.
document.addEventListener('visibilitychange', () => document.hidden || say('ready', Boolean(photo)))
say('ready', false)
