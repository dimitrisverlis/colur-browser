/* «Το κρατάτε;» – the question after something that has changed the whole look. Without an answer everything goes back (trial.sys.mjs). */

import { inTheMiddle } from './geometry.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { language } from './texts.mjs'
import { say } from './toast.mjs'
import { closeWindow, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { beginTrial: 'resource://custom/trial.sys.mjs', endTrial: 'resource://custom/trial.sys.mjs' })

const WORDS = {
  el: {
    title: 'Το κρατάτε;',
    back: left => (left === 1 ? 'Γυρίζει όπως ήταν σε 1 δευτερόλεπτο.' : `Γυρίζει όπως ήταν σε ${left} δευτερόλεπτα.`),
    yes: 'Ναι, να μείνει έτσι',
    no: 'Όχι, όπως ήταν',
    first: 'Πείτε πρώτα αν θα μείνει αυτό που δοκιμάζετε τώρα.',
  },
  en: {
    title: 'Will you keep it?',
    back: left => (left === 1 ? 'It goes back in 1 second.' : `It goes back in ${left} seconds.`),
    yes: 'Yes, leave it like this',
    no: 'No, as it was',
    first: 'First say whether what you are trying now may stay.',
  },
}
export const words = WORDS[language]

/** So many seconds somebody has for their answer. */
export const LONG = 15

/** Counts down. `tick(left)` hears it each second, and `ended()` once at the end. `again()` begins anew, and `stop()` ends it without a word. */
export function countDown(tick, ended) {
  let left
  let timer
  const stop = () => clearInterval(timer)
  const again = () => {
    stop()
    left = LONG
    tick(left)
    timer = setInterval(() => {
      left--
      if (left) return tick(left)
      stop()
      return ended()
    }, 1000)
  }
  return { again, stop }
}

const ID = 'keep-this'

/** Does something with the settings of these names, and asks whether it may stay. */
export function tryOut(names, work) {
  const who = {}
  if (!lazy.beginTrial(who, names)) {
    say(words.first, { picture: 'info' })
    return
  }
  work()
  openWindow({
    id: ID,
    title: words.title,
    icon: 'timer',
    size: { width: 400, height: 210 },
    place: inTheMiddle,
    isSimple: true,
    fill(win) {
      const told = make('p', { role: 'timer' })
      let isKept = false
      const { again, stop } = countDown(left => (told.textContent = words.back(left)), () => win.close())
      win.body.classList.add('keep-body')
      win.body.append(
        make('div', {}, iconTile('timer'), told),
        make('div', { className: 'note-buttons' }, wordButton(words.yes, () => ((isKept = true), win.close()), { className: 'glass-button primary', autofocus: true }), wordButton(words.no, () => win.close())),
      )
      win.closed.signal.addEventListener('abort', () => {
        stop()
        lazy.endTrial(who, { isKept })
      })
      again()
    },
  })
}
export const closeQuestion = () => closeWindow(ID)
