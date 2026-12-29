/* The sign that an extension uses a page now, in every window: in the bar, around that page, on its entry in the list, and over whatever
 * fills the whole screen. One press on it stops the extension everywhere (driving/drivers.sys.mjs). */

import { EDGES_MOVED } from './edge-hide.mjs'
import { ARRANGED } from './edges.mjs'
import { icon, make, stay } from './make.mjs'
import { isInSight, seenOf } from './parts.mjs'
import { language } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Drivers: 'resource://custom/driving/drivers.sys.mjs',
  keepCopiesOut: 'resource://custom/driving/closed.sys.mjs',
})

/** What stands before the name, and what after it. A name that is too long gives way, and the rest can still be read. */
const WORDS = {
  el: {
    here: ['Το ', ' χειρίζεται αυτή τη σελίδα'],
    elsewhere: ['Το ', ' χειρίζεται άλλη σελίδα'],
    several: count => ['Το ', ` χειρίζεται ${count} σελίδες`],
    many: count => `${count} πρόσθετα χειρίζονται σελίδες`,
    stop: 'Σταμάτημα',
    stopOne: name => `Σταμάτημα του ${name}`,
    hint: 'Όσο ένα πρόσθετο χειρίζεται μια σελίδα, ο browser δεν συμπληρώνει εκεί κωδικούς και κάρτες.',
    stopped: name => `Το ${name} σταμάτησε. Ό,τι έκανε ως τώρα μένει. Για να συνεχίσει, ζητήστε του το ξανά.`,
    allStopped: 'Τα πρόσθετα σταμάτησαν. Ό,τι έκαναν ως τώρα μένει.',
  },
  en: {
    here: ['', ' is using this page'],
    elsewhere: ['', ' is using another page'],
    several: count => ['', ` is using ${count} pages`],
    many: count => `${count} extensions are using pages`,
    stop: 'Stop',
    stopOne: name => `Stop ${name}`,
    hint: 'While an extension uses a page, the browser does not fill in passwords or cards there.',
    stopped: name => `${name} has stopped. What it did so far stays. To go on, ask it again.`,
    allStopped: 'The extensions have stopped. What they did so far stays.',
  },
}
const words = WORDS[language]

const root = document.documentElement

/** Who uses pages now: [{ id, name, pages }]. */
let all = []

/** Ends it for one of them, or for all. */
function stop(id) {
  const some = all.filter(one => typeof id !== 'string' || one.id === id)
  if (!some.length) return
  for (const one of some) lazy.Drivers.stop(one.id)
  say(some.length > 1 ? words.allStopped : words.stopped(some[0].name), { picture: 'hand' })
}

/** What stops the extension that uses a page of this window, or null when nobody does: { words, press }. */
export function stopFor({ linkedBrowser: { browserId } }) {
  const one = all.find(({ pages }) => pages.includes(browserId))
  return one ? { words: words.stopOne(one.name), press: () => stop(one.id) } : null
}
/** The same by the id of the extension, with one word. */
export const stopOf = id => (all.some(one => one.id === id) ? { words: words.stop, press: () => stop(id) } : null)

/** Whether somebody can press this button at the edge where it stands. In a folded column, or in a line that is too full, there is no room for it. */
function canPress(button) {
  if (!isInSight(button)) return false
  const { wide, high, width, height } = seenOf(button)
  return width > 20 && wide >= width - 2 && high >= height - 2
}

/** The bars are away: a page fills the whole screen, or somebody has pressed F11 and the mouse is not at the upper edge. Or they have arranged the
 * window so that the sign has no place beside the address. */
const isBare = () => root.hasAttribute('inDOMFullscreen') || (root.hasAttribute('inFullscreen') && root.hasAttribute('alone')) || !canPress(document.querySelector('#driven-here > .driven-stop'))

/** After a stop an extension waits until the person turns to it again, for example in its page or in its panel at the side. What an extension
 * presses by itself happens in the page alone and never comes here. */
function hearPresses() {
  const touch = event => {
    const browser = event.target.closest?.('browser')
    const policy = browser?.contentPrincipal?.addonPolicy
    if (policy) lazy.Drivers.pressIn(policy, browser, event)
  }
  const listen = inner => ['mousedown', 'keydown'].forEach(type => inner.addEventListener(type, touch, true))
  listen(window)
  // The panel at the side is a window of its own.
  document.getElementById('sidebar').addEventListener('load', ({ target }) => target.contentWindow && listen(target.contentWindow), true)
}

/** Who brings a page to the front: the person, in the middle of a press or a key in our window, or somebody else. */
function hearFronts() {
  let press = null
  const note = event => event.isTrusted && (press = event)
  for (const type of ['mousedown', 'mouseup', 'click', 'keydown', 'command', 'drop']) window.addEventListener(type, note, true)
  // One that everybody has heard already is nowhere any more. And when its page has stopped, nothing of it can be asked.
  const isPressing = () => Boolean(press) && !Cu.isDeadWrapper(press) && Boolean(press.currentTarget)

  /** Pages that came to the front without the person. What is loaded there is not theirs either. */
  const brought = new WeakSet()
  gBrowser.tabContainer.addEventListener('TabSelect', ({ detail: { previousTab }, target }) => {
    brought.add(target)
    if (!isPressing()) return
    Services.tm.dispatchToMainThread(() => {
      // Whoever closes a page has not chosen the one that comes after it. That it closes can be seen only now.
      if (previousTab?.closing || !previousTab?.isConnected || !target.selected) return
      brought.delete(target)
      lazy.Drivers.meet(target.linkedBrowser)
    })
  })
  // The person goes to such a page in the tab in front, for example with the field for addresses.
  gBrowser.addTabsProgressListener({
    onLocationChange(browser, { browsingContext: context, isTopLevel, loadType }) {
      const isPage = isTopLevel && browser.contentPrincipal.addonPolicy && browser === gBrowser.selectedBrowser
      if (!isPage || brought.has(gBrowser.selectedTab) || loadType & Ci.nsIDocShell.LOAD_CMD_HISTORY) return
      const past = context.sessionHistory
      const isTheirs = past?.count && past.getEntryAtIndex(past.index).triggeringPrincipal?.isSystemPrincipal
      if (isTheirs && document.hasValidTransientUserGestureActivation) lazy.Drivers.meet(browser)
    },
  })
}

export function buildDriven() {
  const sign = properties =>
    make(
      'div',
      { className: 'driven-sign own', role: 'status', title: words.hint, hidden: true, ...properties },
      icon('mouse-pointer-click'),
      make('span', { className: 'driven-words' }),
      make('button', { type: 'button', className: 'driven-stop', title: words.stop, on: { click: stop, ...stay } }, icon('square'), make('span', {}, words.stop)),
    )
  const inBar = sign({ id: 'driven-here' })
  const over = sign({ id: 'driven-over', popover: 'manual' })
  document.getElementById('page-name').after(inBar)
  document.body.append(over)

  /** A page can fill the whole screen after this has been shown. Then it would lie above it, so it is shown anew. */
  function place() {
    if (over.matches(':popover-open')) over.hidePopover()
    if (all.length && isBare()) over.showPopover()
  }
  new MutationObserver(place).observe(root, { attributeFilter: ['inDOMFullscreen', 'inFullscreen', 'alone', 'narrow'] })
  // What stands around it can take its room, or give it back.
  new ResizeObserver(place).observe(document.getElementById('page-bar'))
  // In a low window somebody can move a column up and down.
  document.addEventListener('scroll', ({ target }) => all.length && target.matches?.('[data-edge]') && place(), true)
  const arranged = where => where === window && place()
  Services.obs.addObserver(arranged, ARRANGED)
  window.addEventListener('unload', () => Services.obs.removeObserver(arranged, ARRANGED))
  window.addEventListener(EDGES_MOVED, place)

  /** Its button on the entry of a page. The engine turns to a page as soon as the mouse goes down on its entry. */
  function buttonOn(tab) {
    const button = make('button', { type: 'button', className: 'tab-driven', tabindex: '-1' }, icon('mouse-pointer-click'))
    for (const type of ['mousedown', 'click', 'dblclick']) button.addEventListener(type, event => event.stopPropagation())
    button.addEventListener('click', stop)
    tab.querySelector('.tab-label-container').before(button)
    return button
  }

  /** The parts of a sentence, with the name as [name]. */
  const sentence = ([before, after], name) => [before, [name], after]
  const plain = parts => parts.flat().join('')
  /** An element can stand in one place only, and the sentence stands in two. */
  const drawn = parts => parts.map(part => (Array.isArray(part) ? make('b', {}, ...part) : part))

  function show() {
    /** Who uses which page of this window. */
    const here = new Map()
    for (const tab of gBrowser.tabs) {
      const name = all.find(({ pages }) => pages.includes(tab.linkedBrowser.browserId))?.name
      if (name) here.set(tab, name)
      if (Boolean(name) === tab.hasAttribute('driven')) continue
      tab.toggleAttribute('driven', Boolean(name))
      document.getElementById(tab.linkedPanel)?.toggleAttribute('driven', Boolean(name))
      if (name) (tab.querySelector('.tab-driven') ?? buttonOn(tab)).title = `${plain(sentence(words.here, name))}. ${words.stop}`
      // Its entry can stand elsewhere too (kept-part.mjs).
      gBrowser._tabAttrModified(tab, ['driven'])
    }

    const [first, ...others] = all
    // The favourites beside the address make room for this (favourites.css).
    root.toggleAttribute('driven', Boolean(first))
    const count = first?.pages.length
    const said = !first ? [] : others.length ? [words.many(all.length)] : sentence(count > 1 ? words.several(count) : here.has(gBrowser.selectedTab) ? words.here : words.elsewhere, first.name)
    for (const one of [inBar, over]) {
      one.hidden = !first
      const line = one.querySelector('.driven-words')
      // Whoever listens to the page hears it once, and not each time that another page comes to the front.
      if (line.textContent !== plain(said)) line.replaceChildren(...drawn(said))
      const button = one.querySelector('.driven-stop')
      button.ariaLabel = [words.stop, others.length ? null : first?.name].filter(Boolean).join(': ')
    }
    place()
  }

  gBrowser.tabContainer.addEventListener('TabSelect', show)
  // One that comes from another window has none of our signs yet, and gets its number only when it is there.
  gBrowser.tabContainer.addEventListener('TabOpen', () => setTimeout(show))
  hearPresses()
  hearFronts()
  lazy.keepCopiesOut(gBrowser)
  window.addEventListener(
    'unload',
    lazy.Drivers.follow(now => {
      all = now
      show()
    }),
  )
}
