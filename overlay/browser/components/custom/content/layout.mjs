/* Where everything in the window stands. One description says it: for each edge of the window the lines with the parts that stand there, by their
 * names (parts.mjs). Somebody has one that is ready, or one of their own. This knows neither windows nor settings, so that it can be tried without
 * them (tests/layout.test.mjs). edges.mjs puts the window together by it.
 *
 * { edges: { left: [['menu'], ['pages']], bar: [['back', 'address']] }, sizes: { right: 240 }, hides: ['left'], ways: { address: { shows: 'site' } } }
 *
 * Nothing here changes what it gets. Whoever wants a change gets a new description. */

/** At the left and at the right parts stand in lines below each other. Everywhere else there is only one line. The bar is the one right above the
 * page, `top` lies above that and is as wide as the window, and `float` lies over the page. */
export const EDGES = ['top', 'bar', 'left', 'right', 'bottom', 'float']
/** The home page is one more, with a description of its own (home-layout.mjs). Its parts can stand nowhere else, and nothing else can stand there. */
export const HOME = 'home'
export const isColumn = edge => edge === 'left' || edge === 'right' || edge === HOME

/** The list of open pages belongs to the engine, which can only keep it in these places. It is always somewhere. */
export const PAGES = 'pages'
export const PAGE_EDGES = ['left', 'right', 'top', 'bottom']
export const mayStand = (id, edge) => id.startsWith(`${HOME}:`) === (edge === HOME) && (id !== PAGES || PAGE_EDGES.includes(edge))

/** In a column these need the whole width, and as much height as there is in them. */
export const isBlock = id => id === PAGES || id === 'windows' || id === 'favourites' || id.startsWith('kept:')
/** Of these there can be as many as somebody wants. What stands behind the colon tells them apart. */
export const canRepeat = id => /^(space|gap|line):/.test(id)

const words = line => line.split(' ')

/* ---- Those that are ready */

const TOOLS = 'downloads history bookmarks settings'
/** Whoever gets frightened by a page needs the way out before their eyes, so Easy mode has it, and gives the place of «shape» for it. «forget»
 * is only there in a private window. */
const usualBar = isEasy => `back forward reload address reading star ${isEasy ? 'here leave' : 'shape here'} favourites forget addons`

/** As it was from the beginning. What stands around the pages goes with them. */
const USUAL = {
  left: isEasy => ({
    bar: [words(`${usualBar(isEasy)} controls`)],
    left: [['menu'], ['search'], [PAGES], ['windows'], words(`${TOOLS} space:1 fold`)],
  }),
  top: isEasy => ({
    top: [words(`menu ${PAGES} windows ${TOOLS} controls`)],
    bar: [words(usualBar(isEasy))],
  }),
}

/** A small window that a page has opened. Whatever somebody has made of their own window, here everybody sees whose page it is. The list of pages
 * is not shown there. */
const SMALL = isEasy => ({ bar: [words(`back forward reload address reading ${isEasy ? 'here leave' : 'here'} forget addons controls`)] })

/** Everything in one column, and the page reaches the top of the window. */
const SIDE = isEasy => ({
  left: [
    words('menu controls'),
    words(`back forward reload space:2 reading star ${isEasy ? 'here leave' : 'here'}`),
    ['address'],
    ['favourites'],
    ['kept:tiles'],
    ['kept:pins'],
    [PAGES],
    ['windows'],
    words(`${TOOLS} forget addons space:3 fold`),
  ],
})

/** One line for everything, and the pages in it. */
const LINE = isEasy => ({ top: [words(`menu back forward reload address reading star ${isEasy ? 'here leave' : 'here'} favourites ${PAGES} windows downloads settings forget addons controls`)] })

/** The names of those that are not the usual one. */
export const READY = {
  side: isEasy => ({ edges: SIDE(isEasy) }),
  line: isEasy => ({ edges: LINE(isEasy) }),
  // All of that is there once the mouse comes to the side.
  page: isEasy => ({ edges: SIDE(isEasy), hides: ['left'] }),
}

/* ---- Looking at one */

const copy = layout => ({ ...layout, edges: Object.fromEntries(Object.entries(layout.edges).map(([edge, lines]) => [edge, lines.map(line => [...line])])) })

export const partsAt = (layout, edge) => (layout.edges[edge] ?? []).flat()
export const allParts = layout => EDGES.flatMap(edge => partsAt(layout, edge))

/** Where a part stands: { edge, row, at }, or null. */
export function whereIs({ edges }, id) {
  for (const [edge, lines] of Object.entries(edges)) {
    for (const [row, line] of lines.entries()) if (line.includes(id)) return { edge, row, at: line.indexOf(id) }
  }
  return null
}

/** The edge that has the list of pages. */
export const pagesAt = layout => whereIs(layout, PAGES).edge

/* ---- Changing one */

/** Takes out what makes no sense: names that nobody can have written, a part that stands there twice, lines without anything. In a column whatever
 * needs a line for itself gets one. A list of pages that is nowhere comes back to the left. */
export function tidy(layout) {
  const seen = new Set()
  const edges = {}
  for (const edge of EDGES) {
    const lines = (layout.edges?.[edge] ?? []).map(line => line.filter(id => typeof id === 'string' && mayStand(id, edge) && !seen.has(id) && seen.add(id)))
    const all = isColumn(edge) ? lines.flatMap(apart) : [lines.flat()]
    const some = all.filter(line => line.length)
    if (some.length) edges[edge] = some
  }
  if (!seen.has(PAGES)) edges.left = [...(edges.left ?? []), [PAGES]]
  return { ...layout, edges }
}

/** A line of a column, cut wherever one of its parts needs a line for itself. */
function apart(line) {
  const lines = [[]]
  for (const id of line) {
    if (isBlock(id)) lines.push([id], [])
    else lines.at(-1).push(id)
  }
  return lines
}

/** Puts a part into a line, before the one that stands `at` that place there, or with `isNew` into a line of its own before this one. It is taken
 * away from where it stood. The place is meant as somebody sees it, with the part still where it was. `tidyUp` knows what makes sense there. */
export function put(layout, id, { edge, row = 0, at = 0, isNew = false }, tidyUp = tidy) {
  if (!mayStand(id, edge)) return layout
  const next = copy(layout)
  // A hole stays there until the end, so that the numbers still mean what they meant.
  for (const line of Object.values(next.edges).flat()) if (line.includes(id)) line[line.indexOf(id)] = null
  const lines = (next.edges[edge] ??= [])
  if (isColumn(edge) && (isNew || !lines[row])) lines.splice(row, 0, [id])
  else if (lines[0]) lines[isColumn(edge) ? row : 0].splice(at, 0, id)
  else lines.push([id])
  return tidyUp(next)
}

/** Without this part. The list of pages stays. */
export function takeOut(layout, id, tidyUp = tidy) {
  if (id === PAGES) return layout
  const next = copy(layout)
  for (const lines of Object.values(next.edges)) for (const line of lines) if (line.includes(id)) line.splice(line.indexOf(id), 1)
  return tidyUp(next)
}

/** Where something goes of which nobody has said it: into the bar, behind everything that belongs to the page. Without a bar it goes to the pages,
 * favourites above them and everything else below. A folder of favourites always goes there when the pages stand in a column. */
export function roomFor(layout, id) {
  /** The extensions and the buttons of the window keep the end of a line. Where these stand at its beginning nothing goes before them. */
  const behind = line => [line.indexOf('addons'), line.indexOf('controls') || -1, line.length].find(at => at >= 0)
  const bar = partsAt(layout, 'bar')
  const { edge, row } = whereIs(layout, PAGES)
  if (bar.length && !(id.startsWith('kept:') && isColumn(edge))) return { edge: 'bar', row: 0, at: behind(bar), isNew: false }
  if (!isColumn(edge)) return { edge, row: 0, at: behind(partsAt(layout, edge)), isNew: false }
  return { edge, row: isBlock(id) ? row : layout.edges[edge].length, at: 0, isNew: true }
}

/** A name that is still free, for one of those of which there can be many. */
export function nextOf(layout, kind) {
  const taken = new Set(allParts(layout))
  for (let number = 1; ; number++) if (!taken.has(`${kind}:${number}`)) return `${kind}:${number}`
}

/* ---- The pages can go to another edge without anybody having touched the rest: with the setting for that, or with the list for the empty room. */

/** These say something only in a column. */
const ONLY_IN_COLUMN = id => id === 'search' || id === 'fold' || canRepeat(id)

/** Parts of a line as the lines of a column. Those with words or a field have one for themselves, and buttons share theirs. */
function inRows(ids) {
  const isWide = id => ['menu', 'search', 'address'].includes(id) || isBlock(id)
  const rows = []
  for (const id of ids) {
    if (rows.length && !isWide(id) && !isWide(rows.at(-1)[0])) rows.at(-1).push(id)
    else rows.push([id])
  }
  return rows
}

/** What stood around the pages goes with them. The way back is the description that was there before, so nothing gets lost on the way. */
export function withPagesAt(layout, place) {
  const now = pagesAt(layout)
  if (now === place) return layout
  const { edges } = layout
  if (isColumn(now) === isColumn(place)) {
    // Whatever stood on the other side takes its size along.
    const turn = edge => ({ [now]: place, [place]: now })[edge] ?? edge
    const { sizes, hides } = layout
    const turned = { ...(sizes && { sizes: Object.fromEntries(Object.entries(sizes).map(([edge, size]) => [turn(edge), size])) }), ...(hides && { hides: hides.map(turn) }) }
    return tidy({ ...layout, ...turned, edges: { ...edges, [place]: edges[now], [now]: edges[place] } })
  }
  if (isColumn(now)) {
    const along = partsAt(layout, now).filter(id => !ONLY_IN_COLUMN(id))
    // The upper one of two bars has the buttons of the window.
    const hasButtons = place === 'top' && partsAt(layout, 'bar').includes('controls')
    const line = [...along, ...partsAt(layout, place)].filter(id => !hasButtons || id !== 'controls')
    const others = hasButtons ? { bar: [partsAt(layout, 'bar').filter(id => id !== 'controls')] } : {}
    return tidy({ ...layout, edges: { ...edges, [now]: [], ...others, [place]: [[...line, ...(hasButtons ? ['controls'] : [])]] } })
  }
  const line = partsAt(layout, now)
  const at = line.indexOf(PAGES)
  const hasButtons = line.at(-1) === 'controls'
  const after = line.slice(at + 1).filter(id => !hasButtons || id !== 'controls')
  const column = [...inRows(line.slice(0, at)), [PAGES], after]
  const bar = hasButtons ? { bar: [[...partsAt(layout, 'bar'), 'controls']] } : {}
  return tidy({ ...layout, edges: { ...edges, [now]: [], ...bar, [place]: [...column, ...(edges[place] ?? [])] } })
}

/* ---- As words in a setting */

/** Longer names, and more of them, come from nobody. */
const MOST_LETTERS = 200
const MOST_PARTS = 200
/** Somebody's own page can have a long address (arrange.mjs). */
export const LONGEST = 2000
/** Lower or narrower than this an edge says nothing to anybody, and larger than that it leaves nothing for the page. */
const SIZES = { left: [44, 420], right: [44, 420], top: [38, 140], bar: [40, 140], bottom: [38, 140] }
const isSize = ([edge, size]) => Object.hasOwn(SIZES, edge) && Number.isFinite(size) && size >= SIZES[edge][0] && size <= SIZES[edge][1]
const isName = id => typeof id === 'string' && id.length <= MOST_LETTERS && /^[a-z]+(:.+)?$/i.test(id)
const isPlain = value => ['string', 'number', 'boolean'].includes(typeof value) && String(value).length <= LONGEST
const plainOnly = object => Object.fromEntries(Object.entries(Object(object)).filter(([name, value]) => /^[a-z]+$/i.test(name) && isPlain(value)))

/** What somebody has said about each part, without whatever makes no sense. */
export const readWays = ways =>
  Object.fromEntries(
    Object.entries(Object(ways))
      .filter(([id]) => isName(id))
      .slice(0, MOST_PARTS)
      .map(([id, way]) => [id, plainOnly(way)])
      .filter(([, way]) => Object.keys(way).length),
  )

/** What somebody has written down, or null when it is no description. Whatever in it makes no sense is left out. */
export function read(text) {
  let found
  try {
    found = JSON.parse(text)
  } catch {
    return null
  }
  if (!found || typeof found.edges !== 'object' || !found.edges) return null
  const lines = edge => (Array.isArray(found.edges[edge]) ? found.edges[edge] : []).filter(Array.isArray).map(line => line.filter(isName))
  const edges = Object.fromEntries(EDGES.map(edge => [edge, lines(edge)]))
  if (Object.values(edges).flat(2).length > MOST_PARTS) return null
  const sizes = Object.fromEntries(Object.entries(Object(found.sizes)).filter(isSize))
  const hides = (Array.isArray(found.hides) ? found.hides : []).filter(edge => EDGES.includes(edge))
  const ways = readWays(found.ways)
  const some = object => Object.keys(object).length > 0
  return tidy({ edges, ...(some(sizes) && { sizes }), ...(hides.length && { hides }), ...(some(ways) && { ways }) })
}

export const write = layout => JSON.stringify(layout)

/** On a Mac the buttons of the window stand in its upper left corner, whatever a description says, and on Linux when the system has them there. So they
 * go to the beginning of the line that is there. Beside them in a column nobody could read the address, so there it keeps a line for itself. An edge that
 * waits for the mouse would take them along: one that stays is better, and `isOnly` is when all of them wait. A small window only shows its bar. */
export function inCorner(layout, { isOnly = false, isSmall = false } = {}) {
  const rest = takeOut(layout, 'controls')
  const some = (isSmall ? ['bar'] : ['top', 'left', 'bar']).filter(edge => partsAt(rest, edge).length)
  const edge = some.find(one => !isOnly && !rest.hides?.includes(one)) ?? some[0]
  return edge ? put(rest, 'controls', { edge, isNew: isColumn(edge) && rest.edges[edge][0].some(id => isBlock(id) || id === 'address') }) : rest
}

/** The description by which the window is put together. `chosen` is what stands in the setting: nothing for the usual one, the name of one that is
 * ready, or a description. `place` is the edge where the engine has the pages now. Of those above and below the page it knows only one, and which
 * one that is stands in the description. */
export const layoutFor = ({ buttonsLeft = false, ...how }) => (buttonsLeft ? inCorner(anywhere(how), how) : anywhere(how))

function anywhere({ chosen = '', place = 'left', isEasy = false, isSmall = false }) {
  if (isSmall) return withPagesAt(tidy({ edges: SMALL(isEasy) }), isColumn(place) ? place : 'left')
  const own = chosen.startsWith('{') ? read(chosen) : null
  if (own) return withPagesAt(own, place === 'top' && pagesAt(own) === 'bottom' ? 'bottom' : place)
  if (Object.hasOwn(READY, chosen)) return withPagesAt(tidy(READY[chosen](isEasy)), place)
  const isLine = !isColumn(place)
  return withPagesAt(tidy({ edges: USUAL[isLine ? 'top' : 'left'](isEasy) }), place)
}
