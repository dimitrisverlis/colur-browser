/* The home page while somebody arranges their window (arrange.mjs): where its parts are just now, what there is to say about each of them, and its side of
 * the drawer. The page itself only says where everything on it is, and is told how to look (home.mjs). It has no right to change anything. */

import { words } from './arrange-words.mjs'
import { around, isThere, within } from './edges.mjs'
import { arrangeHome, homeBoxes, showHome } from './home.mjs'
import { CAN_BE, KEPT, kindOf, partsOf, STANDS, wayOf, WIDE } from './home-layout.mjs'
import { homeChoices } from './home-parts.mjs'
import { HOME } from './layout.mjs'
import { make } from './make.mjs'
import { about, stepsRow } from './setting-rows.mjs'

export const isOfHome = id => id.startsWith(`${HOME}:`)

/** The page as one more edge of the window, measured like the others (edges.mjs), or nothing while it is not in front. */
export function measureHome(layout) {
  const found = homeBoxes()
  if (!found) return []
  const { selectedBrowser: browser } = gBrowser
  const { fullZoom: zoom } = browser
  const page = browser.getBoundingClientRect()
  const rectOf = ({ left, top, width, height }) => within({ left: page.left + left * zoom, top: page.top + top * zoom, right: page.left + (left + width) * zoom, bottom: page.top + (top + height) * zoom }, page)
  const rect = rectOf(found.all)
  const lines = layout.edges[HOME].flatMap((ids, row) => {
    // What has nothing in it, or lies further down, has no place that somebody could see.
    const parts = ids.flatMap((id, at) => (found.parts[id] ? [{ id, at, rect: rectOf(found.parts[id]) }] : [])).filter(one => isThere(one.rect))
    if (!parts.length) return []
    const { top, bottom } = around(parts.map(one => one.rect))
    return [{ row, rect: { left: rect.left, right: rect.right, top, bottom }, parts }]
  })
  return [{ edge: HOME, rect, lines }]
}

/** What somebody can choose from: everything that does not stand on the page. `folders` are the favourites that could (kept-part.mjs). */
export function choicesFor(layout, folders) {
  const there = partsOf(layout)
  return [...homeChoices(), ...folders.map(({ name, title, picture }) => ({ id: KEPT + name, group: HOME, picture, title }))].filter(({ id }) => !there.includes(id))
}

const { home: said } = words
const PICTURES = { across: 'columns-2', many: 'list' }
const upwards = values => values.toSorted((a, b) => a - b)

/** What there is to say about one of its parts. `set(name, value)` keeps it. */
export function homeRows(layout, id, { pickRow, hasRow }, set) {
  const way = wayOf(layout, id)
  const can = CAN_BE[kindOf(id)] ?? {}
  return Object.entries(can)
    // In lines with names there is no choice of how many beside each other.
    .filter(([name]) => name !== 'across' || way.as === 'tiles')
    .map(([name, values]) => {
      if (typeof values[0] === 'boolean') return hasRow(['calendar', said[name]], way[name], value => set(name, value))
      if (typeof values[0] === 'string') return pickRow(said[name], way[name], value => set(name, value))
      const { element, show } = stepsRow(
        about(PICTURES[name], said[name]),
        upwards(values),
        value => {
          set(name, value)
          show(value)
        },
        value => (value ? String(value) : said.asMany),
      )
      show(way[name])
      return element
    })
}

/** What there is to say about the whole page. `keep({ wide })` keeps it. */
export const pageRows = (layout, { pickRow }, keep) => [
  pickRow(said.wide, layout.wide ?? WIDE[0], value => keep({ wide: value })),
  pickRow(said.stands, layout.stands ?? STANDS[0], value => keep({ stands: value })),
]

/** Brings the page to the front, and lets it say where everything on it is. `room` is what the drawer covers at its foot. */
export function beginHome(room, hear) {
  showHome()
  arrangeHome({ room, hear })
}
export const endHome = () => arrangeHome(null)

export const homeHint = () => make('p', { className: 'set-hint' }, said.about)
