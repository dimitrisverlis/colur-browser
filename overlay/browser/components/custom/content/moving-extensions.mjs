/* The extensions that somebody had in the other browser: which of them can come here, and a button for each. */

import { icon, make, wordButton } from './make.mjs'
import { about } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { sayWhyNot } from './webstore-page.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { extensionsFor: 'resource://custom/old-extensions.sys.mjs' })

const WORDS = {
  el: {
    hint: count => (count ? `${count === 1 ? 'Υπάρχει ένα' : `Υπάρχουν ${count}`} που μπορείτε να ζητήσετε και εδώ.` : 'Δεν μένει κάτι να ζητήσετε εδώ.'),
    look: count => (count === 1 ? 'Δείτε το' : 'Δείτε τα'),
    add: 'Προσθήκη',
    firefox: 'Η έκδοσή του για Firefox',
    chrome: 'Το ίδιο, από το κατάστημα του Chrome',
    none: 'Δεν γίνεται να έρθει εδώ',
    instead: name => `Εδώ υπάρχει στη θέση του το ${name}`,
    vpn: 'Εδώ δεν μπορεί να αλλάξει τη σύνδεσή σας',
    here: 'Το έχετε ήδη',
    off: 'εκεί ήταν κλειστό',
    failed: 'Δεν έγινε. Δοκιμάστε ξανά αργότερα.',
    several: count => `Δεν ήρθαν ${count} πρόσθετα`,
  },
  en: {
    hint: count => (count ? `There ${count === 1 ? 'is one' : `are ${count}`} that you can ask for here too.` : 'There is nothing left to ask for here.'),
    look: count => (count === 1 ? 'Look at it' : 'Look at them'),
    add: 'Add',
    firefox: 'Its version for Firefox',
    chrome: 'The same one, from Chrome’s store',
    none: 'It cannot come here',
    instead: name => `Here there is ${name} instead`,
    vpn: 'Here it cannot change your connection',
    here: 'You have it already',
    off: 'it was turned off there',
    failed: 'That did not work. Try again later.',
    several: count => `${count} extensions did not come`,
  },
}
const words = WORDS[language]

/** A panel about them, or nothing when there are none. `from` is the name of their browser, when there is more than one. */
export async function extensionsPart(person, from) {
  if (person.browser.id === 'firefox') return null
  const all = await lazy.extensionsFor(person)
  if (!all.length) return null

  const panel = make('div', { className: 'set-panel' })
  // The engine asks about each one. Two such questions at once would only confuse.
  let turn = Promise.resolve()

  const canCome = one => Boolean(one.from) && !one.here && !one.covered
  const hint = () => words.hint(all.filter(canCome).length)

  /** Those that did not come once somebody had gone on, each with what asks for it anew. */
  const missing = new Set()
  /** There they do not see the list any more, and there is room for only one message. */
  function tellThere(reason, add) {
    missing.add(add)
    const again = () => {
      const those = [...missing]
      missing.clear()
      for (const one of those) one()
    }
    if (missing.size === 1) sayWhyNot(reason, again)
    else say(words.several(missing.size), { picture: 'triangle-alert', button: [text.retry, again], stays: true })
  }

  function line(one) {
    const note = make('span', { className: 'set-hint' })
    const tell = sentence => (note.textContent = [sentence, one.isOn ? '' : words.off].filter(Boolean).join('  ·  '))
    const show = () => tell(one.here ? words.here : one.covered ? text.webstore.covered(one.instead) : one.instead ? words.instead(one.instead) : one.isVpn && one.from === 'chrome' ? words.vpn : words[one.from ?? 'none'])
    show()
    const end = make('span', { className: 'set-actions' })
    const button = wordButton(words.add, add)
    async function bring() {
      try {
        if (await one.add(gBrowser.selectedBrowser)) {
          one[one.instead ? 'covered' : 'here'] = true
          show()
          panel.querySelector('.set-hint').textContent = hint()
          end.replaceChildren(icon('circle-check'), text.done)
        } else button.disabled = false
      } catch (error) {
        console.error(error)
        // The store of ours says why (webstore.sys.mjs).
        tell(text.webstore.failed[error.reason] ?? words.failed)
        button.disabled = false
        if (!note.isConnected) tellThere(error.reason, add)
      }
    }
    function add() {
      button.disabled = true
      turn = turn.then(bring)
    }
    if (canCome(one)) end.append(button)
    return make(
      'div',
      { className: 'set-row' },
      make('span', { className: 'set-about' }, one.image ? make('img', { src: one.image, alt: '', width: 32, height: 32 }) : icon('puzzle'), make('span', { className: 'set-words' }, make('strong', {}, one.name), note)),
      end,
    )
  }

  const show = isOpen => {
    panel.replaceChildren(
      make('div', { className: 'set-row' }, about('puzzle', [text.addons, from].filter(Boolean).join('  ·  '), hint()), isOpen ? null : wordButton(words.look(all.length), () => show(true))),
      ...(isOpen ? all.map(line) : []),
    )
    if (isOpen) panel.querySelector('button')?.focus()
  }
  show(false)
  return panel
}
