/* Keys for signing in to servers and to GitHub: making one, bringing those that lie openly in a folder, and telling Git where they are now. The
 * program that holds the locked file gives them to ssh and Git, and asks before it does (keys/src/windows/agent.rs). */

import { inTheMiddle } from './geometry.mjs'
import { copy, iconTile, make, wordButton } from './make.mjs'
import { chooseFile } from './moving-file.mjs'
import { about, listRow, pressOnce, sureButton, switchRow } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { why } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineLazyGetter(lazy, 'git', () => ChromeUtils.importESModule('resource://custom/git.sys.mjs'))

const WORDS = {
  el: {
    title: 'Κλειδί SSH',
    head: ['Για διακομιστές και για το GitHub', 'Μένει στο κλειδωμένο αρχείο. Το ssh και το Git το παίρνουν μόνο αφού σας ρωτήσουμε.'],
    new: ['Καινούριο κλειδί', 'Του τύπου που συνιστούν όλοι σήμερα (Ed25519).'],
    name: 'Όνομα, για παράδειγμα GitHub',
    make: 'Φτιάξτε το',
    file: ['Από αρχείο', 'Του OpenSSH ή του PuTTY.'],
    choose: 'Διαλέξτε το',
    found: 'Στον φάκελο .ssh',
    foundHint: 'Όποιος ανοίξει αυτά τα αρχεία μπορεί να τα χρησιμοποιήσει.',
    bring: 'Φέρτε το',
    here: 'Είναι εδώ',
    delete: 'Σβήστε το αρχείο',
    deleteSure: 'Ναι, να σβηστεί',
    deleted: 'Το αρχείο σβήστηκε',
    changed: 'Το αρχείο άλλαξε από τότε που το φέραμε, και έμεινε εκεί',
    password: name => `Το «${name}» έχει δικό του κωδικό`,
    passwordHint: 'Γράψτε τον μία φορά. Εδώ δεν θα χρειάζεται πια.',
    wrong: 'Δεν είναι αυτός ο κωδικός.',
    odd: { old: 'Είναι κλειδωμένο με παλιό τρόπο. Στο τερματικό: ssh-keygen -p -f και το όνομα του αρχείου, και δοκιμάστε ξανά.', unknown: 'Αυτό το αρχείο δεν είναι κλειδί SSH.' },
    ready: ['Το κλειδί είναι έτοιμο', 'Αυτό το κομμάτι το δίνετε στον διακομιστή ή στο GitHub, στις ρυθμίσεις του, στα «SSH keys». Δεν είναι μυστικό.'],
    copy: 'Αντιγραφή',
    copied: 'Αντιγράφηκε',
    git: {
      title: 'Ρύθμιση του Git',
      head: ['Να παίρνει το Git τα κλειδιά από εδώ', 'Αλλάζει μόνο τις δικές σας ρυθμίσεις του Git.'],
      none: ['Δεν βρέθηκε Git σε αυτόν τον υπολογιστή', 'Εγκαταστήστε το και ανοίξτε ξανά αυτό το παράθυρο.'],
      noSsh: ['Λείπει το ssh των Windows', 'Προσθέστε το «OpenSSH Client» από τις Ρυθμίσεις των Windows, στις Προαιρετικές δυνατότητες, και ανοίξτε ξανά αυτό το παράθυρο.'],
      sign: ['Και υπογραφή σε κάθε αλλαγή', 'Το GitHub δείχνει δίπλα της «Verified».'],
      which: 'Με ποιο κλειδί;',
      change: 'Τι θα γραφτεί',
      now: value => (value === null ? 'τώρα: τίποτα' : `τώρα: ${value}`),
      same: 'είναι ήδη έτσι',
      go: 'Αλλάξτε τα',
      done: 'Το Git παίρνει τα κλειδιά από εδώ',
      back: 'Όπως ήταν πριν',
      isBack: 'Οι ρυθμίσεις του Git είναι όπως ήταν πριν',
      failed: 'Το Git δεν δέχτηκε την αλλαγή, και έμειναν όλα όπως ήταν',
    },
  },
  en: {
    title: 'SSH key',
    head: ['For servers and for GitHub', 'It stays in the locked file. ssh and Git get it only after we have asked you.'],
    new: ['A new key', 'Of the kind that everybody recommends today (Ed25519).'],
    name: 'Name, for example GitHub',
    make: 'Make it',
    file: ['From a file', 'Of OpenSSH or of PuTTY.'],
    choose: 'Choose it',
    found: 'In the folder .ssh',
    foundHint: 'Whoever opens these files can use them.',
    bring: 'Bring it',
    here: 'It is here',
    delete: 'Delete the file',
    deleteSure: 'Yes, delete it',
    deleted: 'The file has been deleted',
    changed: 'The file has changed since it was brought here, and has stayed there',
    password: name => `“${name}” has a password of its own`,
    passwordHint: 'Type it once. Here it is not needed any more.',
    wrong: 'This is not the password.',
    odd: { old: 'It is locked in an old way. In a terminal: ssh-keygen -p -f and the name of the file, then try again.', unknown: 'This file is no SSH key.' },
    ready: ['The key is ready', 'This part goes to the server, or to GitHub, in its settings at “SSH keys”. It is no secret.'],
    copy: 'Copy',
    copied: 'Copied',
    git: {
      title: 'Set up Git',
      head: ['Let Git take the keys from here', 'It changes only your own settings of Git.'],
      none: ['There is no Git on this computer', 'Install it and open this window again.'],
      noSsh: ['The ssh of Windows is missing', 'Add “OpenSSH Client” in the Settings of Windows, in Optional features, and open this window again.'],
      sign: ['And sign every change', 'GitHub shows “Verified” beside it.'],
      which: 'With which key?',
      change: 'What will be written',
      now: value => (value === null ? 'now: nothing' : `now: ${value}`),
      same: 'it is like that already',
      go: 'Change them',
      done: 'Git takes the keys from here',
      back: 'As it was before',
      isBack: 'The settings of Git are as they were before',
      failed: 'Git did not take the change, and everything has stayed as it was',
    },
  },
}
const words = WORDS[language]

const row = (...parts) => make('div', { className: 'set-row' }, ...parts)
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const actions = (...buttons) => make('span', { className: 'set-actions' }, ...buttons)
const asField = field => make('label', { className: 'glass-search' }, field)
const headOf = (picture, [title, hint]) => make('header', {}, iconTile(picture), make('div', {}, make('h3', {}, title), make('p', {}, hint)))

/* ---- Keys that lie openly in a folder */

const BEGINNINGS = [/^-----BEGIN [A-Z ]*PRIVATE KEY-----/, /^PuTTY-User-Key-File-/]

/** By this somebody can tell whether a file is still the same. The part for others beside it stays there: ssh can need it to choose the right key. */
const sumOf = path => IOUtils.computeHexDigest(path, 'sha256').catch(() => null)

/** Where ssh keeps them, with the names of the files that begin like a key. Nothing else of them is read here. */
async function keysThere() {
  const folder = PathUtils.join(lazy.vault.homeOf(), '.ssh')
  const found = []
  for (const path of await IOUtils.getChildren(folder, { ignoreAbsent: true }).catch(() => [])) {
    const { type, size } = await IOUtils.stat(path)
    if (type !== 'regular' || size > 1 << 20) continue
    const first = String.fromCharCode(...(await IOUtils.read(path, { maxBytes: 60 })))
    if (BEGINNINGS.some(one => one.test(first))) found.push(path)
  }
  return found.sort()
}

/* ---- The window */

function fill(win) {
  const { ask, open } = lazy.vault
  const { signal } = win.closed
  const place = pressOnce(make('div', { className: 'moving' }), signal)
  win.body.classList.add('moving-body')
  win.body.append(headOf('file-lock', words.head), place)

  /** The part that others may see, to be given away. */
  const publicRow = key =>
    make(
      'div',
      { className: 'set-row vault-given', dataset: { look: 'field' } },
      about('circle-check', ...words.ready),
      make('code', { className: 'vault-words vault-public' }, key),
      wordButton(words.copy, () => {
        copy(key)
        say(words.copied, { picture: 'copy' })
      }),
    )

  /** Brings the key in this file, and asks for its password if it has one. Gives back what others may see of it, or nothing. */
  async function bring(path, line) {
    if (!(await open())) return null
    const title = PathUtils.filename(path)
    const wrong = make('span', { className: 'set-hint set-wrong', role: 'status' })
    try {
      return (await ask('sshRead', { file: path, title })).public
    } catch (error) {
      if (error.wrong !== 'locked') {
        say(words.odd[error.why] ?? why(error.wrong), { picture: 'triangle-alert', stays: true })
        return null
      }
    }
    return new Promise(resolve => {
      const field = make('input', { type: 'password', 'aria-label': words.password(title), autocomplete: 'off' })
      const parts = about('key-round', words.password(title), words.passwordHint)
      parts.querySelector('.set-words').append(wrong)
      const go = wordButton(
        words.bring,
        async () => {
          if (!field.value) return field.focus()
          try {
            const { public: key } = await ask('sshRead', { file: path, title, password: field.value })
            question.replaceWith(line)
            return resolve(key)
          } catch (error) {
            wrong.textContent = error.wrong === 'password' ? words.wrong : (words.odd[error.why] ?? why(error.wrong))
            return field.focus()
          }
        },
        { className: 'glass-button primary' },
      )
      field.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && go.click())
      const question = make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, asField(field), go))
      line.replaceWith(question)
      field.focus()
      signal.addEventListener('abort', () => resolve(null))
    })
  }

  function fileRow(path) {
    const line = row(
      about('file', PathUtils.filename(path)),
      wordButton(words.bring, async ({ currentTarget: button }) => {
        button.disabled = true
        const sum = await sumOf(path)
        const key = await bring(path, line)
        button.disabled = false
        if (!key) return
        line.replaceChildren(
          about('circle-check', PathUtils.filename(path), words.here),
          sureButton(words.delete, words.deleteSure, async () => {
            // Another key can have come under the same name meanwhile, and that one is nowhere else.
            const isSame = Boolean(sum) && (await sumOf(path)) === sum
            if (isSame) await IOUtils.remove(path)
            line.replaceChildren(about(...(isSame ? ['trash-2', words.deleted] : ['info', words.changed])))
          }),
        )
      }),
    )
    return line
  }

  const name = make('input', { type: 'text', placeholder: words.name, 'aria-label': words.name, maxlength: 80, spellcheck: 'false', autofocus: true })
  const go = wordButton(
    words.make,
    async () => {
      const title = name.value.trim()
      if (!title) return name.focus()
      if (!(await open())) return null
      try {
        const { public: key } = await ask('sshNew', { title })
        return fresh.replaceChildren(publicRow(key))
      } catch (error) {
        console.error(error)
        return say(why(error.wrong), { picture: 'triangle-alert' })
      }
    },
    { className: 'glass-button primary' },
  )
  name.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && go.click())
  const fresh = panel(make('div', { className: 'set-row', dataset: { look: 'field' } }, about('plus', ...words.new), make('span', { className: 'set-field' }, asField(name), go)))
  const chosen = row(
    about('folder-open', ...words.file),
    wordButton(words.choose, async () => {
      const path = await chooseFile('sshKey')
      const key = path && (await bring(path, chosen))
      if (key) chosen.replaceWith(publicRow(key))
    }),
  )
  place.append(fresh, panel(chosen))
  keysThere().then(all => {
    if (all.length && !signal.aborted) place.append(make('section', { className: 'set-group' }, make('h4', {}, words.found), panel(...all.map(fileRow)), make('p', { className: 'set-hint' }, words.foundHint)))
  }, console.error)
}

export const openSsh = () => openWindow({ id: 'vault-ssh', title: words.title, icon: 'file-lock', size: { width: 600, height: 520 }, place: inTheMiddle, isSimple: true, fill }, { anew: true })

/* ---- Git */

async function fillGit(win) {
  const { ask, items, open } = lazy.vault
  const { git } = lazy
  const { signal } = win.closed
  const { git: about_ } = words
  win.body.classList.add('moving-body')
  if (!(await git.findGit())) return void win.body.append(headOf('info', about_.none))
  if (!(await git.hasSsh())) return void win.body.append(headOf('info', about_.noSsh))
  if (!(await open()) || signal.aborted) return void win.close()
  const keys = await Promise.all((await items()).filter(({ kind, isGone }) => kind === 'ssh' && !isGone).map(async item => ({ title: item.title, key: (await ask('fields', { id: item.id }))['Public key']?.value })))
  const usable = keys.filter(({ key }) => key && git.plainKey(key))
  let signsWith = null
  const list = make('div', { className: 'set-panel vault-lines' })
  const go = wordButton(
    about_.go,
    async () => {
      go.disabled = true
      try {
        await git.set(git.wanted(signsWith))
        say(about_.done, { picture: 'circle-check', undo: git.putBack })
        win.close()
      } catch (error) {
        console.error(error)
        say(about_.failed, { picture: 'triangle-alert', stays: true })
        go.disabled = false
      }
    },
    { className: 'glass-button primary moving-go' },
  )
  /** Also much later, and for whoever turns the locked passwords off. */
  const back = wordButton(about_.back, async () => {
    try {
      await git.putBack()
      say(about_.isBack, { picture: 'undo-2' })
      win.close()
    } catch (error) {
      console.error(error)
      say(about_.failed, { picture: 'triangle-alert', stays: true })
    }
  })
  back.hidden = !git.canPutBack()
  /** Each line with what it will be, and what it is now. */
  async function show() {
    const wanted = git.wanted(signsWith)
    const now = await git.now(Object.keys(wanted))
    list.replaceChildren(
      ...Object.entries(wanted).map(([name, value]) =>
        make('div', { className: 'vault-line' }, make('span', { className: 'vault-label' }, name), make('span', { className: 'vault-value' }, value, make('small', { className: 'set-hint' }, now[name] === value ? about_.same : about_.now(now[name])))),
      ),
    )
    go.disabled = Object.entries(wanted).every(([name, value]) => now[name] === value)
  }
  let chosen = usable[0]?.key
  const choose = key => {
    chosen = signsWith = key
    which.show(key)
    show()
  }
  const which = listRow(about('file-lock', about_.which), () => usable.map(({ title, key }) => ({ value: key, title })), choose, { label: about_.which })
  which.element.hidden = true
  which.show(chosen)
  const sign = switchRow(about('file-pen-line', ...about_.sign), value => {
    signsWith = value ? chosen : null
    which.element.hidden = !value || usable.length < 2
    sign.show(value)
    show()
  })
  sign.show(false)
  win.body.append(headOf('git-branch', about_.head), make('div', { className: 'moving' }, usable.length ? panel(sign.element, which.element) : '', make('section', { className: 'set-group' }, make('h4', {}, about_.change), list), make('div', { className: 'people-foot' }, back, wordButton(text.cancel, () => win.close()), go)))
  await show()
}

export const openGit = () => openWindow({ id: 'vault-git', title: words.git.title, icon: 'git-branch', size: { width: 620, height: 620 }, place: inTheMiddle, isSimple: true, fill: win => fillGit(win).catch(console.error) }, { anew: true })
