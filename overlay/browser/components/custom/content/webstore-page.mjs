/* What happens in a window when somebody wants an extension from the Chrome Web Store: the hint that there is one for this
 * browser too, and the words when it does not work out. The question whether an extension may do what it asks for comes
 * from the engine, as for every other one (questions.mjs). */

import { bringBack, isLeaving, removeAddon } from './addons.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  addFromStore: 'resource://custom/webstore.sys.mjs',
  addTwin: 'resource://custom/webstore.sys.mjs',
  hereAlready: 'resource://custom/webstore.sys.mjs',
  stores: 'resource://custom/actors/WebstoreParent.sys.mjs',
  twinOf: 'resource://custom/webstore.sys.mjs',
})

const NOTE = 'webstore-twin'

let openSettings
/** Ends the last message about something that went wrong. */
let forget = () => {}

/** Says why one did not come in, by the name of the sentence. `again` tries it once more. Whoever looked at the page
 * meanwhile finds it still there. */
export function sayWhyNot(reason = 'later', again) {
  const retry = again && [text.retry, again]
  const button = { full: retry, later: retry, offline: retry, theme: [text.addon.colours, () => openSettings('look')] }[reason]
  forget = say(text.webstore.failed[reason], { picture: reason === 'theme' ? 'palette' : 'triangle-alert', button, stays: true })
}

/** Brings it in. Whether somebody said no is their own business. */
async function bring(work) {
  forget()
  try {
    await work()
  } catch (error) {
    if (error.reason) console.warn(error)
    else Cu.reportError(error)
    sayWhyNot(error.reason, () => bring(work))
  }
}

const closeNote = browser => gBrowser.readNotificationBox(browser)?.getNotificationWithValue(NOTE)?.close()

/** The one for this kind of browser is the better choice. Whoever wants the other one can still have it. The card has its
 * words from notes.mjs. */
async function offerTwin(extension, { name }, browser, byKey) {
  closeNote(browser)
  const box = gBrowser.getNotificationBox(browser)
  const note = await box.appendNotification(NOTE, { label: name, priority: box.PRIORITY_INFO_HIGH }, [
    { callback: () => void bring(() => lazy.addTwin(extension, browser)) },
    { callback: () => void bring(() => lazy.addFromStore(extension, browser)) },
  ])
  // With the keyboard it is a long way from the page to this card.
  if (byKey) note.takeKeyboard()
}

/** Brings an extension of the store in, or takes it away when it is here. */
export async function pressStore(extension, browser, byKey = false) {
  const here = await lazy.hereAlready(extension)
  const twin = lazy.twinOf(extension)
  if (here && isLeaving(here)) bringBack(here)
  else if (here) removeAddon(here)
  else if (twin) offerTwin(extension, twin, browser, byKey)
  else bring(() => lazy.addFromStore(extension, browser))
}

export function buildWebstore(options) {
  ;({ openSettings } = options)
  // The page of the store can go on to another extension without leaving. What was offered there goes then.
  lazy.stores.set(window, { press: pressStore, goesOn: closeNote })
}
