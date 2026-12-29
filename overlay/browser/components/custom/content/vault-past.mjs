/* The older copies of the locked file, which stay on this computer: what was in each of them and has gone since or was otherwise then, and a way to get it
 * back. How something is now is not lost by that: it stays among its older states. */

import { inTheMiddle } from './geometry.mjs'
import { icon, iconTile, make, wordButton } from './make.mjs'
import { pressOnce, sureButton } from './setting-rows.mjs'
import { language } from './texts.mjs'
import { say } from './toast.mjs'
import { askOther } from './vault-open.mjs'
import { why, words as vaultWords } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

const WORDS = {
  el: {
    title: 'Παλιότερα αντίγραφα',
    head: ['Οι κωδικοί σας όπως ήταν πριν', 'Πριν από κάθε αλλαγή μένει εδώ ένα κλειδωμένο αντίγραφο: τα δέκα τελευταία, και ένα για κάθε μέρα του μήνα.'],
    none: ['Δεν υπάρχουν ακόμη', 'Το πρώτο γίνεται με την επόμενη αλλαγή.'],
    today: 'Σήμερα',
    yesterday: 'Χθες',
    looking: 'Μια στιγμή…',
    same: ['Τότε ήταν όλα όπως τώρα', count => (count ? (count === 1 ? 'Από τότε ήρθε μόνο ένα καινούριο.' : `Από τότε ήρθαν μόνο ${count} καινούρια.`) : 'Δεν άλλαξε τίποτα από τότε.')],
    gone: 'Δεν υπάρχει πια',
    changed: list => `Άλλαξε από τότε: ${list}`,
    names: { files: 'αρχεία', tags: 'ετικέτες', passkey: 'passkey' },
    back: 'Επαναφορά',
    all: 'Όλα όπως ήταν τότε',
    allSure: 'Ναι, όλα',
    done: count => (count === 1 ? 'Είναι πάλι όπως ήταν τότε. Το τωρινό έμεινε στα παλιότερα' : `${count} είναι πάλι όπως ήταν τότε. Τα τωρινά έμειναν στα παλιότερα`),
    other: 'Αυτό το αντίγραφο είναι από πριν αλλάξετε τον κύριο κωδικό. Γράψτε αυτόν που είχατε τότε.',
    closed: ['Ανοίγει με τον κύριο κωδικό που είχατε τότε', 'Αυτό το αντίγραφο είναι από πριν τον αλλάξετε.'],
    type: 'Να τον γράψω',
  },
  en: {
    title: 'Older copies',
    head: ['Your passwords as they were before', 'Before each change a locked copy stays here: the last ten, and one for each day of a month.'],
    none: ['There are none yet', 'The first one is made with the next change.'],
    today: 'Today',
    yesterday: 'Yesterday',
    looking: 'One moment…',
    same: ['Then everything was as it is now', count => (count ? (count === 1 ? 'Only one new thing has come since.' : `Only ${count} new things have come since.`) : 'Nothing has changed since.')],
    gone: 'It is not here any more',
    changed: list => `Changed since: ${list}`,
    names: { files: 'files', tags: 'tags', passkey: 'passkey' },
    back: 'Bring it back',
    all: 'Everything as it was then',
    allSure: 'Yes, everything',
    done: count => (count === 1 ? 'It is as it was then. The one from now stays among its older states' : `${count} are as they were then. Those from now stay among their older states`),
    other: 'This copy is from before you changed the main password. Type the one that you had then.',
    closed: ['It opens with the main password that you had then', 'This copy is from before you changed it.'],
    type: 'Type it',
  },
}
const words = WORDS[language]

const KINDS = { login: 'key-round', card: 'credit-card', address: 'map-pin', note: 'file-text', ssh: 'file-lock' }
const clock = new Intl.DateTimeFormat(language, { timeStyle: 'short' })
const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long' })
const and = new Intl.ListFormat(language)

const dayOf = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** «Σήμερα», «Χθες», or the day. */
function dayName(date) {
  const ago = Math.round((dayOf(new Date()) - dayOf(date)) / 86_400_000)
  return [words.today, words.yesterday][ago] ?? day.format(date)
}

const headOf = (picture, [title, hint]) => make('header', {}, iconTile(picture), make('div', {}, make('h3', {}, title), make('p', {}, hint)))
const nothing = (picture, title, hint, ...more) => make('div', { className: 'glass-empty' }, icon(picture), make('strong', {}, title), make('p', {}, hint), ...more)

/** What was otherwise, in words: only the names of the fields, and never what stood there. */
const listOf = ({ others }) => and.format(others.filter(name => !/^KP2A_URL/.test(name) || !others.includes('URL')).map(name => words.names[name] ?? vaultWords.fields[/^KP2A_URL/.test(name) ? 'URL' : name] ?? name))

function fillPast(win) {
  const { ask, CHANGED, isOpen } = lazy.vault
  const { signal } = win.closed
  const list = make('ul', { className: 'glass-list past-list', role: 'listbox', 'aria-label': words.title })
  const place = make('section', { className: 'past-place' })
  let copies = []
  let chosen = null
  /** Main passwords from before, which somebody has typed here. They go with this window. */
  const typed = new Map()

  function drawList() {
    let last = ''
    list.replaceChildren(
      ...copies.flatMap(({ when }) => {
        const date = new Date(when * 1000)
        const name = dayName(date)
        const line = make(
          'li',
          { className: 'glass-row vault-row', role: 'option', tabindex: when === (chosen ?? copies[0].when) ? '0' : '-1', 'aria-selected': String(when === chosen), dataset: { when }, on: { click: () => choose(when) } },
          make('span', { className: 'glass-title' }, clock.format(date)),
        )
        const lines = name === last ? [line] : [make('li', { className: 'past-day', role: 'presentation' }, name), line]
        last = name
        return lines
      }),
    )
  }

  /** Looking turns nobody's keyboard away, and the answer for one that was left meanwhile counts for nothing. */
  async function choose(when) {
    chosen = when
    drawList()
    place.replaceChildren(nothing('hourglass', words.looking, ''))
    try {
      const found = await ask('copyLook', { when, password: typed.get(when) })
      if (chosen === when && !signal.aborted) show(when, found)
    } catch (error) {
      if (chosen !== when || signal.aborted) return
      if (error.wrong !== 'password') return place.replaceChildren(nothing('triangle-alert', why(error.wrong), ''))
      const type = async () => {
        const isRight = await askOther(words.other, async password => {
          await ask('copyLook', { when, password })
          typed.set(when, password)
        })
        if (isRight && !signal.aborted) choose(when)
      }
      place.replaceChildren(nothing('lock', ...words.closed, wordButton(words.type, type, { className: 'glass-button primary' })))
    }
  }

  async function bring(when, ids) {
    try {
      const count = await ask('copyBring', { when, password: typed.get(when), ids })
      say(words.done(count), { picture: 'circle-check' })
    } catch (error) {
      console.error(error)
      say(why(error.wrong), { picture: 'triangle-alert' })
    }
    if (!signal.aborted) load(when)
  }

  function show(when, { then, new: count }) {
    if (!then.length) return place.replaceChildren(nothing('circle-check', words.same[0], words.same[1](count)))
    const rows = then.map(one =>
      make(
        'li',
        { className: 'glass-row' },
        iconTile(KINDS[one.kind]),
        make('div', { className: 'glass-text' }, make('span', { className: 'glass-title' }, one.title || one.sites[0] || vaultWords.unnamed), make('span', { className: 'glass-note' }, [one.isGone ? words.gone : words.changed(listOf(one)), one.user].filter(Boolean).join('  ·  '))),
        wordButton(words.back, () => bring(when, [one.id])),
      ),
    )
    const all = then.length > 1 ? make('div', { className: 'people-foot' }, sureButton(words.all, words.allSure, () => bring(when, then.map(({ id }) => id)))) : ''
    return place.replaceChildren(make('ul', { className: 'glass-list' }, ...rows), all)
  }

  async function load(wanted) {
    // Another one is there after each change, also after one that somebody makes here.
    copies = (await ask('copies')).reverse()
    if (signal.aborted) return
    if (!copies.length) {
      win.body.replaceChildren(headOf('history', words.head), nothing('history', ...words.none))
      return
    }
    const when = copies.some(copy => copy.when === wanted) ? wanted : copies[0].when
    choose(when)
  }

  list.addEventListener('keydown', event => {
    const rows = [...list.querySelectorAll('[data-when]')]
    const at = rows.indexOf(event.target)
    const next = { ArrowDown: rows[at + 1], ArrowUp: rows[at - 1], Home: rows[0], End: rows.at(-1) }[event.key]
    if (at < 0 || !next) return
    event.preventDefault()
    choose(Number(next.dataset.when))
    list.querySelector(`[data-when="${next.dataset.when}"]`)?.focus()
  })

  win.body.classList.add('past-body')
  win.body.append(headOf('history', words.head), make('div', { className: 'past-board' }, list, place))
  pressOnce(place, signal)
  // Nothing of it is seen any more once somebody has locked them.
  const hear = () => isOpen() || win.close()
  Services.obs.addObserver(hear, CHANGED)
  signal.addEventListener('abort', () => {
    Services.obs.removeObserver(hear, CHANGED)
    typed.clear()
  })
  load().catch(error => {
    console.error(error)
    say(why(error.wrong), { picture: 'triangle-alert' })
  })
}

export async function openPast() {
  if (!(await lazy.vault.open())) return
  openWindow({ id: 'vault-past', title: words.title, icon: 'history', size: { width: 760, height: 560 }, place: inTheMiddle, fill: fillPast }, { anew: true })
}
