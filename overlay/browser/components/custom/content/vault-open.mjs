/* Opening the locked passwords, and beginning with them: the main password, where the file lies, and that everything from the browser comes into
 * it. Whoever does not want them any more gets the passwords for pages back into the browser. */

import { inTheMiddle } from './geometry.mjs'
import { openUnder, part } from './list.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { about, choiceRow, onceRead, pressOnce, switchRow, words as settingWords } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openSheet } from './vault-sheet.mjs'
import { why, words } from './vault-words.mjs'
import { openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  cloudState: 'resource://custom/cloud.sys.mjs',
  fetchTo: 'resource://custom/vault-cloud.sys.mjs',
  moveBack: 'resource://custom/vault-move.sys.mjs',
  signOut: 'resource://custom/vault-cloud.sys.mjs',
  startSync: 'resource://custom/vault-cloud.sys.mjs',
  leaveWaiting: 'resource://custom/vault-move.sys.mjs',
  me: 'resource://custom/people.sys.mjs',
  moveIn: 'resource://custom/vault-move.sys.mjs',
  noteAsked: 'resource://custom/vault-move.sys.mjs',
  takeWaiting: 'resource://custom/vault-move.sys.mjs',
  waiting: 'resource://custom/vault-move.sys.mjs',
  waitingIn: 'resource://custom/vault-move.sys.mjs',
})

const passwordField = (label, properties) => make('input', { type: 'password', 'aria-label': label, placeholder: label, ...properties })
const asField = field => make('label', { className: 'glass-search' }, field)
const wrongLine = () => make('span', { className: 'set-hint set-wrong', role: 'status' })
const panel = (...rows) => make('div', { className: 'set-panel' }, ...rows.filter(Boolean))
const fieldRow = (parts, wrong, ...fields) => {
  parts.querySelector('.set-words').append(wrong)
  return make('div', { className: 'set-row', dataset: { look: 'field' } }, parts, make('span', { className: 'set-field' }, ...fields))
}
const onEnter = (field, press) => field.addEventListener('keydown', ({ key, repeat, isComposing }) => key === 'Enter' && !repeat && !isComposing && press())
const headOf = (picture, [title, hint]) => make('header', {}, iconTile(picture), make('div', {}, make('h3', {}, title), make('p', {}, hint)))

/* ---- The lock */

/** Somebody may type a large letter or an accent where there is none, and more than one space. */
const plainly = typed => typed.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ')

/** Does something with a main password, and once more with how the six words stand in a new one when that was not right. Gives back the password
 * that was. */
async function asTyped(password, work) {
  try {
    await work(password)
    return password
  } catch (error) {
    const plain = plainly(password)
    if (error.wrong !== 'password' || plain === password) throw error
    await work(plain)
    return plain
  }
}

/** `done` hears whether it is open when the window goes. */
function fillLock(win, done) {
  const { ask, isOpen, state } = lazy.vault
  const { unlock } = words
  const wrong = wrongLine()
  const field = passwordField(unlock.field, { autofocus: true, autocomplete: 'off' })
  const more = make('div', { className: 'people-foot', hidden: true })
  const finish = () => {
    done(true)
    win.close()
  }
  /** What the password is for: the file that lies there, or what was there before somebody else has put that one in its place. */
  let way = 'unlock'
  const begin = async how => {
    if (!field.value) return field.focus()
    go.disabled = true
    more.hidden = true
    wrong.textContent = ''
    try {
      await asTyped(field.value, password => ask(way, { password, ...how }))
      if (way === 'restore') say(unlock.isBack, { picture: 'circle-check' })
      return finish()
    } catch (error) {
      console.error(error)
      if (way === 'unlock' && OTHERS[error.wrong]) OTHERS[error.wrong]()
      else {
        wrong.textContent = why(error.wrong)
        field.select()
      }
      go.disabled = false
      return field.focus()
    }
  }
  const go = wordButton(unlock.go, () => begin(), { className: 'glass-button primary moving-go' })
  const offer = (sentence, ...buttons) => {
    wrong.textContent = sentence
    more.replaceChildren(...buttons)
    more.hidden = false
  }
  /** The file can lie where others write too (docs/passwords.md). So nobody takes another one for theirs without having been asked. */
  const OTHERS = {
    // It was the right one until now.
    otherPassword() {
      const mine = () => {
        way = 'restore'
        begin()
      }
      offer(unlock.changed, wordButton(unlock.notMe, onceRead(mine)))
      field.select()
    },
    stranger() {
      const no = () => {
        way = 'restore'
        more.hidden = true
        wrong.textContent = unlock.before
        field.value = ''
        field.focus()
      }
      offer(unlock.stranger, wordButton(text.no, no), wordButton(unlock.byMe, onceRead(() => begin({ whose: 'theirs' }))))
    },
  }
  const hello = async () => {
    wrong.textContent = ''
    try {
      await ask('hello')
      finish()
    } catch (error) {
      console.error(error)
      wrong.textContent = error.wrong === 'locked' ? unlock.locked : error.wrong === 'otherPassword' ? unlock.other : why(error.wrong)
    }
  }
  onEnter(field, () => go.click())
  const canHello = state()?.hello.on
  win.body.classList.add('moving-body')
  win.body.append(headOf('lock', unlock.head), make('div', { className: 'moving' }, panel(fieldRow(about('key-round', unlock.field), wrong, asField(field))), more, make('div', { className: 'people-foot' }, canHello ? wordButton(unlock.hello, hello) : null, go)))
  // Whoever has chosen that wants it at once, without a press.
  if (canHello) hello()
  // It can also be opened elsewhere meanwhile, for example from the picture beside the clock.
  const look = () => isOpen() && finish()
  Services.obs.addObserver(look, lazy.vault.CHANGED)
  win.closed.signal.addEventListener('abort', () => {
    Services.obs.removeObserver(look, lazy.vault.CHANGED)
    done(isOpen())
  })
}

/** Asks for the main password. Resolves with whether the passwords are open afterwards. */
export const askToOpen = () =>
  new Promise(resolve => {
    openWindow({ id: 'vault-lock', title: words.unlock.title, icon: 'lock', size: { width: 480, height: 330 }, place: inTheMiddle, isSimple: true, fill: win => fillLock(win, resolve) }, { anew: true })
  })

/* ---- The beginning */

const SHORTEST = 10
const WORDS = 6

const { filterAll, modeOpen, modeSave, returnCancel } = Ci.nsIFilePicker
async function choose(mode, name) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, words.file, mode)
  picker.appendFilter(words.file, '*.kdbx')
  if (mode === modeOpen) picker.appendFilters(filterAll)
  else Object.assign(picker, { defaultString: name, defaultExtension: 'kdbx' })
  return (await new Promise(resolve => picker.open(resolve))) === returnCancel ? null : picker.file.path
}

/** What the file is called, with the name of this person when several use this browser. */
const usualName = () => `${[words.title, lazy.me()?.name.replace(/[\\/:*?"<>|]/g, ' ').trim()].filter(Boolean).join(' ')}.kdbx`

/** In the documents, where people look for what is theirs, and which many of them keep in a cloud already: a `free` name there, and the newest
 * one that is `there` from before. */
async function usualPlace() {
  const folder = Services.dirsvc.get('Docs', Ci.nsIFile).path
  const name = usualName().slice(0, -'.kdbx'.length)
  for (let count = 1, there = null; ; count++) {
    const free = PathUtils.join(folder, `${count === 1 ? name : `${name} ${count}`}.kdbx`)
    if (count > 99 || !(await IOUtils.exists(free))) return { free, there }
    there = free
  }
}

async function fillBegin(win) {
  const { ask, state } = lazy.vault
  const { begin } = words
  const { signal } = win.closed
  win.body.classList.add('moving-body')
  await ask('state')
  const [count, ready, usual, { places }] = await Promise.all([lazy.waitingIn(), ask('password', { words: WORDS, language }), usualPlace(), lazy.cloudState()])
  if (signal.aborted) return
  /** A copy of everything has brought it along, and it only needs its password. */
  const brought = lazy.waiting()

  let way = 'words'
  let shown = ready
  let path = usual.free
  let isTaken = false
  let wantsHello = Boolean(state()?.hello.can)
  const wrong = wrongLine()
  const list = make('code', { className: 'vault-words' }, shown)
  const others = wordButton(begin.others, async () => {
    shown = await ask('password', { words: WORDS, language })
    list.textContent = shown
  })
  const [first, again] = [passwordField(begin.first), passwordField(begin.again)]
  const ready_ = make('div', { className: 'set-row vault-ready' }, list, others)
  const typed = fieldRow(about('key-round', begin.again, begin.againHint), wrong, asField(first), asField(again))
  const ways = choiceRow(about('lock', ...begin.word), Object.entries(begin.ways).map(([value, [title, note]]) => ({ value, title, note })), setWay, { look: 'cards', label: begin.word[0] })
  function setWay(value) {
    way = value
    ways.show(value)
    ready_.hidden = value !== 'words'
    first.parentElement.hidden = value === 'words'
    wrong.textContent = ''
  }
  setWay(way)

  const where = about('folder-open', begin.place[0], path)
  const setPath = (value, taken = false) => {
    path = value
    isTaken = taken
    where.querySelector('.set-hint').textContent = value
  }
  const place = make(
    'div',
    { className: 'set-row' },
    where,
    wordButton(text.choose, async () => {
      const chosen = await choose(modeSave, usualName())
      if (chosen) setPath(chosen)
    }),
  )
  const have = make(
    'div',
    { className: 'set-row' },
    about('file-lock', begin.have, usual.there ? begin.haveThere(PathUtils.filename(usual.there)) : begin.haveHint),
    make(
      'span',
      { className: 'set-actions' },
      usual.there ? wordButton(begin.haveOther, openOther) : null,
      wordButton(text.open, () => (usual.there ? openOld(usual.there) : openOther())),
    ),
  )
  async function openOther() {
    const chosen = await choose(modeOpen)
    if (chosen) openOld(chosen)
  }
  /** On another computer it goes to a cloud already (vault-cloud.mjs). */
  const there = make('div', { className: 'set-row' }, about('cloud', ...begin.cloud))
  const connect = wordButton(begin.connect, () => openUnder(connect, [part({ id: 'places', lines: places.map(name => ({ icon: 'cloud', words: { google: 'Google Drive', microsoft: 'OneDrive', dropbox: 'Dropbox' }[name], press: () => fetchFrom(name) })) })]))
  there.append(connect)
  async function fetchFrom(name) {
    const { askToSignIn } = await import('./vault-cloud.mjs')
    if (!(await askToSignIn(name, win))) return
    try {
      const { free } = await usualPlace()
      if (await lazy.fetchTo(free)) return openOld(free)
      say(begin.notThere, { picture: 'info', stays: true })
    } catch (error) {
      console.error(error)
      say(begin.notFetched, { picture: 'triangle-alert' })
    }
  }
  const hello = switchRow(about('fingerprint', ...begin.hello), value => (wantsHello = value))
  hello.show(wantsHello)

  /** What stands in the fields, or nothing when it cannot be right. */
  function password() {
    const isWords = way === 'words'
    const [wanted, said] = isWords ? [shown, plainly(again.value)] : [first.value, again.value]
    if (!isWords && wanted.length < SHORTEST) return void (first.focus(), (wrong.textContent = begin.short))
    if (wanted !== said) return void (again.focus(), (wrong.textContent = begin.different))
    return wanted
  }

  const go = wordButton(
    begin.go,
    onceRead(async () => {
      wrong.textContent = ''
      const word = isTaken ? again.value : password()
      if (!word) return
      go.disabled = true
      go.textContent = begin.making
      try {
        const right = isTaken
          ? await asTyped(word, password => (brought ? lazy.takeWaiting(password, usual.free) : ask('take', { file: path, password })))
          : await ask('create', { file: path, password: word, name: words.title }).then(() => word)
        await lazy.moveIn()
        lazy.startSync().catch(console.error)
        if (wantsHello) await ask('helloOn', { password: right }).catch(console.error)
        say(begin.done, { picture: 'circle-check' })
        win.close()
        const { openVault } = await import('./vault.mjs')
        await openVault()
        // Nobody can help when it is forgotten.
        if (!isTaken) openSheet(right)
      } catch (error) {
        console.error(error)
        go.disabled = false
        go.textContent = begin.go
        if (error.wrong === 'exists') wrong.textContent = begin.exists
        else if (error.wrong === 'password') wrong.textContent = words.unlock.wrong.password
        else say(begin.failed, { picture: 'triangle-alert', stays: true })
      }
    }),
    { className: 'glass-button primary moving-go' },
  )
  for (const field of [first, again]) onEnter(field, () => go.click())

  const parts = pressOnce(make('div', { className: 'moving' }), signal)
  const foot = make('div', { className: 'people-foot' }, go)
  parts.append(...[panel(ways.element, ready_, typed), panel(place, state()?.hello.can ? hello.element : null, have, places.length ? there : null), count ? make('p', { className: 'set-hint' }, begin.come(count)) : null, foot].filter(Boolean))
  win.body.append(headOf('key-round', brought ? begin.brought : begin.about), parts)
  if (brought) {
    openOld(brought.file)
    lazy.noteAsked()
    foot.prepend(
      wordButton(begin.anew, async () => {
        await lazy.leaveWaiting(usual.free)
        say(begin.kept(PathUtils.filename(usual.free)), { picture: 'file-lock', stays: true })
        openBegin()
      }),
    )
  }

  /** One that is there already needs only its password. */
  function openOld(file) {
    setPath(file, true)
    first.parentElement.hidden = true
    wrong.textContent = ''
    typed.querySelector('strong').textContent = words.unlock.field
    typed.querySelector('.set-hint').textContent = brought ? '' : file
    again.placeholder = again.ariaLabel = words.unlock.field
    parts.replaceChildren(...[panel(typed), state()?.hello.can ? panel(hello.element) : null, count ? make('p', { className: 'set-hint' }, begin.come(count)) : null, foot].filter(Boolean))
    again.focus()
  }
}

export const openBegin = () => openWindow({ id: 'vault-begin', title: words.begin.title, icon: 'key-round', size: { width: 620, height: 660 }, place: inTheMiddle, fill: win => fillBegin(win).catch(console.error) }, { anew: true })

/* ---- Small things about the main password */

/** A small window with password fields. `work` gets what was typed, and the window goes when that has worked, or with the `signal` when nobody
 * needs it any more. Resolves with whether it has. */
const askWords = ({ title, hint, picture, labels, go: label, work, signal }) =>
  new Promise(resolve => {
    if (signal?.aborted) return resolve(false)
    const fill = win => {
      signal?.addEventListener('abort', () => win.close(), { signal: win.closed.signal })
      const wrong = wrongLine()
      const fields = labels.map((one, at) => passwordField(one, { autofocus: !at }))
      const go = wordButton(
        label,
        async () => {
          wrong.textContent = ''
          go.disabled = true
          try {
            const problem = await work(...fields.map(({ value }) => value))
            if (!problem) {
              resolve(true)
              return win.close()
            }
            wrong.textContent = problem
          } catch (error) {
            console.error(error)
            wrong.textContent = why(error.wrong)
          }
          go.disabled = false
          return fields[0].focus()
        },
        { className: 'glass-button primary moving-go' },
      )
      for (const field of fields) onEnter(field, () => go.click())
      win.body.classList.add('moving-body')
      win.body.append(headOf(picture, [title, hint]), make('div', { className: 'moving' }, panel(...fields.map((field, at) => fieldRow(about('key-round', labels[at]), at ? wrongLine() : wrong, asField(field)))), make('div', { className: 'people-foot' }, go)))
      win.closed.signal.addEventListener('abort', () => resolve(false))
    }
    openWindow({ id: 'vault-ask', title, icon: picture, size: { width: 500, height: 230 + 80 * labels.length }, place: inTheMiddle, isSimple: true, fill }, { anew: true })
  })

/** Asks for the main password of another file. `work` gets it, and throws a Trouble when it is not the right one. */
export const askOther = (hint, work) => askWords({ title: words.unlock.title, hint, picture: 'key-round', labels: [words.unlock.field], go: words.next, work: typed => asTyped(typed, work).then(() => '') })

/** Some sites want to hear that it is really this person who sits here now (vault-passkeys.sys.mjs). */
export const askToProve = (site, signal) =>
  askWords({ title: words.prove.title, hint: words.prove.hint(site), picture: 'key-round', labels: [words.unlock.field], go: words.next, signal, work: typed => asTyped(typed, password => lazy.vault.ask('check', { password })).then(() => '') })

/** Only whoever knows the main password can let a finger open it. */
export async function askForHello() {
  const { title, hint } = settingWords.vaultHello
  const isOn = await askWords({ title, hint, picture: 'fingerprint', labels: [words.unlock.field], go: words.begin.go, work: typed => asTyped(typed, password => lazy.vault.ask('helloOn', { password })).then(() => '') })
  if (!isOn) throw new Error('Nobody has confirmed it')
}

export function openChange() {
  const { change, begin } = words
  return askWords({
    title: change.title,
    hint: change.hint,
    picture: 'key-round',
    labels: [change.old, change.new, change.again],
    go: change.go,
    async work(old, next, again) {
      if (next.length < SHORTEST) return begin.short
      if (next !== again) return begin.different
      if (!(await lazy.vault.open())) return words.unlock.locked
      await asTyped(old, password => lazy.vault.ask('changePassword', { old: password, new: next }))
      say(change.done, { picture: 'circle-check', button: [change.sheet, () => openSheet(next)] })
      return ''
    },
  })
}

/** The sheet for the drawer, for whoever knows what stands on it. */
export async function openSheetAgain() {
  if (!(await lazy.vault.open())) return
  const { title, hint } = settingWords.vaultSheet
  let right = ''
  const isRight = await askWords({
    title,
    hint,
    picture: 'printer',
    labels: [words.unlock.field],
    go: words.next,
    async work(typed) {
      right = await asTyped(typed, password => lazy.vault.ask('check', { password }))
      return ''
    },
  })
  if (isRight) openSheet(right)
}

/** Another program can have our keys already, or answer to ssh, and Windows lets only the first one. */
export async function lookWhetherTaken(what) {
  await new Promise(resolve => setTimeout(resolve, 600))
  const { keys, ssh } = await lazy.vault.ask('state')
  const isTaken = { keys: keys.areTaken, ssh: ssh.isTaken }[what]
  if (isTaken) say({ keys: words.keysTaken, ssh: words.sshTaken }[what], { picture: 'triangle-alert', stays: true })
}

/** In its folder, where somebody can copy it. */
export async function showFile() {
  const { file: path } = await lazy.vault.ask('state')
  const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
  file.initWithPath(path)
  file.reveal()
}

/** The passwords for pages go back into the browser, and the file stays. */
export async function endVault() {
  if (!(await lazy.vault.open())) return false
  await lazy.signOut()
  await lazy.moveBack()
  say(words.end.done, { picture: 'circle-check' })
  return true
}
