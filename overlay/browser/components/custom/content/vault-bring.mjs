/* Bringing everything over from another password program into the locked file: what to press there, the file that it writes, what came of it with
 * a way back, and that this file is deleted afterwards, because it lies open to everybody. */

import { inTheMiddle } from './geometry.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { askByItself, chooseFile, deleting, measure, waitForFile, whetherToo, workIn } from './moving-file.mjs'
import { quoted } from './browser-names.mjs'
import { about, choiceRow, pressOnce, sureButton } from './setting-rows.mjs'
import { brand, language, text } from './texts.mjs'
import { why } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  bringKeepass: 'resource://custom/vault-files.sys.mjs',
  open: 'resource://custom/vault-files.sys.mjs',
  putBack: 'resource://custom/vault-files.sys.mjs',
  takeIn: 'resource://custom/vault-files.sys.mjs',
  thingsInFile: 'resource://custom/vault-files.sys.mjs',
})

const WORDS = {
  el: {
    title: 'Από άλλο πρόγραμμα',
    head: ['Φέρτε εδώ όσα έχετε αλλού', 'Κωδικούς, κάρτες, σημειώσεις και αρχεία. Από εκεί δεν σβήνεται τίποτα.'],
    which: 'Από ποιο πρόγραμμα;',
    others: 'Άλλο',
    steps: {
      onepassword: ['Στο 1Password πατήστε τις τρεις τελείες, πάνω από τη λίστα αριστερά, και μετά «Export».', 'Διαλέξτε «1PUX», πατήστε «Export Data» και αποθηκεύστε το αρχείο στις Λήψεις.'],
      bitwarden: ['Στο Bitwarden βρείτε την εξαγωγή: «Export vault», στις ρυθμίσεις του.', 'Για τύπο αρχείου διαλέξτε «.zip», που έχει και τα συνημμένα, ή «.json». Όχι το κρυπτογραφημένο.'],
      keepass: ['Διαλέξτε το ίδιο το αρχείο του KeePass, που τελειώνει σε .kdbx. Θα ζητηθεί ο κωδικός του.'],
      others: ['Βρείτε εκεί την εξαγωγή (Export) και διαλέξτε «CSV». Το έχουν σχεδόν όλα, όπως το LastPass, το Dashlane και το Proton Pass.', 'Αποθηκεύστε το αρχείο στις Λήψεις.'],
    },
    back: 'Γυρίστε εδώ',
    waiting: 'Μόλις αποθηκευτεί, θα το βρούμε μόνοι μας.',
    choose: 'Διαλέξτε το αρχείο',
    keepass: ['Ο κωδικός αυτού του αρχείου', 'Αυτός που το ανοίγει στο KeePass.'],
    password: 'Κωδικός',
    keyFile: 'Έχει και αρχείο κλειδιού',
    go: 'Φέρτε τα',
    kinds: { login: ['κωδικός', 'κωδικοί'], card: ['κάρτα', 'κάρτες'], address: ['διεύθυνση', 'διευθύνσεις'], note: ['σημείωση', 'σημειώσεις'], ssh: ['κλειδί SSH', 'κλειδιά SSH'] },
    came: (list, count) => `${count === 1 ? 'Ήρθε' : 'Ήρθαν'} ${list}`,
    allKnown: 'Τα είχατε ήδη όλα',
    nothingCame: 'Δεν ήρθε τίποτα',
    more: (shown, count) => (count === 1 ? 'Ένα που είχατε ήδη πήρε από εκεί ό,τι του έλειπε.' : `${shown} που είχατε ήδη πήραν από εκεί ό,τι τους έλειπε.`),
    same: (shown, count) => (count === 1 ? 'Ένα το είχατε ήδη ίδιο.' : `${shown} τα είχατε ήδη ίδια.`),
    takeBack: ['Πάρτε το πίσω', 'Πάρτε τα πίσω'],
    sure: ['Ναι, να φύγει', 'Ναι, να φύγουν'],
    gone: (shown, count) => (count === 1 ? 'Έφυγε πάλι' : `Έφυγαν και τα ${shown}`),
    aside: (shown, count) => (count === 1 ? 'Ένα το είχατε στην άκρη εκεί' : `${shown} τα είχατε στην άκρη εκεί`),
    asideHint: 'Στο αρχείο (Archive) ή στα διαγραμμένα. Αν έρθουν, θα προτείνονται εδώ μαζί με τα άλλα.',
    left: {
      files: names => `Έμειναν εκεί, γιατί είναι πολύ μεγάλα: ${names}.`,
      links: (shown, count) => (count === 1 ? 'Ένας σύνδεσμος από το ένα στο άλλο δεν ήρθε.' : `${shown} σύνδεσμοι από το ένα στο άλλο δεν ήρθαν.`),
      passkeys: (shown, count) => (count === 1 ? 'Ένα passkey δεν διαβάζεται και δεν ήρθε.' : `${shown} passkeys δεν διαβάζονται και δεν ήρθαν.`),
    },
    andMore: count => ` και ${count === 1 ? 'άλλο ένα' : `άλλα ${count}`}`,
    unknown: 'Αυτό το αρχείο δεν είναι από πρόγραμμα με κωδικούς.',
    unreadable: 'Αυτό το αρχείο δεν διαβάζεται. Βγάλτε το ξανά από το άλλο πρόγραμμα.',
    locked: 'Αυτό το αρχείο το κλείδωσε το ίδιο το Bitwarden. Βγάλτε το ξανά ως «.json», χωρίς κρυπτογράφηση.',
    openFirst: name => ['Το αρχείο διαβάστηκε. Μένει ένα βήμα', `Γράψτε τον κύριο κωδικό που φτιάξατε στον ${brand}${name ? `, όχι αυτόν του ${name}` : ''}. Μετά μπαίνουν όλα εδώ.`],
    closed: 'Οι κωδικοί σας έμειναν κλειδωμένοι, και δεν ήρθε τίποτα.',
  },
  en: {
    title: 'From another program',
    head: ['Bring everything here that you have elsewhere', 'Passwords, cards, notes and files. Nothing is deleted there.'],
    which: 'From which program?',
    others: 'Another one',
    steps: {
      onepassword: ['In 1Password press the three dots above the list on the left, then “Export”.', 'Choose “1PUX”, press “Export Data”, and save the file among your downloads.'],
      bitwarden: ['In Bitwarden look for “Export vault”, in its settings.', 'As the kind of file choose “.zip”, which has the attachments too, or “.json”. Not the encrypted one.'],
      keepass: ['Choose the file of KeePass itself. Its name ends in .kdbx, and it will ask for its password.'],
      others: ['Look there for a way to export, and choose “CSV”. Nearly all of them have it, such as LastPass, Dashlane and Proton Pass.', 'Save the file among your downloads.'],
    },
    back: 'Come back here',
    waiting: 'We will find the file as soon as it is saved.',
    choose: 'Choose the file',
    keepass: ['The password of this file', 'The one that opens it in KeePass.'],
    password: 'Password',
    keyFile: 'It has a key file too',
    go: 'Bring them',
    kinds: { login: ['password', 'passwords'], card: ['card', 'cards'], address: ['address', 'addresses'], note: ['note', 'notes'], ssh: ['SSH key', 'SSH keys'] },
    came: list => `${list} came over`,
    allKnown: 'You had all of them already',
    nothingCame: 'Nothing came over',
    more: (shown, count) => (count === 1 ? 'One that you had already has got from there what it lacked.' : `${shown} that you had already have got from there what they lacked.`),
    same: (shown, count) => (count === 1 ? 'You had one of them already.' : `You had ${shown} of them already.`),
    takeBack: ['Take it back', 'Take them back'],
    sure: ['Yes, remove it', 'Yes, remove them'],
    gone: (shown, count) => (count === 1 ? 'It is gone again' : `All ${shown} are gone again`),
    aside: (shown, count) => (count === 1 ? 'You had put one of them away there' : `You had put ${shown} of them away there`),
    asideHint: 'In the archive, or among the deleted ones. If they come they are suggested here like the others.',
    left: {
      files: names => `These are too large and have stayed there: ${names}.`,
      links: (shown, count) => (count === 1 ? 'One link from one of them to another did not come.' : `${shown} links from one of them to another did not come.`),
      passkeys: (shown, count) => (count === 1 ? 'One passkey cannot be read and did not come.' : `${shown} passkeys cannot be read and did not come.`),
    },
    andMore: count => ` and ${count} more`,
    unknown: 'This file is not from a program for passwords.',
    unreadable: 'This file cannot be read. Export it once more from the other program.',
    locked: 'Bitwarden itself has locked this file. Export it once more as “.json”, without encryption.',
    openFirst: name => ['The file has been read. One step is left', `Type the main password that you made in ${brand}${name ? `, not the one of ${name}` : ''}. Then everything comes in.`],
    closed: 'Your passwords have stayed locked, and nothing came over.',
  },
}
const words = WORDS[language]

const number = new Intl.NumberFormat(language)
const forCount = ([one, many], count) => (count === 1 ? one : many)
const sentence = (say, count) => (count ? say(number.format(count), count) : null)
const and = new Intl.ListFormat(language)

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows)

/* ---- What came of it */

function telling(picture, title, notes = []) {
  const line = about(picture, title)
  line.querySelector('.set-words').append(...notes.filter(Boolean).map(note => make('span', { className: 'set-hint' }, note)))
  return line
}

/** What stays behind, in sentences. */
function whatIsLeft({ files = [], links, passkeys }) {
  const names = files.slice(0, 4).map(name => quoted(name, { isFile: true })).join(', ') + (files.length > 4 ? words.andMore(files.length - 4) : '')
  return [files.length ? words.left.files(names) : null, sentence(words.left.links, links), sentence(words.left.passkeys, passkeys)].filter(Boolean)
}

/** One row about what has come, with a button that takes it back. */
function resultRow({ added, more, same, kinds }, notes) {
  const count = added.length
  const list = and.format(Object.entries(words.kinds).flatMap(([kind, names]) => (kinds[kind] ? [`${number.format(kinds[kind])} ${forCount(names, kinds[kind])}`] : [])))
  const isGood = count + more + same > 0
  const title = count ? words.came(list, count) : more ? sentence(words.more, more) : same ? words.allKnown : words.nothingCame
  const line = telling(isGood ? 'circle-check' : 'info', title, [count ? sentence(words.more, more) : null, count || more ? sentence(words.same, same) : null, ...notes])
  const element = row(line)
  if (count) {
    element.append(
      sureButton(forCount(words.takeBack, count), forCount(words.sure, count), async () => element.replaceChildren(telling('undo-2', words.gone(number.format(await lazy.putBack(added)), count))), { danger: false, line }),
    )
  }
  return element
}

const PROGRAMS = { onepassword: '1Password', bitwarden: 'Bitwarden', keepass: 'KeePass' }
/** The locked file is asked for its password in the middle of this. Somebody who has just come from another program would take that for a question about the
 * password that they have there. */
const openFirst = from => lazy.open(words.openFirst(PROGRAMS[from]))

/** Puts these into the locked file, which is opened first if it has to be. Gives back in `all` a panel that says what came of it, or in `why` why
 * nothing did. When they come from a `file` it can be deleted from there: { path, state, anew } as in moving-file.mjs. */
export async function bringThings({ from, things, aside = [], left = {} }, file) {
  if (!(await openFirst(from))) return { why: words.closed }
  const all = panel()
  const line = file ? deleting(file) : null
  const notes = whatIsLeft(left)
  let isAsideOpen = aside.length > 0
  const look = () => line?.warn(notes.length > 0 || isAsideOpen)
  const rows = [resultRow(await lazy.takeIn(things), notes)]
  const draw = question => {
    look()
    all.replaceChildren(...[...rows, question, line?.element].filter(Boolean))
  }
  const question = aside.length
    ? whetherToo(words.aside(number.format(aside.length), aside.length), words.asideHint, aside.length, async () => {
        rows.push(resultRow(await lazy.takeIn(aside), []))
        isAsideOpen = false
        draw()
      })
    : null
  draw(question)
  return { all }
}

/** Asks for the password of a file of KeePass, and then brings what is in it. */
function askKeepass(path) {
  const all = panel()
  const wrong = make('span', { className: 'set-hint set-wrong', role: 'status' })
  const password = make('input', { type: 'password', placeholder: words.password, 'aria-label': words.password, autocomplete: 'off', autofocus: true })
  let keyFile = null
  const key = wordButton(words.keyFile, async () => {
    keyFile = await chooseFile('keyFile')
    key.textContent = keyFile ? PathUtils.filename(keyFile) : words.keyFile
  })
  const go = wordButton(
    words.go,
    async () => {
      if (!password.value && !keyFile) return password.focus()
      go.disabled = true
      wrong.textContent = ''
      try {
        if (!(await openFirst('keepass'))) throw Object.assign(new Error('Locked'), { wrong: 'closed' })
        return all.replaceChildren(resultRow(await lazy.bringKeepass(path, password.value || null, keyFile), []))
      } catch (error) {
        console.error(error)
        wrong.textContent = error.wrong === 'closed' ? words.closed : error.wrong === 'damaged' ? words.unreadable : why(error.wrong)
        go.disabled = false
        return password.focus()
      }
    },
    { className: 'glass-button primary' },
  )
  password.addEventListener('keydown', ({ key: pressed, repeat, isComposing }) => pressed === 'Enter' && !repeat && !isComposing && go.click())
  const parts = about('file-lock', ...words.keepass)
  parts.querySelector('.set-words').append(wrong)
  const first = make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, make('label', { className: 'glass-search' }, password)))
  all.append(first, make('div', { className: 'set-row' }, make('span', { className: 'set-actions' }, key, go)))
  return all
}

/** Brings what is in the file at `path`, as bringThings. `anew` does the same once more when the file has changed since. */
export async function bringVaultPath(path, { anew }) {
  let found = null
  const { state } = await measure(path)
  try {
    found = await lazy.thingsInFile(path)
  } catch (error) {
    console.error(error)
    return { why: words.unreadable }
  }
  if (!found) return { why: words.unknown }
  if (found.from === 'locked') return { why: words.locked }
  return found.from === 'keepass' ? { all: askKeepass(path) } : bringThings(found, { path, state, anew })
}

/* ---- The window */

const CHOICES = { ...PROGRAMS, others: words.others }

function fill(win) {
  const { body, closed } = win
  const { signal } = closed
  const problem = make('p', { className: 'moving-problem', role: 'alert', hidden: true })
  const place = pressOnce(make('div', { className: 'moving', role: 'status' }), signal)
  const done = new AbortController()
  const work = workIn(win, 'vault', {
    place,
    problem,
    show(results) {
      done.abort()
      which.element.parentElement.hidden = true
      place.replaceChildren(...results)
      if (win.isInFront) win.takeKeyboard()
    },
  })
  let from = 'onepassword'
  const step = (...parts) => make('li', {}, make('div', {}, ...parts))
  const draw = () =>
    place.replaceChildren(
      make(
        'ol',
        { className: 'moving-steps' },
        ...words.steps[from].map(words => step(make('p', {}, words))),
        step(from === 'keepass' ? null : make('strong', {}, words.back), from === 'keepass' ? null : make('p', { className: 'set-hint' }, words.waiting), wordButton(words.choose, choose, { className: from === 'keepass' ? 'glass-button primary' : 'glass-button' })),
      ),
    )
  const which = choiceRow(
    about('app-window', words.which),
    Object.entries(CHOICES).map(([value, title]) => ({ value, title })),
    value => {
      from = value
      which.show(value)
      if (!work.isInUse()) draw()
    },
    { label: words.which },
  )
  which.show(from)

  const bring = path => work.next(() => bringVaultPath(path, { anew: () => bring(path) }))
  async function choose() {
    const path = await chooseFile('vault')
    if (path && !signal.aborted) bring(path)
  }

  body.classList.add('moving-body')
  body.append(make('header', {}, iconTile('download'), make('div', {}, make('h3', {}, words.head[0]), make('p', {}, words.head[1]))), problem, Object.assign(panel(which.element), { className: 'set-panel vault-which' }), place)
  draw()
  waitForFile('vault', body, { ask: found => askByItself(win, place, found), take: bring, back: draw, isBusy: work.isBusy }, AbortSignal.any([signal, done.signal]))
}

export const openBring = () => openWindow({ id: 'vault-bring', title: words.title, icon: 'download', size: { width: 640, height: 560 }, place: inTheMiddle, isSimple: true, fill }, { anew: true })
export const bringWords = [words.title, text.open]
