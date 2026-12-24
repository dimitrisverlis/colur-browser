/* A word on this page. Firefox searches and marks it. Ours is the card, which shows every place where
 * the word stands with what is written around it, so that nobody has to go through all of them. */

import { icon, make, pictureButton } from './make.mjs'
import { text } from './texts.mjs'

const { find: words } = text

/** More than this nobody reads. */
const MOST = 200

/** The page itself and every page inside it. */
const partsOf = context => [context, ...context.children.flatMap(partsOf)]
const inside = part => part.currentWindowGlobal?.getActor('CustomPage')

async function placesOf(browser) {
  const parts = partsOf(browser.browsingContext)
  const answers = await Promise.all(parts.map(async part => inside(part)?.sendQuery('places', MOST).catch(() => null)))
  return answers.flatMap((places, i) => (places ?? []).map((around, index) => ({ around, index, part: parts[i] }))).slice(0, MOST)
}

/** The reader for PDF files has a bar of its own. The card lies under it. */
const makeRoom = bar => bar.toggleAttribute('low', bar.browser.contentPrincipal?.originNoSuffix === 'resource://pdf.js')

function dress(bar) {
  const part = name => bar.getElement(name)
  const name = (element, attribute, label) => {
    element.removeAttribute('data-l10n-id')
    element.setAttribute(attribute, label)
  }
  for (const [id, label] of Object.entries({ 'find-previous': words.previous, 'find-next': words.next, 'find-closebutton': text.close })) {
    name(part(id), 'tooltiptext', label)
  }
  for (const [id, label] of Object.entries({ 'find-case-sensitive': words.capitals, 'find-match-diacritics': words.accents, 'find-entire-word': words.whole })) {
    name(part(id), 'label', label)
  }

  const list = make('div', { className: 'find-places own', role: 'listbox', 'aria-label': words.places })
  const options = pictureButton('sliders-horizontal', words.options, () => {
    options.ariaPressed = String(bar.toggleAttribute('options'))
  })
  options.className += ' find-options'
  // A press on something in the card does not take the keyboard away from the word.
  const keepField = event => event.preventDefault()
  options.addEventListener('mousedown', keepField)
  list.addEventListener('mousedown', keepField)
  bar.append(icon('search'), make('span', { className: 'own' }, options), list)

  const { browser } = bar
  const goTo = async ({ part: where, index }) => {
    await inside(where).sendQuery('goTo', index)
    browser.finder._lastFoundBrowsingContext = where
    bar.onFindAgainCommand(false)
  }

  const row = place => {
    // In a PDF file it also helps to know on which page it is.
    const [before, word, after, page] = place.around
    return make('button', { type: 'button', tabindex: '-1', role: 'option', on: { click: () => goTo(place) } }, page && make('small', {}, page), before, make('b', {}, word), after)
  }

  /** The card goes to the other side when the word that was found lies under it. */
  const stepAside = async () => {
    const found = await inside(browser.finder._lastFoundBrowsingContext ?? browser.browsingContext)?.sendQuery('chosen').catch(() => null)
    const { left, top, width, height } = bar.getBoundingClientRect()
    const card = window.windowUtils.toScreenRect(left, top, width, height)
    if (found && found.left < card.right && found.right > card.left && found.top < card.bottom && found.bottom > card.top) bar.toggleAttribute('aside')
  }

  let listed = ''
  const showPlaces = async ({ searchString, total, current }) => {
    const search = `${total} ${searchString ?? bar._findField.value}`
    if (search !== listed) {
      listed = search
      const places = total === 1 || bar.findMode !== bar.FIND_NORMAL ? [] : await placesOf(browser)
      if (listed !== search) return
      list.replaceChildren(...places.map(row))
    }
    for (const chosen of list.querySelectorAll('[aria-selected]')) chosen.removeAttribute('aria-selected')
    const now = list.children[current - 1]
    now?.setAttribute('aria-selected', 'true')
    now?.scrollIntoView({ block: 'nearest' })
    if (total) await stepAside()
  }

  const count = bar._foundMatches
  bar.onMatchesCountResult = result => {
    const { total, current, limit } = result
    count.hidden = !total
    count.setAttribute('value', !total ? '' : total === -1 ? `${words.moreThan} ${limit}` : `${current} ${words.of} ${total}`)
    showPlaces(result)
  }

  /** Firefox does its part each time, and ours follows right after it. */
  const after = (method, then) => {
    const { [method]: first } = bar
    bar[method] = (...given) => {
      first.apply(bar, given)
      then(...given)
    }
  }
  after('_updateFindUI', () => {
    name(bar._findField, 'placeholder', words.hint)
    makeRoom(bar)
  })
  after('_updateStatusUI', () => {
    const { _findStatusDesc: status } = bar
    if (!status.dataset.l10nId) return
    status.removeAttribute('data-l10n-id')
    status.textContent = words.none
  })

  // Up and down go through the places. The page itself stays where it is.
  bar._findField.addEventListener(
    'keypress',
    event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      event.stopImmediatePropagation()
      bar.onFindAgainCommand(event.key === 'ArrowUp')
    },
    true,
  )
}

export function buildFind() {
  gBrowser.tabContainer.addEventListener('TabFindInitialized', ({ target }) => dress(target._findBar))
  // The card stays open when its page leads to another one.
  gBrowser.addProgressListener({
    onLocationChange() {
      const bar = gBrowser.getCachedFindBar()
      if (bar) makeRoom(bar)
    },
  })
}
