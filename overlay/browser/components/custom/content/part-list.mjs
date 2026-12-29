/* What there is to choose from when somebody arranges their window: every part with its picture and its name, and a button for each thing that the
 * browser can do (commands.mjs). arrange.mjs shows them, and a description of the window names them (layout.mjs). */

import { words } from './arrange-words.mjs'
import { openKept, pictureOf, whereOf, words as kept } from './favourites.mjs'
import { followFeatures, has } from './features.mjs'
import { KEPT } from './home-layout.mjs'
import { homeChoices } from './home-parts.mjs'
import { foldersToChoose, PLACES, titleOf } from './kept-part.mjs'
import { make, pictureButton, siteOf } from './make.mjs'
import { addMaker, addPart } from './parts.mjs'
import { language, text } from './texts.mjs'

const { parts: names } = words

/** Those that the window has anyway: [group, picture, name]. */
const USUAL = {
  menu: ['browser', 'menu', text.menu],
  search: ['browser', 'search', text.search],
  pages: ['browser', 'layers', text.pages],
  windows: ['browser', 'app-window', names.windows],
  new: ['browser', 'plus', names.newPage],
  downloads: ['browser', 'download', text.downloads],
  history: ['browser', 'history', text.history],
  bookmarks: ['browser', 'star', text.bookmarks],
  favourites: ['kept', 'bookmark', kept.bar],
  settings: ['browser', 'settings', text.settings],
  fold: ['browser', 'chevrons-left', text.foldRail],
  controls: ['browser', 'square', names.controls],
  clock: ['browser', 'clock', names.clock],
  back: ['page', 'arrow-left', text.click.back],
  forward: ['page', 'arrow-right', text.click.forward],
  reload: ['page', 'rotate-cw', text.reload],
  address: ['page', 'globe', names.address],
  star: ['page', 'star', text.keepPage],
  shape: ['page', 'picture-in-picture-2', text.shape],
  here: ['page', 'sliders-horizontal', text.here],
  leave: ['page', 'log-out', text.work.leave],
  reading: ['page', 'book-open', text.work.reading],
  addons: ['addons', 'puzzle', text.addons],
  forget: ['browser', 'trash-2', names.forget],
}

/** These can be there as often as somebody wants. */
const FILLERS = {
  space: ['apart', 'move-horizontal', names.space],
  gap: ['apart', 'square-dashed', names.gap],
  line: ['apart', 'minus', names.line],
}

/** Parts that belong to one of the browser's features. */
const PART_OF = { shape: 'windows', reading: 'reading' }

/** What is a part already, under the same name or another one. */
const HAVE = ['downloads', 'history', 'bookmarks', 'settings', 'addons', 'reading', 'whole', 'leave', 'arrange']

let commands = []

const entry = (id, [group, picture, title]) => ({ id, group, picture, title })

/** Everything that can stand somewhere, in the order in which it is shown: { id, group, picture, title }. An extension brings a picture of its own as
 * `image`. */
export const allChoices = () => [
  ...Object.entries(USUAL).filter(([id]) => has(PART_OF[id])).map(([id, about]) => entry(id, about)),
  ...Object.entries(PLACES).map(([name, { icon }]) => entry(`kept:${name}`, ['kept', icon, titleOf(name)])),
  ...foldersToChoose().map(({ name, title }) => entry(`kept:${name}`, ['kept', 'folder', title])),
  ...commands.filter(({ of }) => has(of)).map(({ id, icon, title, note }) => ({ id: `do:${id}`, group: note ? 'page' : 'browser', picture: icon, title })),
  ...Object.entries(FILLERS).map(([id, about]) => entry(id, about)),
]

/** What a part is called. `way` is what somebody has said about it (layout.mjs). */
export function choiceOf(id, way = {}) {
  const kind = id.split(':')[0]
  if (kind === 'addon') {
    const policy = WebExtensionPolicy.getByID(id.slice(6))
    return { id, group: 'addons', picture: 'puzzle', title: policy?.name ?? id.slice(6), image: policy?.extension.getPreferredIcon(32) }
  }
  if (kind === 'page') return { id, group: 'page', picture: 'globe', title: way.name || siteOf(way.address ?? ''), image: pictureOf(way.address) }
  const folder = kind === 'kept' ? id.slice(5) : id.startsWith(KEPT) ? id.slice(KEPT.length) : null
  if (folder) return { id, group: 'kept', picture: PLACES[folder]?.icon ?? 'folder', title: titleOf(folder) }
  if (kind === 'home') return homeChoices().find(one => one.id === id) ?? { id, group: 'home', picture: 'square', title: id }
  return allChoices().find(one => one.id === (Object.hasOwn(FILLERS, kind) ? kind : id)) ?? { id, group: 'browser', picture: 'square', title: id }
}

/* ---- Those that are made here */

/** What makes no sense for the page in front is dim. */
const live = new Map()
function look() {
  for (const [button, can] of live) button.disabled = !can()
}

const word = title => make('span', { className: 'page-word' }, title)

function commandButton(id) {
  const { icon, title, press, can, of } = commands.find(one => one.id === id) ?? {}
  if (!press) return null
  if (of) PART_OF[`do:${id}`] = of
  const button = pictureButton(icon, title, () => press(), { className: 'glass-control do-button' })
  button.append(word(title))
  if (can) live.set(button, can)
  look()
  button.toggleAttribute('off', !has(of))
  return button
}

/** A page of somebody's own, one press away. */
function pageButton(_id, { address = '', name } = {}) {
  if (!/^(https?|file):/.test(address)) return null
  const title = name || siteOf(address)
  const open = event => (event.type === 'auxclick' && event.button !== 1 ? null : openKept({ address }, whereOf(event)))
  const picture = make('img', { src: pictureOf(address), alt: '', width: 18, height: 18 })
  return make('button', { type: 'button', className: 'glass-control page-link', title, 'aria-label': title, on: { click: open, auxclick: open } }, picture, word(title))
}

const time = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' })

function clock() {
  const element = make('span', { className: 'part-clock' })
  const tick = () => {
    const now = new Date()
    element.textContent = time.format(now)
    element.title = day.format(now)
    setTimeout(tick, 60_000 - (now % 60_000))
  }
  tick()
  return element
}

/** `all` are the things that the browser can do. */
export function buildPartList({ all, newPage }) {
  commands = all.filter(({ id }) => id && !HAVE.includes(id))
  addMaker('do', commandButton)
  addMaker('page', pageButton)
  addPart('new', pictureButton('plus', text.newPage, newPage, { className: 'glass-control tool' }))
  addPart('clock', clock())

  const mark = () => {
    for (const [id, of] of Object.entries(PART_OF)) document.querySelector(`[data-part="${id}"]`)?.toggleAttribute('off', !has(of))
    document.documentElement.toggleAttribute('no-windows', !has('windows'))
  }
  mark()
  followFeatures(mark)

  gBrowser.tabContainer.addEventListener('TabSelect', look)
  gBrowser.addProgressListener({
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: look,
    onStateChange: look,
  })
}
