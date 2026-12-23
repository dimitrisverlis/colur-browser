/* The browser was updated while it was open. It has to start again before it can open another page. */

import { make } from './make.mjs'
import { badge, button, focusMainSoon, row, tile } from './recovery.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
  PrivateBrowsingUtils: 'resource://gre/modules/PrivateBrowsingUtils.sys.mjs',
  UpdateListener: 'resource://gre/modules/UpdateListener.sys.mjs',
})

const WORDS = {
  el: {
    name: 'Νέα έκδοση',
    title: 'Η νέα έκδοση είναι έτοιμη',
    hint: 'Για να ανοίξει άλλες σελίδες, ο browser πρέπει πρώτα να κλείσει και να ανοίξει ξανά.',
    pages: count => (count === 1 ? 'Η σελίδα σας θα ανοίξει πάλι μόνη της' : `Και οι ${count} σελίδες σας θα ανοίξουν πάλι μόνες τους`),
    pagesHint: 'Δεν υπάρχει βιασύνη. Τελειώστε πρώτα ό,τι κάνετε στις άλλες.',
    restart: 'Επανεκκίνηση τώρα',
    wait: 'Περιμένετε…',
    private: { title: 'Τα ιδιωτικά παράθυρα δεν ανοίγουν ξανά', hint: 'Τελειώστε πρώτα ό,τι κάνετε εκεί.' },
    downloads: { title: 'Κατεβαίνει ακόμα κάτι', hint: 'Περιμένετε να τελειώσει, για να μην ξεκινήσει πάλι από την αρχή.' },
  },
  en: {
    name: 'New version',
    title: 'The new version is ready',
    hint: 'The browser has to close and open again before it can open other pages.',
    pages: count => (count === 1 ? 'Your page opens again by itself' : `All ${count} of your pages open again by themselves`),
    pagesHint: 'There is no hurry. Finish what you are doing on the others first.',
    restart: 'Restart now',
    wait: 'Please wait…',
    private: { title: 'Private windows do not open again', hint: 'Finish what you are doing there first.' },
    downloads: { title: 'Something is still downloading', hint: 'Wait until it is done, so that it does not have to start over.' },
  },
}

/** So many pictures are one line in a window of usual width, and two in a narrow one. */
const PLACES = 14
const language = Services.locale.appLocaleAsBCP47.startsWith('el') ? 'el' : 'en'
const words = WORDS[language]
const isPrivate = one => lazy.PrivateBrowsingUtils.isWindowPrivate(one)
const windows = [...Services.wm.getEnumerator('navigator:browser')].filter(({ gBrowser }) => gBrowser)
const pages = windows.filter(one => !isPrivate(one)).flatMap(({ gBrowser }) => gBrowser.tabs)

document.documentElement.lang = language
document.documentElement.toggleAttribute('private', lazy.PrivateBrowsingUtils.isContentWindowPrivate(window))
document.title = words.name
document.querySelector('h1').textContent = words.title
document.querySelector('header p').textContent = words.hint

/** Every open page is asked first whether it may be left, and so is whoever has a download running. That can take a
 * moment, and somebody may say no. */
async function restart() {
  again.disabled = true
  again.textContent = words.wait
  await new Promise(resolve => setTimeout(resolve, 50))
  lazy.UpdateListener.requestRestart()
  if (Services.startup.shuttingDown) return
  again.disabled = false
  again.textContent = words.restart
}
const again = button(words.restart, restart, { id: 'restart', className: 'primary' })

/** The pages themselves say best that none is missing, so there are as many pictures as the sentence counts. A page that
 * waits for the new version, like this one, has no picture of its own yet. */
function strip() {
  if (pages.length < 2) return null
  const waiting = document.querySelector('link[rel="icon"]').href
  const shown = pages.slice(0, pages.length > PLACES ? PLACES - 1 : PLACES).map(tab => tab.getAttribute('image'))
  const rest = pages.length - shown.length
  return make('div', { className: 'strip', 'aria-hidden': 'true' }, ...shown.map(picture => badge(picture === waiting ? null : picture)), rest ? make('span', { className: 'note' }, `+${rest}`) : null)
}

const note = (picture, { title, hint }, ...buttons) => row(tile(picture, 'amber'), title, hint, ...buttons)
const comeBack = () => [row(tile('circle-check'), words.pages(pages.length), pages.length > 1 ? words.pagesHint : null, again), strip(), windows.some(isPrivate) ? note('eye-off', words.private) : null]
// Nothing is written down about private windows. Whoever has only those must not be promised any page.
const panel = make('div', { className: 'panel' }, ...(pages.length ? comeBack() : [note('eye-off', words.private, again)]))
document.getElementById('below').append(panel)
// Whoever goes to the address field meanwhile keeps the keyboard there.
const { chromeEventHandler: browser } = window.docShell
if (window.top === window) focusMainSoon(() => browser.ownerDocument.activeElement === browser)

lazy.Downloads.getSummary(lazy.Downloads.ALL).then(({ allHaveStopped }) => {
  if (!allHaveStopped) panel.append(note('download', words.downloads))
})

document.dispatchEvent(new CustomEvent('AboutRestartRequiredLoad', { bubbles: true }))
