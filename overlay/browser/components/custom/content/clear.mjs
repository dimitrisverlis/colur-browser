/* Clearing what happened here: what of it, and since when. The keys are those of every browser (Ctrl Shift Delete). */

import { inTheMiddle } from './geometry.mjs'
import { iconTile, make } from './make.mjs'
import { about, choiceRow, sureButton, switchRow } from './setting-rows.mjs'
import { language } from './texts.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  clearSince: 'resource://custom/moving-in.sys.mjs',
  Sanitizer: 'resource:///modules/Sanitizer.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Διαγραφή ιστορικού',
    ask: 'Τι να σβηστεί;',
    hint: 'Δεν αναιρείται. Τα αγαπημένα, οι κωδικοί και τα αρχεία που κατεβάσατε μένουν.',
    account: 'Στις άλλες συσκευές του λογαριασμού σας στη Mozilla το ιστορικό μπορεί να μείνει.',
    what: {
      pages: ['Σελίδες που είδατε', 'Και όσα αναζητήσατε.'],
      signIns: ['Συνδέσεις και cookies', 'Θα χρειαστεί να συνδεθείτε ξανά στις σελίδες σας.'],
      cache: ['Προσωρινά αρχεία', 'Την πρώτη φορά οι σελίδες θα ανοίξουν λίγο πιο αργά.'],
      forms: ['Όσα γράψατε σε πεδία', 'Ονόματα, διευθύνσεις, λέξεις αναζήτησης.'],
      downloads: ['Η λίστα με τις λήψεις', 'Τα ίδια τα αρχεία μένουν.'],
      answers: ['Τι έχετε επιτρέψει σε σελίδες', 'Κάμερα, τοποθεσία, ειδοποιήσεις.'],
    },
    since: 'Από πότε;',
    times: { hour: 'Τελευταία ώρα', today: 'Σήμερα', week: '7 ημέρες', month: '4 εβδομάδες', all: 'Όλα' },
    go: 'Διαγραφή',
    sure: 'Ναι, να σβηστούν',
  },
  en: {
    title: 'Clear history',
    ask: 'What shall go?',
    hint: 'This cannot be undone. Your favourites, passwords and downloaded files stay.',
    account: 'On the other devices of your Mozilla account the history can stay.',
    what: {
      pages: ['Pages that you saw', 'And what you searched for.'],
      signIns: ['Sign-ins and cookies', 'You will have to sign in to your pages again.'],
      cache: ['Temporary files', 'The first time pages will open a little slower.'],
      forms: ['What you wrote into fields', 'Names, addresses, words that you searched for.'],
      downloads: ['The list of downloads', 'The files themselves stay.'],
      answers: ['What you have allowed pages', 'Camera, location, notifications.'],
    },
    since: 'Since when?',
    times: { hour: 'Last hour', today: 'Today', week: '7 days', month: '4 weeks', all: 'Everything' },
    go: 'Clear',
    sure: 'Yes, clear it',
  },
}
const words = WORDS[language]

/** What the engine calls these. */
const PARTS = {
  pages: { icon: 'history', items: ['history', 'sessions'] },
  signIns: { icon: 'log-out', items: ['cookies', 'offlineApps'] },
  cache: { icon: 'file-clock', items: ['cache'] },
  forms: { icon: 'pencil', items: ['formdata'] },
  downloads: { icon: 'download', items: ['downloads'] },
  answers: { icon: 'hand', items: ['siteSettings'] },
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** Since when, in milliseconds. Without one it means everything. */
const TIMES = { hour: () => Date.now() - HOUR, today: () => new Date().setHours(0, 0, 0, 0), week: () => Date.now() - 7 * DAY, month: () => Date.now() - 28 * DAY, all: () => null }

/** Forgets these parts since that time. Of a history that is cleared nothing comes again from another browser either. */
export function clear(parts, time) {
  const start = TIMES[time]()
  const items = parts.flatMap(one => PARTS[one].items)
  const work = () => lazy.Sanitizer.sanitize(items, start ? { ignoreTimespan: false, range: [start * 1000, Date.now() * 1000] } : {})
  return start && parts.includes('pages') ? lazy.clearSince(start, work) : work()
}

const { prefs } = Services
const [WHAT, SINCE] = ['custom.clear.what', 'custom.clear.since']

function fill(win) {
  const wanted = new Set(prefs.getStringPref(WHAT, 'pages signIns cache forms downloads').split(' ').filter(one => PARTS[one]))
  let time = Object.hasOwn(TIMES, prefs.getStringPref(SINCE, '')) ? prefs.getStringPref(SINCE) : 'hour'
  win.body.classList.add('moving-body')

  const rows = Object.entries(PARTS).map(([one, { icon }]) => {
    const row = switchRow(about(icon, ...words.what[one]), value => {
      wanted[value ? 'add' : 'delete'](one)
      prefs.setStringPref(WHAT, [...wanted].join(' '))
      check()
    })
    row.show(wanted.has(one))
    return row.element
  })
  const since = choiceRow(
    about('clock', words.since),
    Object.keys(TIMES).map(value => ({ value, title: words.times[value] })),
    value => {
      time = value
      prefs.setStringPref(SINCE, value)
      since.show(value)
    },
    { label: words.since },
  )
  since.show(time)
  const go = sureButton(words.go, words.sure, () => clear([...wanted], time))
  const check = () => go.querySelectorAll('button').forEach(one => (one.disabled = !wanted.size))
  check()
  win.body.append(
    make('header', {}, iconTile('trash-2'), make('div', {}, make('h3', {}, words.ask), make('p', {}, words.hint, prefs.getStringPref('services.sync.username', '') ? ` ${words.account}` : ''))),
    make('div', { className: 'moving' }, make('div', { className: 'set-panel' }, ...rows), make('div', { className: 'set-panel' }, since.element), make('div', { className: 'people-foot' }, go)),
  )
}

export const openClear = () => openWindow({ id: 'clear', title: words.title, icon: 'trash-2', size: { width: 560, height: 640 }, place: inTheMiddle, fill }, { anew: true })
