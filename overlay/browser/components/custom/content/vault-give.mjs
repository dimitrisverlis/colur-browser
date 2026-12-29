/* What leaves the locked file: all of it for another program, or one thing for somebody else. The program for passwords writes the file itself
 * (keys/src/give.rs), and nothing of it comes here on the way. */

import { inTheMiddle } from './geometry.mjs'
import { copy, iconTile, make, wordButton } from './make.mjs'
import { about, choiceRow, pressOnce, sureButton } from './setting-rows.mjs'
import { brand, language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { askMain, reveal } from './vault-open.mjs'
import { why, words as vaultWords } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))

const WORDS = {
  el: {
    export: {
      title: 'Εξαγωγή',
      head: ['Οι κωδικοί σας είναι δικοί σας', 'Πάρτε τους όποτε θέλετε, για άλλο πρόγραμμα ή για να έχετε ένα αντίγραφο.'],
      which: 'Σε τι μορφή;',
      forms: {
        locked: ['Κλειδωμένο αντίγραφο', 'Όλα, μαζί με αρχεία και passkeys. Ανοίγει με τον ίδιο κύριο κωδικό, και σε προγράμματα σαν το KeePass.'],
        list: ['Για άλλον διαχειριστή κωδικών', 'Κωδικοί, κάρτες, διευθύνσεις και σημειώσεις, σε αρχείο που διαβάζουν σχεδόν όλοι (.json, όπως του Bitwarden).'],
        table: ['Πίνακας', 'Μόνο κωδικοί για σελίδες (.csv). Τον διαβάζουν όλοι οι browsers, και το Excel.'],
      },
      open: 'Αυτό το αρχείο δεν θα είναι κλειδωμένο. Όποιος το ανοίξει βλέπει όλους τους κωδικούς σας.',
      go: 'Επιλογή θέσης',
      confirm: 'Γράψτε τον κύριο κωδικό σας, για να είμαστε σίγουροι ότι είστε εσείς.',
      done: (shown, count) => (count === 1 ? 'Γράφτηκε, με ένα πράγμα μέσα' : `Γράφτηκαν ${shown}`),
      left: {
        others: (shown, count) => (count === 1 ? 'Μία κάρτα, διεύθυνση ή σημείωση δεν χωρά σε πίνακα και έμεινε έξω.' : `${shown} κάρτες, διευθύνσεις και σημειώσεις δεν χωρούν σε πίνακα και έμειναν έξω.`),
        files: (shown, count) => (count === 1 ? 'Ένα αρχείο έμεινε έξω.' : `${shown} αρχεία έμειναν έξω.`),
        passkeys: (shown, count) => (count === 1 ? 'Ένα passkey έμεινε έξω.' : `${shown} passkeys έμειναν έξω.`),
      },
      after: ['Σβήστε το μόλις τελειώσετε', 'Όσο υπάρχει, οι κωδικοί σας είναι ανοιχτοί για όποιον βρει το αρχείο.'],
      delete: ['Σβήστε το αρχείο', 'Ναι, να σβηστεί'],
      deleted: 'Το αρχείο σβήστηκε',
    },
    share: {
      title: 'Δώστε το σε κάποιον',
      head: name => [`Το «${name}» για κάποιον άλλον`, 'Μπαίνει μόνο του σε ένα μικρό κλειδωμένο αρχείο. Το αρχείο το στέλνετε, και τον κωδικό του τον λέτε από το τηλέφωνο.'],
      word: ['Ο κωδικός αυτού του αρχείου', 'Μόνο για αυτό. Μην τον στείλετε μαζί.'],
      others: 'Άλλες λέξεις',
      go: 'Αποθήκευση αρχείου',
      done: ['Το αρχείο είναι έτοιμο', 'Στείλτε το με email ή όπως θέλετε. Χωρίς τον κωδικό του δεν ανοίγει.'],
      still: 'Ο κωδικός του',
      message: 'Αντιγραφή οδηγιών',
      note: name => `Σου στέλνω το «${name}» σε κλειδωμένο αρχείο. Στο ${brand}: Κωδικοί, το σήμα +, «Από άλλο πρόγραμμα», «KeePass». Ανοίγει και με το KeePassXC (keepassxc.org), που είναι δωρεάν. Τον κωδικό του αρχείου θα σου τον πω εγώ.`,
      copied: 'Αντιγράφηκε, χωρίς τον κωδικό',
      passkey: 'Το passkey έμεινε έξω: η σελίδα γνωρίζει με αυτό μόνο εσάς.',
      file: 'Για σένα',
    },
    show: 'Δείτε το',
    failed: { exists: 'Εκεί δεν γίνεται. Διαλέξτε άλλον φάκελο.' },
  },
  en: {
    export: {
      title: 'Export',
      head: ['Your passwords are yours', 'Take them with you whenever you want, for another program or to have a copy.'],
      which: 'In which form?',
      forms: {
        locked: ['A locked copy', 'Everything, with files and passkeys. It opens with the same main password, also in programs such as KeePass.'],
        list: ['For another password manager', 'Passwords, cards, addresses and notes, in a file that nearly all of them read (.json, as Bitwarden writes it).'],
        table: ['A table', 'Only passwords for pages (.csv). Every browser reads it, and so does Excel.'],
      },
      open: 'This file will not be locked. Whoever opens it sees all of your passwords.',
      go: 'Choose the place',
      confirm: 'Type your main password, so that we can be sure that it is you.',
      done: (shown, count) => (count === 1 ? 'It was written, with one thing in it' : `${shown} were written`),
      left: {
        others: (shown, count) => (count === 1 ? 'One card, address or note does not fit into a table and was left out.' : `${shown} cards, addresses and notes do not fit into a table and were left out.`),
        files: (shown, count) => (count === 1 ? 'One file was left out.' : `${shown} files were left out.`),
        passkeys: (shown, count) => (count === 1 ? 'One passkey was left out.' : `${shown} passkeys were left out.`),
      },
      after: ['Delete it as soon as you are done', 'As long as it is there, your passwords lie open for whoever finds the file.'],
      delete: ['Delete the file', 'Yes, delete it'],
      deleted: 'The file was deleted',
    },
    share: {
      title: 'Give it to somebody',
      head: name => [`“${name}” for somebody else`, 'It goes alone into a small locked file. You send the file, and say its password on the phone.'],
      word: ['The password of this file', 'Only for this one. Do not send it along.'],
      others: 'Other words',
      go: 'Save the file',
      done: ['The file is ready', 'Send it by email or in any way you like. It does not open without its password.'],
      still: 'Its password',
      message: 'Copy instructions',
      note: name => `I am sending you “${name}” in a locked file. In ${brand}: Passwords, the plus sign, “From another program”, “KeePass”. It also opens with KeePassXC (keepassxc.org), which is free. I will tell you the password of the file myself.`,
      copied: 'Copied, without the password',
      passkey: 'The passkey was left out: the site knows only you by it.',
      file: 'For you',
    },
    show: 'Show it',
    failed: { exists: 'Not there. Choose another folder.' },
  },
}
const words = WORDS[language]

const number = new Intl.NumberFormat(language)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const headOf = (picture, [title, hint]) => make('header', {}, iconTile(picture), make('div', {}, make('h3', {}, title), make('p', {}, hint)))
const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const whyNot = error => words.failed[error.wrong] ?? why(error.wrong)

/** Asks where the file shall lie. Resolves with its path, or with null. */
async function choosePlace(title, name, kind) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, title, Ci.nsIFilePicker.modeSave)
  picker.defaultString = `${name.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'file'}.${kind}`
  picker.defaultExtension = kind
  picker.appendFilter(`*.${kind}`, `*.${kind}`)
  const how = await new Promise(resolve => picker.open(resolve))
  return how === Ci.nsIFilePicker.returnCancel ? null : picker.file.path
}

/* ---- All of it */

const KINDS = { locked: 'kdbx', list: 'json', table: 'csv' }

function fillExport(win) {
  const say_ = words.export
  let form = 'locked'
  const wrong = make('p', { className: 'set-hint set-wrong', role: 'status' })
  const warning = make('div', { className: 'set-panel vault-watch', hidden: true }, row(about('triangle-alert', say_.open)))
  const choice = choiceRow(
    null,
    Object.entries(say_.forms).map(([value, [title, note]]) => ({ value, title, note })),
    value => {
      form = value
      choice.show(value)
      warning.hidden = value === 'locked'
    },
    { look: 'cards', label: say_.which },
  )
  choice.show(form)
  const go = wordButton(
    say_.go,
    async () => {
      wrong.textContent = ''
      const file = await choosePlace(say_.title, vaultWords.title, KINDS[form])
      if (!file || win.closed.signal.aborted) return
      let given = null
      const isDone = await askMain(say_.title, say_.confirm, 'file-output', async password => {
        given = await lazy.vault.ask('export', { form: form === 'locked' ? null : form, file, password })
      }, whyNot)
      if (isDone && !win.closed.signal.aborted) showExported(win, form, file, given)
    },
    { className: 'glass-button primary moving-go' },
  )
  win.body.classList.add('moving-body')
  win.body.replaceChildren(headOf('file-output', say_.head), make('div', { className: 'moving' }, panel(choice.element), warning, wrong, make('div', { className: 'people-foot' }, go)))
  pressOnce(win.body, win.closed.signal)
}

function showExported(win, form, file, { things, ...left }) {
  const say_ = words.export
  const notes = Object.entries(say_.left).flatMap(([name, sentence]) => (left[name] ? [sentence(number.format(left[name]), left[name])] : []))
  const done = about('circle-check', say_.done(number.format(things), things), PathUtils.filename(file))
  done.querySelector('.set-words').append(...notes.map(note => make('span', { className: 'set-hint' }, note)))
  const after = make(
    'div',
    { className: 'set-panel vault-watch', hidden: form === 'locked' },
    row(
      about('triangle-alert', ...say_.after),
      sureButton(...say_.delete, async () => {
        await IOUtils.remove(file, { ignoreAbsent: true })
        after.remove()
        say(say_.deleted, { picture: 'trash-2' })
      }),
    ),
  )
  win.body.replaceChildren(headOf('file-output', say_.head), make('div', { className: 'moving' }, panel(row(done, wordButton(words.show, () => reveal(file)))), after, make('div', { className: 'people-foot' }, wordButton(text.close, () => win.close(), { className: 'glass-button primary moving-go' }))))
}

export async function openExport() {
  if (!(await lazy.vault.open())) return
  openWindow({ id: 'vault-export', title: words.export.title, icon: 'file-output', size: { width: 600, height: 560 }, place: inTheMiddle, isSimple: true, fill: fillExport }, { anew: true })
}

/* ---- One thing, for somebody else */

function fillShare(win, item, name) {
  const { ask } = lazy.vault
  const say_ = words.share
  const { signal } = win.closed
  const wrong = make('p', { className: 'set-hint set-wrong', role: 'status' })
  const shown = make('span', { className: 'vault-words' })
  const renew = async () => (shown.textContent = await ask('password', { words: 5, language }))
  const go = wordButton(
    say_.go,
    async () => {
      wrong.textContent = ''
      const file = await choosePlace(say_.title, `${say_.file} (${name})`, 'kdbx')
      if (!file || signal.aborted) return
      go.disabled = true
      try {
        const { passkeys } = await ask('share', { ids: [item.id], file, password: shown.textContent, name })
        if (!signal.aborted) showShared(win, name, file, shown.textContent, passkeys)
      } catch (error) {
        console.error(error)
        wrong.textContent = whyNot(error)
        go.disabled = false
      }
    },
    { className: 'glass-button primary moving-go' },
  )
  win.body.classList.add('moving-body')
  win.body.replaceChildren(headOf('send', say_.head(name)), make('div', { className: 'moving' }, panel(row(about('key-round', ...say_.word), wordButton(say_.others, renew)), row(shown)), wrong, make('div', { className: 'people-foot' }, go)))
  pressOnce(win.body, signal)
  renew().catch(error => (wrong.textContent = whyNot(error)))
}

function showShared(win, name, file, password, passkeys) {
  const say_ = words.share
  const done = about('circle-check', ...say_.done)
  if (passkeys) done.querySelector('.set-words').append(make('span', { className: 'set-hint' }, say_.passkey))
  const instructions = () => {
    copy(say_.note(name))
    say(say_.copied, { picture: 'copy' })
  }
  win.body.replaceChildren(
    headOf('send', say_.head(name)),
    make('div', { className: 'moving' }, panel(row(done, wordButton(words.show, () => reveal(file))), row(about('key-round', say_.still, password))), make('div', { className: 'people-foot' }, wordButton(say_.message, instructions), wordButton(text.close, () => win.close(), { className: 'glass-button primary moving-go' }))),
  )
}

export async function openShare(item) {
  if (!(await lazy.vault.open())) return
  const name = item.title || vaultWords.unnamed
  openWindow({ id: 'vault-share', title: words.share.title, icon: 'send', size: { width: 560, height: 460 }, place: inTheMiddle, isSimple: true, fill: win => fillShare(win, item, name) }, { anew: true })
}
