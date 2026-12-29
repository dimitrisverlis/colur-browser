/* What stands on the home page, and where: lines below each other, each with one part or with several beside each other. It is described as the window
 * is (layout.mjs), with the page as one more edge, so both are arranged in the same way (arrange.mjs). This knows neither pages nor settings, so that
 * it can be tried without them (tests/home-arrange.test.mjs).
 *
 * { edges: { home: [['home:hello', 'home:clock'], ['home:field']] }, ways: { 'home:places': { across: 5 } }, wide: 'narrow', stands: 'middle' }
 *
 * Any folder of favourites can stand there too, as `home:kept:` with the name that it has in the window (kept-part.mjs). */

import { HOME, put, readWays, takeOut, whereIs } from './layout.mjs'

/** As it is for everybody at first. */
const USUAL = [['home:hello', 'home:clock'], ['home:field'], ['home:places'], ['home:last', 'home:phone']]
export const PARTS = USUAL.flat()
export const KEPT = 'home:kept:'
/** What somebody can say about the whole page. The first one is as it is for everybody. */
export const WIDE = ['usual', 'narrow', 'wide', 'full']
export const STANDS = ['top', 'middle']

/** More of them have no room beside each other, and nobody needs more of them altogether. */
const MOST_BESIDE = 4
const MOST = 40

const isPart = id => PARTS.includes(id) || /^home:kept:[\w-]{4,40}$/.test(id)
export const kindOf = id => (id.startsWith(KEPT) ? 'kept' : id.slice(HOME.length + 1))
export const partsOf = layout => layout.edges[HOME].flat()

/* ---- What somebody can say about each part. The first one of each is as it is for everybody. */

const MANY = [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 30, 40]
const PLACES = { as: ['tiles', 'rows'], across: [4, 2, 3, 5, 6, 7, 8] }
export const CAN_BE = {
  hello: { at: ['start', 'middle', 'end'], day: [true, false] },
  clock: { at: ['start', 'middle', 'end'], size: ['usual', 'large'] },
  field: {},
  places: { ...PLACES, many: [8, ...MANY.filter(one => one !== 8)] },
  // As many as there is room for, as long as nobody says it.
  last: { many: [0, ...MANY.filter(one => one <= 20)] },
  phone: { many: [0, ...MANY.filter(one => one <= 20)] },
  kept: { ...PLACES, many: [12, ...MANY.filter(one => one !== 12)] },
}

/** What holds for a part: what somebody has said, and for the rest what is usual. `said` are the names of what they have said. */
export function wayOf(layout, id) {
  const way = layout.ways?.[id] ?? {}
  const can = Object.entries(CAN_BE[kindOf(id)] ?? {})
  const said = can.filter(([name, values]) => values.includes(way[name])).map(([name]) => name)
  return { ...Object.fromEntries(can.map(([name, [first]]) => [name, said.includes(name) ? way[name] : first])), said }
}

/* ---- */

/** Without what makes no sense: names that nobody can have written, a part that stands there twice, lines without anything or with too much. */
function tidy({ edges, ways, wide, stands }) {
  const seen = new Set()
  const lines = edges[HOME].map(line => line.filter(id => typeof id === 'string' && isPart(id) && !seen.has(id) && seen.add(id)))
  const cut = lines.flatMap(line => Array.from({ length: Math.ceil(line.length / MOST_BESIDE) }, (_, at) => line.slice(at * MOST_BESIDE, (at + 1) * MOST_BESIDE)))
  const said = Object.entries(ways ?? {}).filter(([id]) => isPart(id))
  return {
    edges: { [HOME]: cut },
    ...(said.length && { ways: Object.fromEntries(said) }),
    ...(WIDE.indexOf(wide) > 0 && { wide }),
    ...(STANDS.indexOf(stands) > 0 && { stands }),
  }
}

/** The usual page, as long as somebody wants these parts of it. */
export const usualHome = (wants = () => true) => tidy({ edges: { [HOME]: USUAL.map(line => line.filter(wants)) } })

export const putHome = (layout, id, place) => put(layout, id, { ...place, edge: HOME }, tidy)
export const takeOutHome = (layout, id) => takeOut(layout, id, tidy)
export const sayHome = (layout, what) => tidy({ ...layout, ...what })

/** Where a part goes of which nobody has said it: to where it is for everybody, as long as something is still there that says where that is, or else
 * to the end. */
export function roomOnHome(layout, id) {
  const line = USUAL.find(one => one.includes(id))
  const rows = layout.edges[HOME]
  if (!line) return { row: rows.length, at: 0, isNew: true }
  // The one beside it stands there alone.
  const mate = line.find(one => one !== id)
  const beside = mate ? whereIs(layout, mate) : null
  if (beside && rows[beside.row].length === 1) return { row: beside.row, at: line.indexOf(id) > line.indexOf(mate) ? 1 : 0, isNew: false }
  const after = PARTS.slice(PARTS.indexOf(line.at(-1)) + 1)
  const row = rows.findIndex(one => one.some(part => after.includes(part)))
  return { row: row < 0 ? rows.length : row, at: 0, isNew: true }
}

/** Without the favourites, which belong to somebody (arrange-file.mjs). */
export function forAll({ edges, ways, ...others }) {
  const isTheirs = id => id.startsWith(KEPT)
  return tidy({ ...others, edges: { [HOME]: edges[HOME].map(line => line.filter(id => !isTheirs(id))) }, ways: Object.fromEntries(Object.entries(ways ?? {}).filter(([id]) => !isTheirs(id))) })
}

/** What somebody has written down, or null when it is no description of a home page. */
export function readHome(text) {
  let found
  try {
    found = JSON.parse(text)
  } catch {
    return null
  }
  const lines = found?.edges?.[HOME]
  if (!Array.isArray(lines) || lines.flat().length > MOST) return null
  return tidy({ edges: { [HOME]: lines.filter(Array.isArray) }, ways: readWays(found.ways), wide: found.wide, stands: found.stands })
}
export const writeHome = layout => JSON.stringify(layout)
