/* The window for copies: one file with everything that somebody has here, one every week, and the way back from such a file (copies.sys.mjs).
 * What comes back is a browser of its own (people.sys.mjs), beside this one or in its place. So nothing here changes before the other one
 * is there. */

import { inTheMiddle } from './geometry.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { canPeople, pictureOf } from './people.mjs'
import { about, choiceRow, onceRead, pressOnce, sureButton, switchRow } from './setting-rows.mjs'
import { brand, language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { isVaultOn } from './vault.mjs'
import { hearLate, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'copies', () => ChromeUtils.importESModule('resource://custom/copies.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'people', () => ChromeUtils.importESModule('resource://custom/people.sys.mjs'))

const WORDS = {
  el: {
    title: 'Αντίγραφο ασφαλείας',
    head: ['Ένα αρχείο με όλα όσα έχετε εδώ', 'Για καινούριο υπολογιστή, ή αν κάτι πάει στραβά.'],
    last: when => `Το τελευταίο: ${when}`,
    gone: 'Δεν είναι πια εκεί που το αποθηκεύσατε.',
    show: 'Δείτε το',
    every: 'Κάθε εβδομάδα φτιάχνεται ένα',
    everyHint: folder => `Στον φάκελο ${folder}. Μένουν τα δύο τελευταία.`,
    end: 'Διακοπή',
    make: 'Καινούριο αντίγραφο',
    lock: ['Κλειδωμένο με κωδικό', 'Μαζί με τους κωδικούς, τις κάρτες και τις συνδέσεις σας.'],
    open: 'Χωρίς κωδικό μπαίνουν μόνο αγαπημένα, ιστορικό, ρυθμίσεις, πρόσθετα και ανοιχτές σελίδες. Όποιος βρει το αρχείο μπορεί να τα δει.',
    vault: ['Και το κλειδωμένο αρχείο με τους κωδικούς', 'Όπως είναι. Ανοίγει μόνο με τον δικό του κύριο κωδικό.'],
    password: ['Ένας κωδικός για το αντίγραφο', 'Γράψτε τον και σε χαρτί. Χωρίς αυτόν δεν το ανοίγει κανείς, ούτε εμείς.'],
    first: 'Κωδικός',
    second: 'Ο ίδιος ξανά',
    short: 'Θέλει τουλάχιστον 8 γράμματα ή αριθμούς.',
    different: 'Οι δύο δεν είναι ίδιοι.',
    weekly: ['Και ένα κάθε εβδομάδα', 'Μόνο του, στον ίδιο φάκελο. Μένουν τα δύο τελευταία.'],
    save: 'Αποθήκευση',
    making: 'Φτιάχνεται…',
    made: 'Το αντίγραφο είναι έτοιμο',
    lacks: list => `Το αντίγραφο φτιάχτηκε, αλλά λείπουν: ${list}`,
    parts: {
      places: 'αγαπημένα και ιστορικό',
      bookmarks: 'αγαπημένα',
      preferences: 'ρυθμίσεις',
      addons: 'πρόσθετα',
      sessionstore: 'ανοιχτές σελίδες',
      site_settings: 'όσα έχετε επιτρέψει σε σελίδες',
      formhistory: 'όσα γράψατε σε πεδία',
      credentials_and_security: 'κωδικοί',
      cookies: 'συνδέσεις',
      ours: 'όσα ήρθαν από άλλον browser',
      vault: 'το κλειδωμένο αρχείο με τους κωδικούς',
    },
    things: name => `όσα κρατά το πρόσθετο «${name}»`,
    notMade: 'Δεν γράφτηκε. Δείτε αν υπάρχει χώρος, ή διαλέξτε άλλον φάκελο.',
    weekFailed: {
      folder: folder => `Το αντίγραφο αυτής της εβδομάδας δεν έγινε, γιατί δεν βρέθηκε ο φάκελος ${folder}`,
      lock: () => 'Το αντίγραφο αυτής της εβδομάδας δεν έγινε, γιατί χρειάζεται ξανά τον κωδικό σας',
      work: () => 'Το αντίγραφο αυτής της εβδομάδας δεν έγινε. Δείτε αν υπάρχει χώρος στον δίσκο',
    },
    back: 'Επαναφορά',
    choose: ['Από αντίγραφο που έχετε', 'Μόνο από αρχείο που φτιάξατε εσείς, γιατί φέρνει και τις ρυθμίσεις και τα πρόσθετά του.'],
    chooseButton: 'Επιλογή αρχείου',
    opened: when => `Αντίγραφο από ${when}`,
    from: (computer, name) => [computer && `Φτιάχτηκε στον υπολογιστή ${computer}`, name && `για το άτομο «${name}»`].filter(Boolean).join(', '),
    itsPassword: 'Ο κωδικός του αντιγράφου',
    where: 'Πού να μπει;',
    places: {
      here: ['Εδώ, όπως ήταν τότε', 'Στη θέση όσων έχετε τώρα. Αυτά σβήνονται μόλις ανοίξει το αντίγραφο.'],
      beside: ['Δίπλα σε όσα έχετε τώρα', 'Ως ξεχωριστό άτομο, σε δικό του παράθυρο. Δεν σβήνεται τίποτα.'],
    },
    bring: 'Επαναφορά',
    sure: 'Ναι, στη θέση τους',
    bringing: 'Επαναφέρεται…',
    why: {
      password: 'Δεν είναι αυτός ο κωδικός.',
      newer: 'Φτιάχτηκε με νεότερη έκδοση. Ενημερώστε πρώτα αυτόν τον browser.',
      other: `Δεν είναι αντίγραφο του ${brand}.`,
      unread: 'Το αρχείο δεν διαβάζεται. Ίσως δεν αντιγράφηκε ολόκληρο.',
    },
    failed: 'Δεν έγινε, και εδώ δεν άλλαξε τίποτα. Δοκιμάστε ξανά.',
    opens: 'Το αντίγραφο ανοίγει σε δικό του παράθυρο',
    close: 'Κλείστε αυτόν τον browser μόλις τελειώσετε. Τότε σβήνονται όσα έχει',
    me: 'Εγώ',
    called: when => `Αντίγραφο ${when}`,
  },
  en: {
    title: 'Backup',
    head: ['One file with everything that you have here', 'For a new computer, or in case something goes wrong.'],
    last: when => `The last one: ${when}`,
    gone: 'It is not where you saved it any more.',
    show: 'Show it',
    every: 'One is made every week',
    everyHint: folder => `In the folder ${folder}. The last two stay.`,
    end: 'Stop',
    make: 'A new one',
    lock: ['Locked with a password', 'With your passwords, cards and sign-ins in it.'],
    open: 'Without a password it has only favourites, history, settings, extensions and open pages. Whoever finds the file can see them.',
    vault: ['The locked file with your passwords too', 'As it is. It opens only with its own main password.'],
    password: ['A password for the backup', 'Write it on paper too. Without it nobody can open the backup, and neither can we.'],
    first: 'Password',
    second: 'The same again',
    short: 'It needs at least 8 letters or numbers.',
    different: 'The two are not the same.',
    weekly: ['And one every week', 'By itself, in the same folder. The last two stay.'],
    save: 'Save',
    making: 'Making it…',
    made: 'The backup is ready',
    lacks: list => `The backup was made, but these are missing: ${list}`,
    parts: {
      places: 'favourites and history',
      bookmarks: 'favourites',
      preferences: 'settings',
      addons: 'extensions',
      sessionstore: 'open pages',
      site_settings: 'what you have allowed pages',
      formhistory: 'what you wrote into fields',
      credentials_and_security: 'passwords',
      cookies: 'sign-ins',
      ours: 'what came from another browser',
      vault: 'the locked file with your passwords',
    },
    things: name => `what the extension “${name}” has stored`,
    notMade: 'It could not be written. See whether there is room, or choose another folder.',
    weekFailed: {
      folder: folder => `The backup of this week was not made, because the folder ${folder} was not found`,
      lock: () => 'The backup of this week was not made, because it needs your password again',
      work: () => 'The backup of this week was not made. See whether there is room on the disk',
    },
    back: 'Bring one back',
    choose: ['From a backup that you have', 'Only from a file that you made yourself, because its settings and extensions come with it.'],
    chooseButton: 'Choose the file',
    opened: when => `Backup of ${when}`,
    from: (computer, name) => [computer && `Made on the computer ${computer}`, name && `for “${name}”`].filter(Boolean).join(', '),
    itsPassword: 'The password of the backup',
    where: 'Where shall it go?',
    places: {
      here: ['Here, as it was then', 'In the place of what you have now. That is deleted as soon as the backup has opened.'],
      beside: ['Beside what you have now', 'As somebody of its own, in a window of its own. Nothing is deleted.'],
    },
    bring: 'Bring it back',
    sure: 'Yes, in its place',
    bringing: 'Bringing it back…',
    why: {
      password: 'This is not the password.',
      newer: 'It was made with a newer version. Update this browser first.',
      other: `This is no backup of ${brand}.`,
      unread: 'The file cannot be read. Perhaps not all of it was copied.',
    },
    failed: 'That did not work, and nothing has changed here. Please try again.',
    opens: 'The backup opens in a window of its own',
    close: 'Close this browser as soon as you are done. What it has is deleted then',
    me: 'Me',
    called: when => `Backup ${when}`,
  },
}
const words = WORDS[language]

const SHORTEST = 8

const day = new Intl.DateTimeFormat(language, { dateStyle: 'long' })
const minute = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeStyle: 'short' })
const shortDay = new Intl.DateTimeFormat(language, { dateStyle: 'short' })
const inOneLine = names => new Intl.ListFormat(language).format(names)

const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const group = (title, ...rows) => make('section', { className: 'set-group' }, make('h4', {}, title), panel(...rows))
const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const passwordField = (label, properties) => make('input', { type: 'password', 'aria-label': label, placeholder: label, ...properties })
const asField = field => make('label', { className: 'glass-search' }, field)

const fileAt = path => {
  const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
  file.initWithPath(path)
  return file
}
/** The folder with this file in it, where that can be shown. */
const reveal = path => fileAt(path).reveal()

/* ---- Choosing files */

const { filterAll, modeOpen, modeSave, returnCancel } = Ci.nsIFilePicker

async function choose(mode, name) {
  const { lastCopy } = lazy.copies
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, words.title, mode)
  picker.appendFilter(words.title, '*.html')
  if (mode === modeOpen) picker.appendFilters(filterAll)
  else Object.assign(picker, { defaultString: name, defaultExtension: 'html' })
  const last = lastCopy()?.path
  const folder = last && (await IOUtils.exists(PathUtils.parent(last)).catch(() => false)) ? fileAt(PathUtils.parent(last)) : Services.dirsvc.get('Docs', Ci.nsIFile)
  picker.displayDirectory = folder
  return (await new Promise(resolve => picker.open(resolve))) === returnCancel ? null : picker.file.path
}

/* ---- The window */

/** With `path` it begins with that file. */
function fill(win, path) {
  const { signal } = win.closed
  const { copies, people } = lazy
  const head = make('div', {}, make('h3'), make('p'))
  const place = pressOnce(make('div', { className: 'moving' }), signal)
  win.body.classList.add('moving-body')
  win.body.append(make('header', {}, iconTile('archive'), head), place)

  function show([title, hint], ...parts) {
    if (signal.aborted) return
    head.children[0].textContent = title
    head.children[1].textContent = hint
    place.replaceChildren(...parts.filter(Boolean))
    win.body.scrollTop = 0
    if (win.isInFront) win.takeKeyboard()
  }

  /* ---- What there is, and a new one */

  async function lastRow() {
    const last = copies.lastCopy()
    if (!last) return null
    const isThere = await IOUtils.exists(last.path).catch(() => false)
    return row(about(isThere ? 'circle-check' : 'circle-alert', words.last(day.format(last.when)), isThere ? last.path : words.gone), isThere ? wordButton(words.show, () => reveal(last.path)) : null)
  }

  function weeklyRow() {
    const every = copies.weekly()
    if (!every) return null
    const end = async () => {
      await copies.endWeekly()
      first()
    }
    return row(about('calendar-clock', words.every, words.everyHint(every.folder)), wordButton(words.end, end))
  }

  function newOne() {
    let isLocked = true
    let isWeekly = false
    const [one, two] = [passwordField(words.first), passwordField(words.second)]
    const wrong = make('span', { className: 'set-hint set-wrong', role: 'status' })
    const parts = about('key-round', ...words.password)
    parts.querySelector('.set-words').append(wrong)
    const password = make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, asField(one), asField(two)))
    const without = make('div', { className: 'set-row', hidden: true }, about('info', words.open))
    const lock = switchRow(about('lock', ...words.lock), value => {
      isLocked = value
      password.hidden = !value
      without.hidden = value
    })
    lock.show(isLocked)
    const weekly = copies.weekly() ? null : switchRow(about('calendar-clock', ...words.weekly), value => (isWeekly = value))
    weekly?.show(isWeekly)

    const go = wordButton(
      words.save,
      onceRead(async () => {
        const missing = isLocked && (one.value.length < SHORTEST ? [words.short, one] : one.value !== two.value ? [words.different, two] : null)
        wrong.textContent = missing ? missing[0] : ''
        if (missing) return missing[1].focus()
        const path = await choose(modeSave, `${copies.nameFor()}.html`)
        if (!path) return
        go.disabled = true
        go.textContent = words.making
        try {
          const { parts, extensions } = await copies.make(path, isLocked ? one.value : null, { isWeekly })
          const lacks = [...parts.map(name => words.parts[name]), ...extensions.map(words.things)]
          const button = [words.show, () => reveal(path)]
          if (lacks.length) say(words.lacks(inOneLine(lacks)), { picture: 'triangle-alert', stays: true, button })
          else say(words.made, { picture: 'archive', button })
          return first()
        } catch (error) {
          console.error(error)
          say(words.notMade, { picture: 'triangle-alert', stays: true })
          go.disabled = false
          go.textContent = words.save
        }
      }),
      { className: 'glass-button primary moving-go' },
    )
    for (const field of [one, two]) field.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && go.click())
    const vault = isVaultOn() ? row(about('file-lock', ...words.vault)) : null
    return [group(words.make, lock.element, password, without, vault, weekly?.element), make('div', { className: 'people-foot' }, go)]
  }

  async function first() {
    const { making, comingBack } = copies.isAllowed()
    const now = [await lastRow(), weeklyRow()].filter(Boolean)
    const bringing = comingBack && canPeople()
    show(
      words.head,
      now.length ? panel(...now) : null,
      ...(making ? newOne() : []),
      bringing ? group(words.back, row(about('history', ...words.choose), wordButton(words.chooseButton, async () => {
        const path = await choose(modeOpen)
        if (path) await opened(path)
      }))) : null,
    )
  }

  /* ---- The way back */

  async function opened(file) {
    let found
    try {
      found = await copies.look(file)
    } catch (error) {
      console.error(error)
      return say(words.why[copies.reasonOf(error)], { picture: 'triangle-alert', stays: true })
    }
    const isEmpty = await copies.hasNothing()
    let where = isEmpty ? 'here' : 'beside'
    const field = passwordField(words.itsPassword, { autofocus: true })
    const wrong = make('span', { className: 'set-hint set-wrong', role: 'status' })
    const parts = about('key-round', words.itsPassword)
    parts.querySelector('.set-words').append(wrong)
    const cards = choiceRow(
      about('monitor', words.where),
      Object.entries(words.places).map(([value, [title, note]]) => ({ value, title, note })),
      value => {
        where = value
        cards.show(value)
        foot()
      },
      { look: 'cards', label: words.where },
    )
    cards.show(where)

    const work = async () => {
      wrong.textContent = ''
      const isHere = where === 'here'
      try {
        await bringBack(file, found, field.value, isHere)
      } catch (error) {
        console.error(error)
        const reason = copies.reasonOf(error)
        if (reason !== 'password') return void say(error.isOurs ? words.failed : words.why[reason], { picture: 'triangle-alert', stays: true })
        wrong.textContent = words.why.password
        field.select()
        field.focus()
        return
      }
      if (!isHere) {
        say(words.opens, { picture: 'archive' })
        win.close()
      } else if (!people.leave()) say(words.close, { picture: 'info', stays: true })
    }
    const line = make('div', { className: 'people-foot' })
    const back = wordButton(text.cancel, first)
    const begin = async () => {
      back.disabled = true
      line.replaceChildren(back, make('span', { className: 'set-hint', role: 'status' }, words.bringing))
      await work()
      back.disabled = false
      foot()
    }
    /** Whoever loses something is asked once more. */
    const foot = () => line.replaceChildren(back, where === 'here' && !isEmpty ? sureButton(words.bring, words.sure, begin) : wordButton(words.bring, onceRead(begin), { className: 'glass-button primary moving-go' }))
    foot()
    field.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && [...line.querySelectorAll('button')].at(-1).click())
    show(
      [words.opened(minute.format(found.when)), words.from(found.computer, found.name)],
      found.isLocked ? panel(make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, asField(field)))) : null,
      panel(cards.element),
      line,
    )
  }

  if (path) opened(path).then(() => place.children.length || first())
  else first().catch(console.error)
}

/** Makes a browser out of this file and opens it. Somebody who takes the place of this person is called what they are called. */
async function bringBack(file, { when }, password, isHere) {
  const { copies, people } = lazy
  const { fill: fillFolder, end, name, look } = await copies.unpack(file, password)
  try {
    const all = await people.everybody()
    const [mine, taken] = [people.me(), new Set(all.map(one => one.name))]
    const free = wanted => (taken.has(wanted) ? `${wanted} ${all.length + 1}` : wanted)
    const who = isHere ? (mine ?? { name: name ?? words.me, look: look ?? 'blue' }) : { name: free(name ?? words.called(shortDay.format(when))), look: look ?? 'green' }
    const me = { name: words.me, look: 'blue' }
    const one = await people.add({ ...who, picture: await pictureOf(who), fill: folder => fillFolder(folder, { isHere }), isInstead: isHere }, all.length ? undefined : { ...me, picture: await pictureOf(me) })
    await people.open(one)
  } catch (error) {
    throw Object.assign(new Error('It could not be made', { cause: error }), { isOurs: true })
  } finally {
    await end()
  }
}

const copies = { id: 'copies', title: words.title, icon: 'archive', size: { width: 620, height: 640 }, place: inTheMiddle }

/** Opens it, with a file if one was chosen already. */
export const openCopies = path => openWindow({ ...copies, fill: win => fill(win, path) }, { anew: Boolean(path) })

/** Goes on with the copies of every week, and says when one could not be made. */
export function buildCopies() {
  // Without any the module for them is not even read.
  if (Services.prefs.prefHasUserValue('custom.copies.weekly')) delayedStartupPromise.then(() => lazy.copies.followWeekly())
  hearLate('custom-copies', ({ error, folder }) => say(words.weekFailed[error](folder), { picture: 'triangle-alert', button: [text.open, () => openCopies()], stays: true, isUnasked: true }))
}
