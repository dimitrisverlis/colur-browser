/* Somebody arranges their own window. Every part of it gets a frame, and can be dragged to wherever they want it, or moved with the arrows. Whatever
 * does not stand in the window waits in a drawer that lies over the page. Each change counts at once, in every window, and can be taken back. The home
 * page is one more place for that, with parts of its own (arrange-home.mjs).
 *
 * Meanwhile the window itself takes no press: a cover lies over its edges, with a button in the place of each part. */

import { hasButton, isPinned, setPinned } from './addons.mjs'
import { words } from './arrange-words.mjs'
import { openArrangement, saveArrangement, words as fileWords } from './arrange-file.mjs'
import { beginHome, choicesFor, endHome, homeHint, homeRows, isOfHome, measureHome, pageRows as homePageRows } from './arrange-home.mjs'
import { arrangeCard } from './arrange-row.mjs'
import { ARRANGED, AT_LEFT, AT_SIDE, LAYOUT, layoutNow, measure, showAllEdges, withExtensions } from './edges.mjs'
import { BAR } from './favourites.mjs'
import { area } from './floating.mjs'
import { between } from './geometry.mjs'
import { homeBoxes, scrollHome } from './home.mjs'
import { putHome, roomOnHome, sayHome, takeOutHome } from './home-layout.mjs'
import { HOME_PREFS, homeNow, keepHome } from './home-parts.mjs'
import { folders, foldersForHome, wayOf as wayOfKept, words as keptWords } from './kept-part.mjs'
import { besideFrom, beyond, landing, stepFrom } from './landing.mjs'
import { allParts, canRepeat, HOME, isColumn, LONGEST, nextOf, PAGES, pagesAt, partsAt, put, roomFor, takeOut, whereIs } from './layout.mjs'
import { icon, make, pictureButton, wordButton } from './make.mjs'
import { allChoices, choiceOf } from './part-list.mjs'
import { partOf } from './parts.mjs'
import { closePopup, togglePopup } from './popup.mjs'
import { WIDTH } from './rail.mjs'
import { canArrange, canArrangeHome, forgetKept, keepAs, keepOwn, KEPT, NAMED, OWN } from './setting-arrange.mjs'
import { prefs } from './setting-kinds.mjs'
import { SETTINGS, settingWords } from './setting-list.mjs'
import { about, choiceRow, settingRow, stepsRow, switchRow, watch } from './setting-rows.mjs'
import { uriOf } from './uri.mjs'
import { closeWindow, openWindow } from './windows.mjs'
import { matches } from './words.mjs'

const ID = 'arranging'
const root = document.documentElement
const byId = id => document.getElementById(id)

/** A mouse that has moved less than this only wanted to press. */
const STILL = 5
/** How large the drawer is. */
const SIZE = { width: 860, height: 440 }
/** So high is the drawer over the home page, of which somebody wants to see as much as they can. */
const LOW = 292
/** The page in front, as something that can stand in the window. */
const THIS_PAGE = 'page'
/** So wide or so high an edge can be, in steps for the keyboard. In a column with the pages there has to be room for their names. */
const SIZES = {
  pages: [200, 220, 240, 260, 280, 300, 330, 360, 390, 420],
  column: [44, 57, 80, 120, 160, 200, 240, 280, 320, 360, 420],
  bar: [40, 44, 48, 52, 56, 60, 68, 76],
  line: [38, 41, 44, 48, 52, 56, 60, 68],
}

/** The window as it is now, with every button that can be dragged under its own name. */
const now = () => withExtensions(layoutNow())

/* ---- Everything that a change can touch. Whatever is taken back is taken back as a whole. */

/** Settings that stand in the drawer too: how everything looks. */
const SHAPE = ['theme', 'density', 'corners', 'pageGap', 'windowLetters', 'glass', 'glassCover']
const SHAPED = SHAPE.flatMap(id => SETTINGS[id].prefs)
const TOUCHED = [LAYOUT, OWN, KEPT, AT_SIDE, AT_LEFT, BAR, WIDTH, ...SHAPED, ...HOME_PREFS]
/** Those of somebody's own extensions that have a button in this window. */
const extensions = () => WebExtensionPolicy.getActiveExtensions().filter(one => one.canAccessWindow(window) && !one.extension.rootURI.schemeIs('resource') && hasButton(one))

const note = () => ({ settings: TOUCHED.map(name => [name, prefs.isSet(name) ? prefs.get(name) : null]), pinned: extensions().filter(isPinned).map(({ id }) => id).sort() })

function putBack({ settings, pinned }) {
  for (const one of extensions()) if (isPinned(one) !== pinned.includes(one.id)) setPinned(one, !isPinned(one))
  for (const [name, value] of settings) {
    if (value === null) prefs.reset(name)
    else prefs.set(name, value)
  }
}

/* ---- */

function fill(win, first) {
  const { signal } = win.closed
  const frames = make('div', { className: 'arrange-frames' })
  const mark = make('div', { id: 'arrange-mark', hidden: true })
  const cover = make('div', { id: 'arrange-cover', className: 'own', tooltip: 'aHTMLTooltip' }, frames, mark)
  // Those of the home page lie below the drawer, as the page itself does.
  const homeFrames = make('div', { className: 'arrange-frames' })
  const veil = make('div', { id: 'arrange-veil', className: 'own', tooltip: 'aHTMLTooltip' }, homeFrames)
  const told = make('p', { className: 'arrange-told', role: 'status' })
  const [undone, done] = [[], []]
  const atFirst = note()
  let layout = now()
  let home = homeNow()
  let edges = []
  /** The home page is in front, with frames of its own. */
  let isAtHome = false

  /** The description in which a part stands, and how it is changed. */
  const layoutOf = id => (isOfHome(id) ? home : layout)
  const putPart = (id, place) => (isOfHome(id) ? keepHome(putHome(home, id, place)) : keepOwn(put(layout, id, place)))
  /** Somebody has something in their hand. Until they let go nothing here is drawn anew. */
  let isHeld = false

  const tell = said => {
    told.textContent = said
    told.animate([{ opacity: 0.2 }, {}], 200)
  }

  const drawn = new Map()
  /** Whoever goes through something with the keyboard would lose their place in it, so it is only drawn anew when it has changed. */
  function drawChanged(place, what, make) {
    const said = JSON.stringify(what)
    if (drawn.get(place) === said) return
    drawn.set(place, said)
    const { value, choice } = place.contains(document.activeElement) ? document.activeElement.dataset : {}
    place.replaceChildren(...make())
    if (value ?? choice) place.querySelector(`[data-value="${CSS.escape(value ?? '')}"], [data-choice="${CSS.escape(choice ?? '')}"]`)?.focus()
  }

  /* ---- Changes */

  /** What moves to its new place just now. */
  let gliding = []

  /** How everything was before somebody touched one of the settings here, and whether we are changing something ourselves. */
  let last = atFirst
  let isOurs = false

  /** Does something with the window, and remembers how it was. */
  function change(work) {
    const before = note()
    const places = new Map([...document.querySelectorAll('[data-edge] .line > *'), ...frames.children].map(one => [one, one.getBoundingClientRect()]))
    isOurs = true
    work()
    isOurs = false
    done.push(before)
    undone.length = 0
    refresh()
    glide(places)
  }

  /** Everybody sees where something went. */
  function glide(places) {
    if (matchMedia('(prefers-reduced-motion)').matches) return
    for (const [one, from] of places) {
      if (!one.isConnected) continue
      const to = one.getBoundingClientRect()
      const [x, y] = [from.left - to.left, from.top - to.top]
      if (from.width && to.width && (x || y)) gliding.push(one.animate([{ translate: `${x}px ${y}px` }, {}], { duration: 160, easing: 'cubic-bezier(0.2, 0.85, 0.4, 1)' }))
    }
  }

  function step(from, to) {
    if (!from.length) return
    to.push(note())
    isOurs = true
    putBack(from.pop())
    isOurs = false
    refresh()
  }
  const undo = () => step(done, undone)
  const redo = () => step(undone, done)

  const nameOf = id => choiceOf(id, layout.ways?.[id]).title

  /** Says where it is now, for whoever does not see it. */
  function tellPlace(id) {
    const { edge } = whereIs(layoutOf(id), id) ?? {}
    // The home page only says a moment later where everything is.
    const seen = edge ? partsAt(layoutOf(id), edge).filter(one => isOfHome(one) || isSeen(one)) : []
    if (seen.includes(id)) tell(words.isAt(nameOf(id), words.edges[edge], seen.indexOf(id) + 1, seen.length))
  }

  /** Puts something there, wherever it was before. Gives back the name that it has there. */
  function putTo(id, place) {
    if (isOfHome(id)) {
      change(() => putPart(id, place))
      tellPlace(id)
      return id
    }
    let to = id
    let next = layout
    if (id === THIS_PAGE) {
      // No other one has ever had this name, also none that somebody takes back later.
      to = `page:${Date.now().toString(36)}`
      const { selectedBrowser: browser, selectedTab: tab } = gBrowser
      next = { ...layout, ways: { ...layout.ways, [to]: { address: uriOf(browser).spec, name: tab.label.slice(0, 60) } } }
    } else if (canRepeat(`${id}:`)) to = nextOf(layout, id)
    change(() => {
      if (to === 'favourites') prefs.set(BAR, true)
      const extension = to.startsWith('addon:') && extensions().find(one => `addon:${one.id}` === to)
      if (extension && !isPinned(extension)) setPinned(extension, true)
      keepOwn(put(next, to, place))
    })
    tellPlace(to)
    return to
  }

  function away(id) {
    if (id === PAGES) {
      tell(words.stays)
      return
    }
    const name = nameOf(id)
    if (isOfHome(id)) {
      change(() => keepHome(takeOutHome(home, id)))
      tell(words.isOut(name))
      return
    }
    change(() => {
      if (id === 'favourites') prefs.set(BAR, false)
      const extension = extensions().find(one => `addon:${one.id}` === id)
      if (extension) setPinned(extension, false)
      const { [id]: _way, ...ways } = layout.ways ?? {}
      keepOwn(takeOut({ ...layout, ways: id.startsWith('page:') ? ways : layout.ways }, id))
    })
    tell(id === 'menu' ? `${words.isOut(name)}. ${words.menuIsOut}` : words.isOut(name))
  }

  function setWay(id, way) {
    const { ways } = layoutOf(id)
    const said = { ways: { ...ways, [id]: { ...ways?.[id], ...way } } }
    change(() => (isOfHome(id) ? keepHome(sayHome(home, said)) : keepOwn({ ...layout, ...said })))
  }

  /* ---- How wide and how high the edges are. The column with the pages has a setting of its own for that (rail.mjs). */

  const hasPages = edge => edge === pagesAt(layout)
  const sizesOf = edge => (isColumn(edge) ? (hasPages(edge) ? SIZES.pages : SIZES.column) : edge === 'bar' ? SIZES.bar : SIZES.line)
  /** The name under which the styles know it. */
  const lengthOf = edge => (edge === 'bar' ? '--look-bar-height' : isColumn(edge) && hasPages(edge) ? '--rail-width' : `--${edge}-own`)
  const isFolded = edge => isColumn(edge) && hasPages(edge) && root.hasAttribute('narrow')
  /** `null` for the size that it had at first. */
  function setSize(edge, size) {
    change(() => {
      if (isColumn(edge) && hasPages(edge)) {
        if (size) prefs.set(WIDTH, size)
        else prefs.reset(WIDTH)
        return
      }
      const { [edge]: _size, ...sizes } = layout.sizes ?? {}
      keepOwn({ ...layout, sizes: size ? { ...sizes, [edge]: size } : sizes })
    })
  }

  /** Whoever drags the inner side of an edge sees at once how it will be. */
  function stretch(event, { edge, rect }) {
    if (event.button) return
    const { pointerId, currentTarget: handle, clientX: fromX, clientY: fromY } = event
    const listen = new AbortController()
    const how = { signal: listen.signal }
    const [least, most] = [sizesOf(edge)[0], sizesOf(edge).at(-1)]
    const before = isColumn(edge) ? rect.right - rect.left : rect.bottom - rect.top
    const way = edge === 'right' || edge === 'bottom' ? -1 : 1
    let size = null
    isHeld = true
    handle.setPointerCapture(pointerId)
    handle.addEventListener('pointermove', ({ clientX, clientY }) => {
      size = Math.round(between(before + way * (isColumn(edge) ? clientX - fromX : clientY - fromY), least, most))
      root.style.setProperty(lengthOf(edge), `${size}px`)
      handle.setAttribute('style', lay(handleRect({ edge, rect: hostRect(edge) })))
    }, how)
    const stop = () => {
      listen.abort()
      isHeld = false
      if (size) setSize(edge, size)
    }
    for (const type of ['pointerup', 'pointercancel']) handle.addEventListener(type, stop, how)
  }
  const hostRect = edge => measure(layout).find(one => one.edge === edge).rect
  const handleRect = ({ edge, rect: { left, top, right, bottom } }) => {
    const wide = 5
    if (isColumn(edge)) return { top, bottom, left: (edge === 'left' ? right : left) - wide, right: (edge === 'left' ? right : left) + wide }
    return { left, right, top: (edge === 'bottom' ? top : bottom) - wide, bottom: (edge === 'bottom' ? top : bottom) + wide }
  }

  /* ---- What is in the window: a frame around each edge and each part */

  const isSeen = id => edges.some(({ lines }) => lines.some(({ parts }) => parts.some(one => one.id === id)))
  /** The line around the window takes a little room before everything in it. */
  let origin = { left: 0, top: 0 }
  const lay = ({ left, top, right, bottom }, from = origin) => `left: ${left - from.left}px; top: ${top - from.top}px; width: ${right - left}px; height: ${bottom - top}px`

  /** Those of which nobody can tell what they are by looking at them. */
  const needsName = id => id === PAGES || id === 'windows' || /^(space|gap):/.test(id)

  function partFrame({ id, rect }, known, from) {
    const { title, picture } = choiceOf(id, layout.ways?.[id])
    const frame =
      known ??
      make('button', {
        type: 'button',
        className: 'arrange-part',
        'aria-description': words.byKeys,
        dataset: { arrange: id },
        on: {
          pointerdown: event => pull(event, id),
          keydown: event => press(event, id),
          click: event => event.detail || openWays(event.currentTarget, id),
          contextmenu: event => (event.preventDefault(), openWays(event.currentTarget, id)),
        },
      })
    // The words on the home page have nothing around them.
    const more = isOfHome(id) ? 5 : 0
    frame.setAttribute('style', lay({ left: rect.left - more, top: rect.top - more, right: rect.right + more, bottom: rect.bottom + more }, from))
    frame.title = frame.ariaLabel = title
    if (needsName(id)) frame.replaceChildren(make('span', {}, icon(picture), rect.right - rect.left > 90 ? title : null))
    return frame
  }

  function edgeFrame({ edge, rect, lines }, known, from) {
    const frame =
      known ??
      make('button', {
        type: 'button',
        className: 'arrange-edge',
        dataset: { arrangeEdge: edge },
        on: { click: event => openEdge(event.currentTarget, edge), contextmenu: event => (event.preventDefault(), openEdge(event.currentTarget, edge)) },
      })
    frame.setAttribute('style', lay(rect, from))
    frame.title = frame.ariaLabel = words.edges[edge]
    frame.toggleAttribute('empty', !lines.length)
    frame.replaceChildren(...(lines.length ? [] : [make('span', {}, words.edges[edge])]))
    return frame
  }

  const sizeHandle = one => make('div', { className: 'arrange-size', style: lay(handleRect(one)), dataset: { of: one.edge }, on: { pointerdown: event => stretch(event, one), dblclick: () => setSize(one.edge, null) } })

  /** Puts a frame around these edges and everything in them. Those that are there already stay the same ones, so that whoever has the keyboard on one
   * keeps it there. */
  function drawInto(place, some) {
    const known = new Map([...place.children].map(frame => [frame.dataset.arrange ?? frame.dataset.arrangeEdge, frame]))
    const from = place.parentNode.getBoundingClientRect()
    const all = [
      ...some.map(one => edgeFrame(one, known.get(one.edge), from)),
      ...some.flatMap(({ lines }) => lines.flatMap(({ parts }) => parts.map(one => partFrame(one, known.get(one.id), from)))),
      ...some.filter(({ edge, lines }) => lines.length && edge !== 'float' && edge !== HOME && !isFolded(edge)).map(sizeHandle),
    ]
    const used = place.contains(document.activeElement) ? document.activeElement : null
    const isHere = new Set(all)
    for (const frame of [...place.children]) if (!isHere.has(frame)) frame.remove()
    let next = null
    for (const frame of all.toReversed()) {
      if (frame.parentNode !== place || frame.nextSibling !== next) place.insertBefore(frame, next)
      next = frame
    }
    if (used?.isConnected && used !== document.activeElement) used.focus()
  }

  function drawFrames() {
    origin = cover.getBoundingClientRect()
    const [ofWindow, ofHome] = [measure(layout), isAtHome ? measureHome(home) : []]
    edges = [...ofWindow, ...ofHome]
    drawInto(frames, ofWindow)
    drawInto(homeFrames, ofHome)
  }

  /** The part of the home page that is to have the keyboard, as soon as the page has said where it is. */
  let wanted = null
  const want = id => (wanted = { id, until: performance.now() + 1000 })

  /** The home page has said where everything on it is now. */
  function hearHome() {
    home = homeNow()
    if (isHeld) {
      edges = [...measure(layout), ...measureHome(home)]
      return
    }
    drawFrames()
    drawHome()
    if (!wanted) return
    if (performance.now() > wanted.until) {
      wanted = null
      return
    }
    const frame = frameOf(wanted.id)
    const { top } = win.frame.getBoundingClientRect()
    // Behind the drawer nobody sees it.
    if (frame && frame.getBoundingClientRect().top < top - 24) {
      frame.focus()
      wanted = null
    } else if (homeBoxes()?.parts[wanted.id]) scrollHome(homeBoxes().parts[wanted.id].top - 60)
  }

  /* ---- Dragging */

  const chipOf = ({ picture, title, image }) => [image ? make('img', { src: image, alt: '', width: 18, height: 18 }) : icon(picture), make('span', {}, title)]

  function pull(event, id, { isFromDrawer = false } = {}) {
    if (event.button) return
    const { pointerId, clientX: fromX, clientY: fromY, currentTarget: handle } = event
    const listen = new AbortController()
    const how = { signal: listen.signal }
    const wasOpen = handle.ariaExpanded === 'true'
    let ghost = null
    let place = null
    closePopup()
    isHeld = true
    handle.setPointerCapture(pointerId)

    const begin = () => {
      const chip = make('div', { id: 'arrange-ghost', className: 'own' }, ...chipOf(id === THIS_PAGE ? pageInFront() : choiceOf(id, layout.ways?.[id])))
      document.body.append(chip)
      handle.toggleAttribute('pulled', true)
      return chip
    }
    const follow = ({ clientX: x, clientY: y }) => {
      if (!ghost && Math.hypot(x - fromX, y - fromY) < STILL) return
      ghost ??= begin()
      ghost.style.translate = `${x}px ${y}px`
      const { left, top, right, bottom } = win.frame.getBoundingClientRect()
      const isOverDrawer = x >= left && x <= right && y >= top && y <= bottom
      place = isOverDrawer ? null : landing(edges, canRepeat(`${id}:`) ? `${id}:0` : id, x, y)
      show(place)
      ghost.toggleAttribute('out', !place && !isFromDrawer && id !== PAGES)
    }
    const show = found => {
      mark.hidden = !found
      if (found) mark.setAttribute('style', lay(found.mark))
      for (const place of [frames, homeFrames]) for (const frame of place.querySelectorAll('.arrange-edge')) frame.toggleAttribute('target', frame.dataset.arrangeEdge === found?.edge)
    }
    const end = isDone => {
      listen.abort()
      isHeld = false
      again()
      show(null)
      handle.removeAttribute('pulled')
      if (!ghost) {
        if (isDone && !isFromDrawer && !wasOpen) openWays(handle, id)
        return
      }
      ghost.remove()
      // Letting go is no press.
      handle.addEventListener('click', one => one.stopImmediatePropagation(), { capture: true, once: true, signal: AbortSignal.timeout(300) })
      if (!isDone) return
      if (place) putTo(id, place)
      else if (!isFromDrawer) away(id)
    }
    handle.addEventListener('pointermove', follow, how)
    handle.addEventListener('pointerup', () => end(true), how)
    handle.addEventListener('pointercancel', () => end(false), how)
    window.addEventListener('keydown', one => one.key === 'Escape' && (one.stopImmediatePropagation(), one.preventDefault(), end(false)), { ...how, capture: true })
  }

  /* ---- The same with the keyboard */

  const frameOf = id => [frames, homeFrames].map(place => place.querySelector(`[data-arrange="${CSS.escape(id ?? '')}"]`)).find(Boolean)

  function press(event, id) {
    const { key } = event
    const isArrow = key.startsWith('Arrow')
    if (!isArrow && key !== 'Delete' && key !== 'Backspace') return
    event.preventDefault()
    event.stopPropagation()
    if (!isArrow) {
      const all = [...event.currentTarget.parentNode.querySelectorAll('.arrange-part')]
      const { arrange: next } = (all[all.indexOf(event.currentTarget) + 1] ?? all.at(-2))?.dataset ?? {}
      away(id)
      ;(frameOf(id) ?? frameOf(next))?.focus()
      return
    }
    const from = whereIs(layoutOf(id), id)
    // The home page can be longer than what somebody sees of it.
    const isAny = isOfHome(id) ? one => Boolean(homeBoxes()?.parts[one]?.height) : isSeen
    const place = event.shiftKey ? besideFrom(layoutOf(id), id, from, key, isAny) : (stepFrom(layoutOf(id), from, key, isAny) ?? beyond(layoutOf(id), id, from, key))
    if (!place) return
    // One that stands there already keeps its name.
    change(() => putPart(id, place))
    if (isOfHome(id)) want(id)
    tellPlace(id)
  }

  /* ---- What somebody can say about one part, and about one edge */

  /** Those with words that wait for whoever wants them. In a column the menu and the search have theirs anyway. */
  function hasWords(id) {
    if (isOfHome(id)) return false
    if (id === 'menu' || id === 'search') return !isColumn(whereIs(layout, id).edge)
    return !id.startsWith('addon:') && Boolean(partOf(id)?.querySelector('.page-word, .rail-word, .toolbarbutton-text'))
  }

  /** One out of a few things that somebody can say, and something that can be there or not. */
  function pickRow({ title, options }, now, set) {
    const row = choiceRow(null, Object.entries(options).map(([value, called]) => ({ value, title: called })), value => {
      set(value)
      row.show(value)
    }, { label: title })
    row.element.prepend(make('strong', {}, title))
    row.show(now)
    return row.element
  }
  function turnRow([picture, ...said], now, set) {
    const { element, show } = switchRow(about(picture, ...said), set)
    show(now)
    return element
  }
  /** The same about a part. */
  const chooseRow = (id, name, said, now) => pickRow(said, now, value => setWay(id, { [name]: value }))
  const hasRow = (id, name, said, now, valueOf = value => value) => turnRow(said, now, value => setWay(id, { [name]: valueOf(value) }))

  /** What there is to say about favourites that stand in the window. */
  function keptRows(id) {
    const { as, titled, stays, named } = wayOfKept(id.slice(5))
    return [
      chooseRow(id, 'as', keptWords.as, as),
      as === 'tiles' && hasRow(id, 'named', ['scan-text', words.withNames], named),
      isColumn(whereIs(layout, id)?.edge) && hasRow(id, 'titled', ['type', keptWords.titled], titled),
      hasRow(id, 'stays', ['pin', keptWords.stays, keptWords.staysHint], stays),
    ].filter(Boolean)
  }

  /** And about the list of pages. */
  function pageRows() {
    const { high = 'usual', close = 'hover', lines } = layout.ways?.[PAGES] ?? {}
    const isInColumn = isColumn(pagesAt(layout))
    return [
      isInColumn && chooseRow(PAGES, 'high', words.pages.high, high),
      chooseRow(PAGES, 'close', words.pages.close, close),
      isInColumn && hasRow(PAGES, 'lines', ['text-align-start', words.pages.lines], Number(lines) === 2, isTwo => (isTwo ? 2 : 1)),
    ].filter(Boolean)
  }

  function openWays(button, id) {
    const way = layout.ways?.[id] ?? {}
    togglePopup(button, {
      id: 'arrange-ways',
      label: nameOf(id),
      fill() {
        const rows = [
          ...(hasWords(id) ? [hasRow(id, 'named', ['scan-text', words.withName], way.named)] : []),
          ...(id === 'address' ? [chooseRow(id, 'shows', words.shows, way.shows ?? 'both')] : []),
          ...(id.startsWith('kept:') ? keptRows(id) : []),
          ...(id === PAGES ? pageRows() : []),
          ...(isOfHome(id) ? homeRows(home, id, { pickRow, hasRow: turnRow }, (name, value) => setWay(id, { [name]: value })) : []),
        ]
        return [
          make('header', { className: 'popup-head' }, ...chipOf(choiceOf(id, way))),
          rows.length ? make('div', { className: 'set-panel' }, ...rows) : null,
          id === PAGES ? make('p', {}, words.stays) : wordButton(words.takeOut, () => (closePopup(), away(id))),
        ].filter(Boolean)
      },
    })
  }

  function openHomePage(button) {
    togglePopup(button, {
      id: 'arrange-ways',
      label: words.edges[HOME],
      fill: () => [make('header', { className: 'popup-head' }, make('h2', {}, words.edges[HOME])), make('div', { className: 'set-panel' }, ...homePageRows(home, { pickRow }, what => change(() => keepHome(sayHome(home, what)))))],
    })
  }

  function openEdge(button, edge) {
    if (edge === HOME) return openHomePage(button)
    // About an empty one there is nothing to say.
    if (!partsAt(layout, edge).length) return
    const { hides = [], sizes } = layout
    togglePopup(button, {
      id: 'arrange-ways',
      label: words.edges[edge],
      fill() {
        const rows = []
        if (edge !== 'float' && !isFolded(edge)) {
          const { rect } = edges.find(one => one.edge === edge)
          const row = stepsRow(about(isColumn(edge) ? 'move-horizontal' : 'move-vertical', words.size[isColumn(edge) ? 'column' : 'line']), sizesOf(edge), size => {
            setSize(edge, size)
            row.show(size)
          })
          row.show(Math.round(isColumn(edge) ? rect.right - rect.left : rect.bottom - rect.top))
          rows.push(row.element)
        }
        rows.push(
          pickRow(words.hides, hides.includes(edge) ? 'near' : 'always', value =>
            change(() => keepOwn({ ...layout, hides: [...(layout.hides ?? []).filter(one => one !== edge), ...(value === 'near' ? [edge] : [])] })),
          ),
        )
        const isResized = isColumn(edge) && hasPages(edge) ? prefs.isSet(WIDTH) : Boolean(sizes?.[edge])
        return [
          make('header', { className: 'popup-head' }, make('h2', {}, words.edges[edge])),
          make('div', { className: 'set-panel' }, ...rows),
          isResized ? wordButton(words.usualSize, () => (closePopup(), setSize(edge, null))) : null,
        ].filter(Boolean)
      },
    })
  }

  /* ---- The drawer: what could stand in the window too */

  const search = make('input', { type: 'text', placeholder: words.find, 'aria-label': words.find, spellcheck: 'false', on: { input: () => drawChoices() } })
  const choices = make('div', { className: 'arrange-choices' })

  function chip(choice) {
    const { id, title } = choice
    const press = ({ detail }) => {
      const to = putTo(id, isOfHome(id) ? roomOnHome(home, id) : roomFor(layout, id))
      // Whoever has no mouse goes on moving it from there.
      if (detail) return
      if (isOfHome(to)) want(to)
      else frameOf(to)?.focus()
    }
    const label = isOfHome(id) ? words.putHome(title) : words.putIn(title)
    return make('button', { type: 'button', className: 'arrange-chip', title: label, 'aria-label': label, dataset: { choice: id }, on: { pointerdown: event => pull(event, id, { isFromDrawer: true }), click: press } }, ...chipOf(choice))
  }

  const pageInFront = () => ({ ...choiceOf('page:0', { address: uriOf(gBrowser.selectedBrowser).spec, name: gBrowser.selectedTab.label }), id: THIS_PAGE })

  function drawChoices() {
    const there = new Set(allParts(layout))
    if (!prefs.get(BAR, false)) there.delete('favourites')
    // One that this window cannot have, such as what is only there in private ones, is not offered.
    const isPossible = ({ id }) => canRepeat(`${id}:`) || id === PAGES || /^(do|kept):/.test(id) || Boolean(partOf(id))
    const all = [
      ...allChoices().filter(one => !there.has(one.id) && isPossible(one)),
      ...(/^(https?|file)$/.test(uriOf(gBrowser.selectedBrowser).scheme) && uriOf(gBrowser.selectedBrowser).spec.length <= LONGEST ? [pageInFront()] : []),
      ...extensions().map(({ id }) => `addon:${id}`).filter(id => !there.has(id)).map(id => choiceOf(id)),
    ].filter(({ title }) => matches(search.value, title))
    const groups = Object.entries(words.groups).map(([group, title]) => [title, all.filter(one => one.group === group)])
    drawChanged(choices, all.map(({ id, title }) => [id, title]), () => [
      ...groups.filter(([, some]) => some.length).map(([title, some]) => make('section', {}, make('h4', {}, title), make('div', {}, ...some.map(chip)))),
      ...(all.length ? [] : [make('p', { className: 'set-hint' }, words.nothing)]),
    ])
  }

  /* ---- The drawer: the home page */

  const homeParts = make('div', { className: 'arrange-choices' })
  const homeLook = make('div', { className: 'set-panel' })
  function drawHome() {
    if (!isAtHome) return
    const some = choicesFor(home, foldersForHome())
    drawChanged(homeParts, some.map(({ id, title }) => [id, title]), () => (some.length ? [make('section', {}, make('div', {}, ...some.map(chip)))] : []))
    drawChanged(homeLook, [home.wide, home.stands], () => homePageRows(home, { pickRow }, what => change(() => keepHome(sayHome(home, what)))))
  }

  /** While the home page is arranged the drawer is lower, nothing lies over the page, and it has all the room that it has otherwise too. */
  function goHome(isOn) {
    if (isOn === isAtHome) return
    isAtHome = isOn
    veil.toggleAttribute('clear', isOn)
    showAllEdges(true, { isEmptyToo: !isOn })
    win.place(atTheFoot(isOn ? { ...SIZE, height: LOW } : SIZE, area()))
    if (!isOn) return endHome()
    const { selectedTab: before } = gBrowser
    beginHome(veil.clientHeight - win.rect.top, hearHome)
    // The engine gives the keyboard to the address of a page that has just come to the front.
    if (before !== gBrowser.selectedTab) gBrowser.addEventListener('TabSwitchDone', () => setTimeout(() => signal.aborted || win.frame.contains(document.activeElement) || tabs.querySelector('[aria-selected="true"]').focus()), { once: true, signal })
  }

  /* ---- The drawer: arrangements that are ready, and those that somebody has given a name */

  const ready = make('div', { className: 'set-choices', role: 'radiogroup', 'aria-label': words.tabs.ready })
  const { arrangement } = SETTINGS

  function drawReady() {
    const chosen = arrangement.read()
    const { options } = settingWords.arrangement
    const all = arrangement.ready()
    drawChanged(ready, [chosen, all], () =>
      all.map(one => {
        const card = arrangeCard(one, { options, isChosen: one.value === chosen, choose: value => change(() => arrangement.write(value)) })
        if (!one.value.startsWith(NAMED)) return card
        const forget = () => {
          change(() => forgetKept(one.title))
          tell(words.forgotten(one.title))
        }
        return make('span', { className: 'arrange-kept' }, card, pictureButton('x', words.forget(one.title), forget))
      }),
    )
  }

  const name = make('input', { type: 'text', placeholder: words.keepAs, 'aria-label': words.keepAs, maxlength: '40', spellcheck: 'false' })
  const keep = () => {
    const called = name.value.trim()
    if (!called) {
      name.focus()
      return
    }
    change(() => {
      keepAs(called, layout)
      keepOwn(layout)
    })
    name.value = ''
    tell(words.kept(called))
  }
  name.addEventListener('keydown', event => event.key === 'Enter' && !event.isComposing && keep())

  /* ---- The two sides of the drawer, and its foot */

  const sides = {
    parts: make('div', { className: 'arrange-side' }, make('p', { className: 'set-hint' }, words.about), choices),
    home: make('div', { className: 'arrange-side', dataset: { look: 'home' } }, homeHint(), homeParts, homeLook),
    shape: make('div', { className: 'arrange-side' }, make('div', { className: 'set-panel' }, ...SHAPE.map(id => settingRow(SETTINGS[id], signal, { small: id === 'theme' })))),
    ready: make('div', { className: 'arrange-side', dataset: { look: 'arrangements' } }, ready, make('div', { className: 'arrange-name' }, make('label', { className: 'glass-search' }, icon('pencil'), name), wordButton(words.keep, keep), wordButton(fileWords.save, saveArrangement), wordButton(fileWords.open, openArrangement))),
  }
  const finder = make('label', { className: 'glass-search' }, icon('search'), search)
  const tabs = make(
    'div',
    { className: 'arrange-tabs', role: 'tablist', 'aria-label': words.title },
    ...Object.entries(words.tabs).filter(([side]) => side !== 'home' || canArrangeHome()).map(([side, title]) => make('button', { type: 'button', role: 'tab', dataset: { side }, on: { click: () => turnTo(side) } }, title)),
  )
  function turnTo(side) {
    for (const [each, element] of Object.entries(sides)) element.hidden = each !== side
    for (const tab of tabs.children) tab.ariaSelected = String(tab.dataset.side === side)
    finder.hidden = side !== 'parts'
    goHome(side === 'home')
    refresh()
  }
  win.turnTo = turnTo

  const undoButton = pictureButton('undo-2', words.undo, undo)
  const redoButton = pictureButton('redo-2', words.redo, redo)
  const beforeButton = wordButton(words.asBefore, () => change(() => putBack(atFirst)))
  const firstButton = wordButton(words.asAtFirst, () => change(() => (isAtHome ? HOME_PREFS.forEach(one => prefs.reset(one)) : (prefs.reset(WIDTH), arrangement.write('usual')))))
  function drawFoot() {
    undoButton.disabled = !done.length
    redoButton.disabled = !undone.length
    beforeButton.disabled = JSON.stringify(note()) === JSON.stringify(atFirst)
    firstButton.disabled = isAtHome ? !HOME_PREFS.some(one => prefs.isSet(one)) : arrangement.read() === 'usual' && !prefs.isSet(WIDTH)
  }

  win.body.classList.add('arrange-body')
  win.body.append(
    make('header', {}, tabs, finder),
    ...Object.values(sides),
    make('footer', {}, undoButton, redoButton, beforeButton, firstButton, told, wordButton(words.done, () => win.close(), { className: 'glass-button primary' })),
  )

  /* ---- Beginning and end */

  let isWaiting = false

  function refresh() {
    isWaiting = false
    // Where something stands can only be measured once it is there.
    for (const one of gliding) one.finish()
    gliding = []
    layout = now()
    home = homeNow()
    drawFrames()
    drawReady()
    drawChoices()
    drawHome()
    drawFoot()
    last = note()
  }

  // These settings change by themselves, and are taken back like everything else.
  watch(SHAPED, () => {
    if (isOurs) return
    done.push(last)
    undone.length = 0
    refresh()
  }, signal)

  /** Something has changed, perhaps in another window, and more may follow at once. */
  async function again() {
    if (isWaiting) return
    isWaiting = true
    await Promise.allSettled(gliding.map(({ finished }) => finished))
    // Meanwhile somebody can have taken something into their hand, and letting go begins it anew.
    if (isWaiting && !signal.aborted && !isHeld) refresh()
    isWaiting = false
  }

  /** Whoever arranges the window does nothing else meanwhile, and a key for something else would only take them away from it. */
  const guard = event => {
    const { key, code, ctrlKey, metaKey, altKey, shiftKey } = event
    const isCommand = ctrlKey || metaKey
    const isWriting = document.activeElement?.localName === 'input'
    const stop = () => (event.preventDefault(), event.stopImmediatePropagation())
    if (isCommand && !isWriting && (code === 'KeyZ' || code === 'KeyY')) {
      stop()
      return shiftKey || code === 'KeyY' ? redo() : undo()
    }
    if ((altKey && key === 'F4') || (isWriting && event.getModifierState('AltGraph'))) return undefined
    const isEditing = isWriting && isCommand && ['KeyA', 'KeyC', 'KeyV', 'KeyX', 'KeyY', 'KeyZ', 'Backspace', 'ArrowLeft', 'ArrowRight'].includes(code)
    const isAlone = ['Control', 'Alt', 'AltGraph', 'Meta', 'Shift'].includes(key)
    if (((isCommand || altKey) && !isEditing && !isAlone) || /^F\d+$/.test(key)) return stop()
    if (key === 'Escape' && [cover, veil].some(place => place.contains(document.activeElement))) {
      stop()
      win.close()
    }
    return undefined
  }

  // In a low window a column can be higher than there is room for.
  cover.addEventListener('wheel', ({ clientX: x, clientY: y, deltaY }) => {
    const { edge } = edges.find(({ rect }) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) ?? {}
    if (isColumn(edge)) document.querySelector(`#browser > [data-edge="${edge}"]:not([hidden])`)?.scrollBy(0, deltaY)
  })

  // The same for the home page, which lies below its frames.
  veil.addEventListener('wheel', ({ deltaY, deltaMode }) => isAtHome && scrollHome(deltaMode === WheelEvent.DOM_DELTA_PIXEL ? deltaY : deltaY * 20))

  document.body.append(cover)
  byId('glass-layer').prepend(veil)
  window.addEventListener('keydown', guard, { signal, capture: true })
  window.addEventListener('resize', again, { signal })
  document.addEventListener('scroll', again, { signal, capture: true })
  const arranged = where => where === window && again()
  Services.obs.addObserver(arranged, ARRANGED)
  const sizes = new ResizeObserver(again)
  for (const place of [byId('sidebar-container'), byId('nav-bar'), byId('tabbrowser-tabbox')]) sizes.observe(place)
  // The favourites are read from their store before they show, and buttons come and go with the page.
  const comings = new MutationObserver(again)
  for (const place of document.querySelectorAll('[data-edge]')) comings.observe(place, { subtree: true, childList: true, attributeFilter: ['hidden', 'squeezed', 'unplaced'] })
  gBrowser.tabContainer.addEventListener('TabSelect', again, { signal })
  turnTo(first)

  // A folder can come from another device meanwhile.
  const leaveFolders = folders.follow(again)

  signal.addEventListener('abort', () => {
    leaveFolders()
    Services.obs.removeObserver(arranged, ARRANGED)
    sizes.disconnect()
    comings.disconnect()
    if (signal.reason === 'unload') return
    if (isAtHome) endHome()
    closePopup()
    for (const one of [cover, veil]) one.remove()
    showAllEdges(false)
  })
}

/** At the foot of the page, so that the bar and most of the columns stay in sight. */
function atTheFoot(size, area) {
  const [width, height] = [Math.min(size.width, area.width - 24), Math.min(size.height, area.height - 24)]
  return { width, height, left: (area.width - width) / 2, top: area.height - height - 14 }
}

/** On the whole screen the edges come and go with the mouse. */
async function leaveWholeScreen() {
  if (!window.fullScreen) return
  const isLeft = new Promise(resolve => window.addEventListener('fullscreen', () => setTimeout(resolve), { once: true }))
  window.fullScreen = false
  await isLeft
}

/** `side` is the side of the drawer that somebody wants to begin with. */
export async function openArranging(side = 'parts') {
  if (!canArrange()) return
  closePopup()
  await leaveWholeScreen()
  showAllEdges(true)
  const first = side === 'home' && !canArrangeHome() ? 'parts' : side
  const { turnTo } = openWindow({ id: ID, title: words.title, icon: 'layout-grid', size: SIZE, place: atTheFoot, isSimple: true, fill: win => fill(win, first) })
  // It can have been open already, at another side.
  turnTo(first)
}

export const closeArranging = () => closeWindow(ID)
