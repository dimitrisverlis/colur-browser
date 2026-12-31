/* What the box shows under its field. Before anything is typed: the other open pages as pictures, and
 * the places this person goes to. After that: what Firefox's search finds, together with our own
 * settings, windows and tools, so that one box is enough for everything. */

import { copy, icon, iconTile, make, pictureButton, siteOf } from './make.mjs'
import { meantSite, usualPlaces } from './places.mjs'
import { findSettings, settingRow, words as settingWords } from './setting-rows.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'
import { begins, marks, matches, plain, wellWritten } from './words.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  PageThumbs: 'resource://gre/modules/PageThumbs.sys.mjs',
  PlacesUtils: 'resource://gre/modules/PlacesUtils.sys.mjs',
  SearchService: 'moz-src:///toolkit/components/search/SearchService.sys.mjs',
  UrlbarUtils: 'moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs',
})

const MOST = { cards: 8, places: 8, own: 3, pages: 4, visited: 6, searches: 5 }
const CARD = { width: 173, height: 104 }
/** Shorter words are found in too many of our own names, and until they are long they have to begin one. */
const ENOUGH = 3
const LONG = 6

const { RESULT_TYPE: TYPE, RESULT_SOURCE: SOURCE } = lazy.UrlbarUtils
const isWeb = address => /^https?:/.test(address)

/** On a page that has only just opened (box.mjs). */
const isNew = () => document.documentElement.getAttribute('box') === 'new'

/** The small pictures of the other open pages. Each of these pages has to draw itself for that, and with every new page the box opens, so eight of them would do it at
 * once each time. Behind the others a page hardly changes: its picture is taken anew only when somebody was there again, or it has gone somewhere else. */
const views = new WeakMap()
async function viewOf(tab) {
  const { linkedBrowser: browser, lastAccessed: seen } = tab
  const [address, scale] = [browser.currentURI.spec, devicePixelRatio]
  const kept = views.get(tab)
  if (kept?.seen === seen && kept.address === address && kept.scale === scale) return kept.canvas
  const canvas = make('canvas', { width: CARD.width * scale, height: CARD.height * scale, 'aria-hidden': 'true' })
  await lazy.PageThumbs.captureTabPreviewThumbnail(browser, canvas)
  views.set(tab, { seen, address, scale, canvas })
  return canvas
}

let count = 0
const option = (tag, className, properties = {}, ...inside) =>
  make(tag, { id: `box-item-${++count}`, role: 'option', className, ...properties }, ...inside)

const boldTyped = (words, typed) => marks(words, typed).map(([piece, hit]) => (hit ? make('b', {}, piece) : piece))

const picture = ({ image, icon: name }) => {
  if (!image) return iconTile(name)
  const element = make('img', { src: image, alt: '', width: 16, height: 16 })
  const tile = make('span', { className: 'icon-tile', dataset: { image: '' } }, element)
  element.addEventListener('error', () => tile.replaceChildren(icon('globe')), { once: true })
  return tile
}

/** A line of the list: a picture, its words, and at the end what it is. */
const line = ({ title, note, side, typed = '', className = '', ...look }, ...more) =>
  option(
    'div',
    `box-line ${className}`,
    {},
    picture(look),
    make('span', { className: 'box-words' }, make('span', { className: 'box-title' }, ...boldTyped(title, typed)), note ? make('span', { className: 'box-note' }, note) : null),
    side ? make('span', { className: 'box-side' }, side) : null,
    ...more,
  )

/* ---- What Firefox's search found */

/** The group and the words for one result, or nothing for kinds that have no place here. */
function describe({ type, source, payload, heuristic }) {
  switch (type) {
    case TYPE.SEARCH: {
      const title = wellWritten(payload.suggestion ?? payload.query ?? '')
      if (!title || payload.providesSearchMode || payload.inPrivateWindow) return null
      const note = heuristic ? `${text.searchOn} ${payload.engine}` : ''
      return { group: 'searches', title, note, icon: source === SOURCE.HISTORY ? 'history' : 'search' }
    }
    // It is open on another device (account.sys.mjs).
    case TYPE.REMOTE_TAB:
      return { group: 'visited', title: payload.title || payload.url, note: `${payload.device}  ·  ${siteOf(payload.url)}`, side: icon('smartphone'), image: `page-icon:${payload.url}` }
    case TYPE.TAB_SWITCH:
      return { group: 'pages', title: payload.title || payload.url, note: siteOf(payload.url), image: payload.icon ?? `page-icon:${payload.url}` }
    case TYPE.URL:
    case TYPE.KEYWORD:
    case TYPE.OMNIBOX: {
      const { url, title } = payload
      const name = siteOf(url) || url
      const known = source === SOURCE.HISTORY || source === SOURCE.BOOKMARKS
      return {
        group: 'visited',
        title: heuristic && !known ? name : title || name,
        note: heuristic ? text.goTo : lazy.UrlbarUtils.prepareUrlForDisplay(url ?? ''),
        side: source === SOURCE.BOOKMARKS ? icon('star') : null,
        ...(heuristic && !known ? { icon: 'globe' } : { image: payload.icon ?? `page-icon:${url}` }),
      }
    }
    // The engine has done the sum, and written it as this language does. What nobody can calculate, such as 1/0, it calls "undefined".
    case TYPE.DYNAMIC:
      return payload.dynamicType === 'calculator' && payload.value !== 'undefined' ? { group: 'sums', title: `= ${payload.value}`, note: text.copyResult, icon: 'copy' } : null
  }
  return null
}

const keyOf = ({ type, payload, heuristic }) => [type, heuristic, payload.url ?? payload.suggestion ?? payload.query ?? payload.value].join(' ')

/* ---- */

/** `commands()` gives { icon, title, note, words, can, press } for each thing that there is. `close` closes the box. */
export function buildList({ commands, close }) {
  const input = gURLBar.inputField
  const element = make('div', { id: 'box-list', className: 'own', role: 'listbox', 'aria-label': text.results })
  const foot = make('footer', { id: 'box-foot', className: 'own' })

  let typed = ''
  /** The words to which the engine has answered last. */
  let answered = ''
  let items = []
  let chosen = null
  /** Somebody chose with the keyboard or the mouse, so results that arrive later leave the choice alone. */
  let moved = false
  let known = new Map()
  let shown = new AbortController()
  let own = {}
  let places = []

  const refresh = async () => {
    places = await usualPlaces(MOST.places)
  }

  function choose(item, { show = true } = {}) {
    chosen?.element.removeAttribute('aria-selected')
    chosen = item ?? null
    if (!chosen) {
      input.removeAttribute('aria-activedescendant')
      return
    }
    chosen.element.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', chosen.element.id)
    if (show) chosen.element.scrollIntoView({ block: 'nearest' })
  }

  /** Makes an item once and keeps it while the words stay the same, so that nothing jumps or blinks. */
  function item(key, create) {
    const found = known.get(key)
    if (found) return found
    const made = create()
    made.element.addEventListener('mousemove', () => {
      if (chosen === made) return
      moved = true
      choose(made, { show: false })
    })
    // The field keeps the keyboard, so that somebody can go on typing.
    made.element.addEventListener('mousedown', event => event.preventDefault())
    for (const type of ['click', 'auxclick']) {
      made.element.addEventListener(type, event => {
        if (event.button === 2 || event.target.closest('.box-remove')) return
        if (made.own) return
        event.preventDefault()
        made.run(event)
      })
    }
    known.set(key, made)
    return made
  }

  function draw(parts) {
    const full = parts.filter(part => part.items.length)
    items = full.flatMap(part => part.items)
    element.replaceChildren(
      ...full.map(({ title, look = 'lines', items: inside }) => {
        for (const one of inside) one.grid = look !== 'lines'
        return make(
          'section',
          { className: 'box-part', role: 'group', 'aria-label': title },
          title ? make('h3', {}, title) : null,
          make('div', { className: `box-${look}` }, ...inside.map(one => one.element)),
        )
      }),
    )
    choose(moved && items.includes(chosen) ? chosen : typed ? items[0] : null)
  }

  /* ---- Nothing typed yet */

  const card = tab =>
    item(tab, () => {
      const { label } = tab
      const view = make('span', { className: 'card-view' }, picture({ image: tab.getAttribute('image'), icon: 'globe' }))
      if (!tab.hasAttribute('pending')) {
        viewOf(tab).then(
          canvas => view.replaceChildren(canvas),
          () => {},
        )
      }
      const made = {
        element: option(
          'div',
          'box-card',
          { title: label },
          view,
          make('span', { className: 'card-name' }, picture({ image: tab.getAttribute('image'), icon: 'globe' }), make('span', {}, label)),
          pictureButton('x', text.closePage, () => {
            gBrowser.removeTab(tab, { animate: false, isUserTriggered: true })
            made.element.remove()
            items = items.filter(one => one !== made)
          }, { className: 'glass-control box-remove', tabindex: '-1' }),
        ),
        run() {
          const { selectedTab: before } = gBrowser
          const wasNew = isNew()
          close()
          gBrowser.selectedTab = tab
          tab.linkedBrowser.focus()
          // The page that they had just opened to get here is not needed any more.
          if (wasNew && before.isEmpty) gBrowser.removeTab(before)
        },
      }
      return made
    })

  const place = ({ address, name, icon: badge, colour }) =>
    item(address, () => {
      const element = option('div', 'box-place', { title: address }, badge ? make('span', { className: 'box-badge' }, icon(badge)) : make('span', { className: 'box-badge' }, make('img', { src: `page-icon:${address}`, alt: '', width: 24, height: 24 })), make('span', {}, name))
      if (colour) element.style.setProperty('--colour', colour)
      return { element, run: event => go(address, event) }
    })

  function go(address, event) {
    const where = gURLBar._whereToOpen(event)
    if (where !== 'tabshifted') close()
    openTrustedLinkIn(address, where)
  }

  function showStart() {
    const others = gBrowser.visibleTabs.filter(tab => !tab.selected && !tab.closing && !tab.isEmpty).sort((a, b) => b.lastAccessed - a.lastAccessed)
    const pages = { title: text.openPages, look: 'cards', items: others.slice(0, MOST.cards).map(card) }
    const usual = { title: text.usualPlaces, look: 'places', items: places.map(place) }
    draw(isNew() ? [usual, pages] : [pages, usual])
    foot.replaceChildren(make('span', { className: 'box-hint' }, text.boxHint))
  }

  /* ---- Words */

  const resultItem = result => {
    const { group, ...look } = describe(result) ?? {}
    if (!group) return null
    const found = item(keyOf(result), () => {
      const { url, value } = result.payload
      const canForget = !result.heuristic && result.type === TYPE.URL && result.source === SOURCE.HISTORY
      const made = {
        group,
        best: result.heuristic,
        element: line(
          { ...look, typed, className: result.heuristic ? 'best' : '' },
          canForget
            ? pictureButton('x', text.remove, () => {
                lazy.PlacesUtils.history.remove(url)
                made.element.remove()
                items = items.filter(one => one !== made)
              }, { className: 'glass-control box-remove', tabindex: '-1' })
            : null,
        ),
        run(event) {
          if (group !== 'sums') return gURLBar.pickResult(made.result, event)
          close()
          copy(value)
          return say(text.sumCopied)
        },
      }
      return made
    })
    found.result = result
    return found
  }

  const commandItem = command =>
    item(command, () => ({
      element: line({ ...command, typed }),
      run() {
        close()
        command.press()
      },
    }))

  /** A setting, with its own switch or choices. It stays, so that the change can be seen and taken back. */
  const settingItem = setting =>
    item(setting, () => {
      const row = settingRow(setting, shown.signal, { small: true })
      const { options = {} } = settingWords[setting.id]
      const run = () => {
        if (row.matches('[role="switch"]')) return row.click()
        const choices = [...row.querySelectorAll('.set-choice')]
        if (choices.length) {
          const meant = choices.find(choice => matches(typed, options[choice.dataset.value] ?? choice.textContent) && choice.ariaChecked !== 'true')
          const now = choices.findIndex(choice => choice.ariaChecked === 'true')
          return (meant ?? choices[(now + 1) % choices.length]).click()
        }
        return row.querySelector('button:not([disabled])')?.click()
      }
      return { own: true, element: option('div', 'box-setting', {}, row), run }
    })

  /** Those whose own words begin with what was typed come first. */
  const byName = (list, name) => {
    const start = plain(typed)
    const rank = one => (plain(name(one)).split(' ').some(word => word.startsWith(start)) ? 0 : 1)
    return list.toSorted((a, b) => rank(a) - rank(b)).slice(0, MOST.own)
  }

  function findOwn() {
    const words = typed
    own = { commands: [], settings: [], meant: null }
    if (words.length < ENOUGH || /[/:]|\.\S/.test(words)) return
    const isLong = words.length >= LONG
    const fits = isLong ? matches : begins
    own.commands = byName(commands().filter(({ title, words: others = '', can = () => true }) => can() && fits(words, `${title} ${others}`)), ({ title }) => title)
    own.settings = byName(findSettings(words, { onlyBest: !isLong }), ({ id }) => settingWords[id].title)
    meantSite(words).then(meant => {
      if (!meant || typed !== words) return
      own.meant = meant
      if (found) showFound()
    })
  }

  let found = null
  function showFound() {
    const all = found.map(resultItem).filter(Boolean)
    const best = all.filter(one => one.best).slice(0, 1)
    const of = group => all.filter(one => one.group === group && !best.includes(one)).slice(0, MOST[group])
    const engine = lazy.SearchService.defaultEngine?.name ?? ''
    const meant = own.meant
      ? [
          item(own.meant.address, () => ({
            element: line({ title: own.meant.name, note: text.didYouMean, image: `page-icon:${own.meant.address}` }),
            run: event => go(own.meant.address, event),
          })),
        ]
      : []
    draw([
      { items: [...best, ...meant, ...of('sums')] },
      { title: text.actions, items: own.commands.map(commandItem) },
      { title: text.settings, items: own.settings.map(settingItem) },
      { title: text.openPages, items: of('pages') },
      { title: text.visited, items: of('visited') },
      { title: `${text.searchOn} ${engine}`, items: of('searches') },
    ])
  }

  /** The same words on another search engine. A button asks for the words only when somebody presses it, so all of them stay from letter to letter. */
  let engines = { names: '', buttons: [] }
  async function showEngines() {
    const words = typed
    const others = (await lazy.SearchService.getVisibleEngines()).filter(engine => engine !== lazy.SearchService.defaultEngine).slice(0, 6)
    const names = others.map(engine => engine.name).join('\n')
    if (engines.names === names && engines.buttons.every(button => foot.contains(button))) return
    const buttons = await Promise.all(
      others.map(async engine =>
        make(
          'button',
          {
            type: 'button',
            className: 'glass-control',
            tabindex: '-1',
            title: engine.name,
            'aria-label': `${text.searchOn} ${engine.name}`,
            on: {
              mousedown: event => event.preventDefault(),
              click(event) {
                const { uri, postData } = engine.getSubmission(typed)
                const where = gURLBar._whereToOpen(event)
                close()
                openTrustedLinkIn(uri.spec, where, { postData })
              },
            },
          },
          make('img', { src: await engine.getIconURL(16), alt: '', width: 16, height: 16 }),
        ),
      ),
    )
    if (typed !== words || !words) return
    engines = { names, buttons }
    foot.replaceChildren(make('span', { className: 'box-hint' }, text.alsoSearch), ...buttons)
  }

  /* ---- The keyboard */

  /** The nearest item above or below, as the eye sees it: from a picture to the one under it. */
  function nearest(isDown) {
    if (!chosen) return isDown ? items[0] : items.at(-1)
    const from = chosen.element.getBoundingClientRect()
    const middle = ({ left, width }) => left + width / 2
    const far = items
      .map(one => [one, one.element.getBoundingClientRect()])
      .filter(([, to]) => (isDown ? to.top >= from.bottom - 2 : to.bottom <= from.top + 2))
      .map(([one, to]) => [one, Math.abs(isDown ? to.top - from.bottom : from.top - to.bottom) * 1000 + Math.abs(middle(to) - middle(from))])
      .sort(([, a], [, b]) => a - b)
    return far[0]?.[0] ?? (isDown ? items[0] : items.at(-1))
  }

  const beside = step => items[(items.indexOf(chosen) + step + items.length) % items.length]

  /** Whether the list used this key. */
  function key(event) {
    const { key: name, shiftKey, ctrlKey, altKey, metaKey } = event
    if (name === 'Enter') {
      // Firefox knows best what to do with the words themselves, even before its results are here. But on a slow computer it waits for these only a
      // moment, and then takes the best one that it still has: that is for the letters from before.
      if (!chosen || chosen.best) {
        if (answered !== typed) gURLBar.view.clear()
        return false
      }
      gURLBar._keyDownEnterDeferred ??= Promise.withResolvers()
      chosen.run(event)
      return true
    }
    if (ctrlKey || altKey || metaKey || !items.length) return false
    // As in Chrome it forgets a page that is suggested. Without one it cuts out words, as in every field.
    if (name === 'Delete' && shiftKey) {
      const remove = chosen?.element.querySelector('.box-remove')
      if (!remove) return false
      const at = items.indexOf(chosen)
      remove.click()
      choose(items[Math.min(at, items.length - 1)])
      return true
    }
    const next = {
      ArrowDown: () => nearest(true),
      ArrowUp: () => nearest(false),
      Tab: () => (chosen ? beside(shiftKey ? -1 : 1) : items[0]),
      ArrowRight: () => chosen?.grid && beside(1),
      ArrowLeft: () => chosen?.grid && beside(-1),
    }[name]?.()
    if (!next) return false
    moved = true
    choose(next)
    return true
  }

  /* ---- */

  /** Firefox begins to look for these words. */
  function start({ trimmedSearchString: words }) {
    if (words === typed && items.length && words) return
    typed = words
    moved = false
    found = null
    known = new Map()
    shown.abort()
    shown = new AbortController()
    if (words) {
      findOwn()
      showEngines()
    } else {
      showStart()
      refresh().then(() => typed || showStart())
    }
  }

  function show({ trimmedSearchString: words, results }) {
    if (!words || words !== typed) return
    answered = words
    found = [...results]
    showFound()
  }

  /** Nothing stays behind for the next time. */
  function clear() {
    typed = answered = ''
    found = null
    known = new Map()
    shown.abort()
    draw([])
  }

  return { element, foot, start, show, key, clear }
}
