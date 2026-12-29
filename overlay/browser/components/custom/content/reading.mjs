/* The window's side of «Μόνο το κείμενο»: the button that leads into it and out again, on pages that have an article,
 * and what the reading view asks of the voice (reading.sys.mjs). */

import { make, pictureButton } from './make.mjs'
import { isReading, PAGE_WORK } from './page-work.mjs'
import { addPart } from './parts.mjs'
import { player, readAloud } from './player.mjs'
import { text } from './texts.mjs'

const { AboutReaderParent } = ChromeUtils.importESModule('resource:///actors/AboutReaderParent.sys.mjs')

const ALOUD = {
  begin: () => readAloud(),
  end: () => player()?.close(),
  pause: () => player()?.toggle(),
  go: ({ by }) => player()?.go(by),
  from: ({ part, at }) => player()?.goTo(part, at),
}

/** Listens to every reading view, and hears only those of this window. */
function hear(name, listen) {
  const listener = { receiveMessage: ({ data, target }) => target?.documentGlobal === window && listen(data) }
  AboutReaderParent.addMessageListener(name, listener)
  window.addEventListener('unload', () => AboutReaderParent.removeMessageListener(name, listener))
}

export function buildReading() {
  const { press } = PAGE_WORK.find(({ id }) => id === 'reading')
  const word = make('span', { className: 'page-word' }, text.work.reading)
  // Many people press everything twice, and would be back where they came from.
  const button = addPart('reading', pictureButton('book-open', text.work.reading, ({ detail }) => detail < 2 && press(), { id: 'page-reading', className: 'glass-control page-button', hidden: true }))

  const show = () => {
    const isOn = isReading()
    button.hidden = !isOn && !gBrowser.selectedBrowser.isArticle
    button.ariaPressed = String(isOn)
    button.title = button.ariaLabel = isOn ? text.work.whole : text.work.reading
    // In there the page itself says the same in words, and the name of the page needs the room.
    if (isOn) word.remove()
    else button.append(word)
  }
  gBrowser.tabContainer.addEventListener('TabSelect', show)
  // Firefox says this when it has found an article. Of a page without one it says nothing at all.
  hear('Reader:UpdateReaderButton', show)
  gBrowser.addProgressListener({
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: show,
  })
  hear('Reading:Aloud', ({ what, ...more }) => ALOUD[what]?.(more))
}
