/* Opening the locked passwords, and beginning with them: the main password, where the file lies, and that everything from the browser comes into
 * it. Whoever does not want them any more gets the passwords for pages back into the browser. */

import { inTheMiddle } from './geometry.mjs'
import { openUnder, part } from './list.mjs'
import { iconTile, make, wordButton } from './make.mjs'
import { isOwner } from './owner.mjs'
import { about, choiceRow, onceRead, pressOnce, sureButton, switchRow, words as settingWords } from './setting-rows.mjs'
import { language, text } from './texts.mjs'
import { say } from './toast.mjs'
import { openSheet } from './vault-sheet.mjs'
import { fromProgram, namesOf } from './vault-hotkey.mjs'
import { why, words } from './vault-words.mjs'
import { closeWindow, openWindow } from './windows.mjs'

const lazy = {}
ChromeUtils.defineLazyGetter(lazy, 'vault', () => ChromeUtils.importESModule('resource://custom/vault.sys.mjs'))
ChromeUtils.defineESModuleGetters(lazy, {
  cloudState: 'resource://custom/cloud.sys.mjs',
  fetchTo: 'resource://custom/vault-cloud.sys.mjs',
  leaveFile: 'resource://custom/vault-move.sys.mjs',
  moveBack: 'resource://custom/vault-move.sys.mjs',
  signOut: 'resource://custom/vault-cloud.sys.mjs',
  startSync: 'resource://custom/vault-cloud.sys.mjs',
  syncNow: 'resource://custom/vault-cloud.sys.mjs',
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
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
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

/** So long after the last letter somebody can still be typing. */
const TYPING = 700

/** `done` hears whether it is open when the window goes. */
function fillLock(win, done, head) {
  const { ask, isOpen, state } = lazy.vault
  const { unlock } = words
  const wrong = wrongLine()
  const field = passwordField(unlock.field, { autofocus: true, autocomplete: 'off' })
  const foot = make('div', { className: 'people-foot' })
  /** Somebody can be typing while a finger or another window opens them. The page behind this one does not hear the rest of that. */
  let isGoing = false
  const finish = async () => {
    if (isGoing) return
    isGoing = true
    done(true)
    while (performance.now() - last < TYPING) await wait(100)
    win.close()
  }
  let last = -Infinity
  field.addEventListener('keydown', ({ key }) => (last = key === 'Enter' ? -Infinity : performance.now()))
  /** Beside the button that goes on: what else somebody can do. */
  let others = []
  const usual = (sentence = '', isHint = false) => {
    wrong.textContent = sentence
    wrong.toggleAttribute('calm', isHint)
    foot.replaceChildren(...others, go)
  }
  const offer = (sentence, ...buttons) => {
    usual(sentence)
    foot.replaceChildren(...buttons)
  }
  const unlockIt = password => ask('unlock', { password })
  /** What they had here last goes back into its place. `theirs` has opened the file that lies there now: that can be one of a device that has not heard of
   * the main password of today, and then what is new in it comes along. */
  const restore = async (password, theirs) => sayBack(await ask('restore', { password, typed: theirs }))
  /** What the password in the field is for, and the last one that was tried. */
  let work = unlockIt
  let tried = ''
  const go = wordButton(unlock.go, () => begin(), { className: 'glass-button primary moving-go' })
  async function begin(now = work) {
    if (!field.value) return field.focus()
    last = -Infinity
    go.disabled = true
    usual()
    try {
      await asTyped(field.value, password => now((tried = password)))
      return finish()
    } catch (error) {
      console.error(error)
      if (now === unlockIt && OTHERS[error.wrong]) OTHERS[error.wrong]()
      else {
        usual(why(error.wrong))
        field.select()
      }
      go.disabled = false
      return field.focus()
    }
  }
  /** The file can lie where others write too (docs/passwords.md). So nobody takes another one for theirs without having been asked. */
  const OTHERS = {
    // It was the right one until now.
    otherPassword() {
      offer(unlock.changed, wordButton(unlock.notMe, onceRead(() => begin(restore))), go)
      field.select()
    },
    stranger() {
      const theirs = tried
      const no = () => {
        work = password => restore(password, theirs)
        usual(unlock.before, true)
        field.value = ''
        field.focus()
      }
      offer(unlock.stranger, wordButton(text.no, no), wordButton(unlock.byMe, onceRead(() => askBefore(tried))))
    },
    // And nothing is left of what was here last. Otherwise it would have opened, and the window with the passwords says what is wrong (vault-place.mjs).
    noFile() {
      const elsewhere = async () => {
        const file = await chooseFile()
        const { free } = await usualPlace()
        if (file) begin((work = password => ask('take', { file, password, free })))
      }
      offer(why('noFile'), wordButton(unlock.elsewhere, elsewhere), go)
    },
  }
  /** Somebody has chosen another main password in another program, which does not write down that this one came after ours. With the one that they had
   * until now nothing gets lost that was only here. */
  function askBefore(password) {
    const theirs = more => ask('unlock', { password, whose: 'theirs', ...more })
    work = async before => {
      // They have typed the two the wrong way round, or a file from long ago lies there.
      if (!(await theirs({ before }))) say(unlock.earlierOne, { picture: 'info', stays: true })
    }
    const forgotten = async () => {
      await theirs()
      say(unlock.leftBehind, { picture: 'archive', stays: true, button: [unlock.seeIt, showLastCopy] })
      finish()
    }
    others = [wordButton(unlock.forgotten, onceRead(() => forgotten().catch(error => (console.error(error), usual(why(error.wrong))))))]
    // That button is about the password from before, and this line about the one of today, which they have just typed.
    lost.hidden = true
    row.querySelector('strong').textContent = field.placeholder = field.ariaLabel = unlock.earlier
    row.querySelector('.set-hint:not(.set-wrong)')?.remove()
    field.value = ''
    usual(unlock.earlierHint, true)
    field.focus()
  }

  const back = async () => {
    try {
      await restore()
      finish()
    } catch (error) {
      console.error(error)
      usual(error.wrong === 'locked' ? unlock.locked : why(error.wrong))
    }
  }
  const hello = async () => {
    wrong.textContent = ''
    try {
      await ask('hello')
      finish()
    } catch (error) {
      console.error(error)
      if (error.wrong === 'otherPassword') return offer(unlock.other, wordButton(unlock.notMe, onceRead(back)), go)
      // Whoever has made a new PIN gets other answers from Windows.
      if (error.wrong === 'unknown') others = []
      return usual({ locked: unlock.locked, unknown: unlock.helloOver, password: unlock.other }[error.wrong] ?? why(error.wrong))
    }
  }
  const canHello = state()?.hello.on
  if (canHello) others = [wordButton(unlock.hello, hello)]
  onEnter(field, () => go.click())
  usual()
  // Whoever had another program for this has a main password there too.
  const row = fieldRow(about('key-round', unlock.field, unlock.ours), wrong, asField(field))
  const lost = make('button', { type: 'button', className: 'set-rarer vault-lost', on: { click: openForgotten } }, words.forgotten.ask)
  // Whoever types the main password that they have always had, and hears that it is another one, finds the reason here.
  const { renewed } = state() ?? {}
  win.body.classList.add('moving-body')
  win.body.append(headOf('lock', head ?? unlock.head), make('div', { className: 'moving' }, panel(row), renewed ? make('p', { className: 'set-hint vault-renewed' }, words.renewed.title(renewed)) : '', lost, foot))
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

/** Asks for the main password. Resolves with whether the passwords are open afterwards. `head` stands at the top in the place of the usual words. */
export const askToOpen = head =>
  new Promise(resolve => {
    const height = 410 + (lazy.vault.state()?.renewed ? 50 : 0) + (head ? 40 : 0)
    openWindow({ id: 'vault-lock', title: words.unlock.title, icon: 'lock', size: { width: 480, height }, place: inTheMiddle, isSimple: true, fill: win => fillLock(win, resolve, head) }, { anew: true })
  })

/* ---- Nobody remembers the main password */

/** Nobody can open the file without it, and neither can we. So this says what can still help, and how somebody begins anew. */
async function fillForgotten(win) {
  const { ask, state } = lazy.vault
  const { forgotten } = words
  const { signal } = win.closed
  const copies = await ask('copies').catch(() => [])
  if (signal.aborted) return
  const wrong = wrongLine()
  const row = (picture, [title, hint], ...buttons) => make('div', { className: 'set-row' }, about(picture, title, hint), ...buttons)
  const hasFinger = Boolean(state()?.hello.on)
  const finger = async () => {
    wrong.textContent = ''
    try {
      await ask('hello', { renews: true })
      win.close()
      openChange({ byFinger: true, isShown: true })
    } catch (error) {
      console.error(error)
      wrong.textContent = whyNoFinger(error)
    }
  }
  /** Anybody who sits here comes to this window. So Windows asks who that is, before their owner has to look for their passwords. */
  const anew = async () => {
    wrong.textContent = ''
    if (!(await isOwner(forgotten.who, { anew: true }))) return void (wrong.textContent = words.unlock.locked)
    await lazy.signOut().catch(console.error)
    await lazy.leaveFile()
    closeWindow('vault-lock')
    win.close()
    openBegin()
  }
  win.body.classList.add('moving-body')
  win.body.append(
    headOf('key-round', forgotten.head),
    make(
      'div',
      { className: 'moving' },
      panel(
        hasFinger ? row('fingerprint', forgotten.finger, wordButton(words.unlock.hello, finger)) : null,
        row('printer', forgotten.sheet),
        copies.length ? row('archive', forgotten.copies, wordButton(words.unlock.seeIt, () => showCopyBefore().catch(console.error))) : null,
        row('file-lock', forgotten.anew(hasFinger), sureButton(forgotten.begin, forgotten.sure, anew)),
      ),
      wrong,
    ),
  )
}
const openForgotten = () => openWindow({ id: 'vault-forgotten', title: words.forgotten.title, icon: 'key-round', size: { width: 600, height: 520 }, place: inTheMiddle, isSimple: true, fill: win => fillForgotten(win).catch(console.error) }, { anew: true })

/* ---- The beginning */

const SHORTEST = 10
const WORDS = 6

/** Why this cannot be a main password, or nothing: whoever finds the file can try as many as they want. */
async function objection(wanted, again) {
  const { begin } = words
  if (wanted.length < SHORTEST) return begin.short
  if (await lazy.vault.ask('judge', { password: wanted })) return begin.easy
  return wanted === again ? '' : begin.different
}

const { filterAll, modeOpen, modeSave, returnCancel } = Ci.nsIFilePicker
/** One that is there already, unless somebody gives it a `name` and says where it shall go. */
export async function chooseFile(name) {
  const mode = name ? modeSave : modeOpen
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
      const chosen = await chooseFile(usualName())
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
    const chosen = await chooseFile()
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
  async function password() {
    const isWords = way === 'words'
    const [wanted, said] = isWords ? [shown, plainly(again.value)] : [first.value, again.value]
    const problem = isWords ? (wanted === said ? '' : begin.different) : await objection(wanted, said)
    if (!problem) return wanted
    wrong.textContent = problem
    ;(problem === begin.different ? again : first).focus()
    return null
  }

  const go = wordButton(
    begin.go,
    onceRead(async () => {
      wrong.textContent = ''
      const word = isTaken ? again.value : await password()
      if (!word || go.disabled) return
      go.disabled = true
      go.textContent = begin.making
      try {
        const right = isTaken
          ? await asTyped(word, password => (brought ? lazy.takeWaiting(password, usual.free) : ask('take', { file: path, password, free: usual.free })))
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
  parts.append(...[panel(ways.element, ready_, typed), panel(place, state()?.hello.can ? hello.element : null, have, places.length ? there : null), count ? make('p', { className: 'set-hint' }, begin.come(count)) : null, lazy.vault.stays ? make('p', { className: 'set-hint' }, begin.alone) : null, foot].filter(Boolean))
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

/** A small window with password fields. `work` gets what was typed, and the window goes when that has worked. Resolves with whether it has. With the
 * `signal` nobody needs it any more. It only says so then, and stays until somebody closes it: otherwise a page could end it in the middle of a
 * password, and would hear the rest of that. */
const askWords = ({ title, hint, picture, labels, go: label, work, signal, other, whyNot = ({ wrong }) => why(wrong) }) =>
  new Promise(resolve => {
    if (signal?.aborted) return resolve(false)
    const fill = win => {
      const wrong = wrongLine()
      const over = () => {
        wrong.textContent = words.prove.over
        resolve(false)
      }
      signal?.addEventListener('abort', over, { signal: win.closed.signal })
      const fields = labels.map((one, at) => passwordField(one, { autofocus: !at }))
      const go = wordButton(
        label,
        async () => {
          if (signal?.aborted) return win.close()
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
            wrong.textContent = whyNot(error)
          }
          go.disabled = false
          return fields[0].focus()
        },
        { className: 'glass-button primary moving-go' },
      )
      for (const field of fields) onEnter(field, () => go.click())
      win.body.classList.add('moving-body')
      win.body.append(headOf(picture, [title, hint]), make('div', { className: 'moving' }, panel(...fields.map((field, at) => fieldRow(about('key-round', labels[at]), at ? wrongLine() : wrong, asField(field)))), make('div', { className: 'people-foot' }, other ? wordButton(...other) : '', go)))
      win.closed.signal.addEventListener('abort', () => resolve(false))
    }
    openWindow({ id: 'vault-ask', title, icon: picture, size: { width: 500, height: 280 + 80 * labels.length }, place: inTheMiddle, isSimple: true, fill }, { anew: true })
  })

/** Asks for the main password of another file. `work` gets it, and throws a Trouble when it is not the right one. */
export const askOther = (hint, work) => askWords({ title: words.unlock.title, hint, picture: 'key-round', labels: [words.unlock.field], go: words.next, work: typed => asTyped(typed, work).then(() => '') })

/** Asks whoever sits here for the main password of their own file before something large. `work` gets it, and `whyNot` says what went wrong. */
export const askMain = (title, hint, picture, work, whyNot) => askWords({ title, hint, picture, labels: [words.unlock.field], go: words.next, whyNot, work: typed => asTyped(typed, work).then(() => '') })

/** Some sites want to hear that it is really this person who sits here now (vault-passkeys.sys.mjs). */
export const askToProve = (site, signal) =>
  askWords({ title: words.prove.title, hint: words.prove.hint(site), picture: 'key-round', labels: [words.unlock.field], go: words.next, signal, work: typed => asTyped(typed, password => lazy.vault.ask('check', { password })).then(() => '') })

/** Only whoever knows the main password can let a finger open it. And from the moment when no finger does so any more nothing else opens it: somebody who
 * has only ever used that hears it before, and not on the next morning. */
export async function askForHello(isWanted) {
  const { title, hint } = settingWords.vaultHello
  if (!isWanted && !(await lazy.vault.open())) throw new Error('The passwords are locked')
  const isDone = await askWords({
    title,
    hint: isWanted ? hint : words.fingerOff.hint,
    picture: 'fingerprint',
    labels: [words.unlock.field],
    go: isWanted ? words.begin.go : words.fingerOff.go,
    other: isWanted ? null : [words.forgotten.ask, () => openChange({ byFinger: true })],
    work: typed => asTyped(typed, password => lazy.vault.ask(isWanted ? 'helloOn' : 'helloOff', { password })).then(() => ''),
  })
  if (!isDone) throw new Error('Nobody has confirmed it')
}

/** `unknown` stands for whoever has made a new PIN: they get other answers from Windows. */
const whyNoFinger = ({ wrong }) => ({ locked: words.unlock.locked, unknown: words.unlock.helloOver, otherPassword: words.unlock.other, password: words.unlock.other })[wrong] ?? why(wrong)

/** What other devices have written since comes in first: what they have changed with the old password would only stand beside what is here
 * (keys/src/merge.rs). Nobody waits long for an answer from there. */
const syncFirst = () => Promise.race([lazy.syncNow().catch(console.error), wait(8000)])

/** Whoever opens it with a finger can also say with that who they are, when they do not remember the old one. Windows asks for it before there is
 * anything to fill in: a question that comes last could be left standing for the owner, by somebody who has typed a password of their own. It is
 * `isShown` when they have just opened it that way. */
export async function openChange({ byFinger = false, isShown = false } = {}) {
  const { ask, open, state } = lazy.vault
  const { change } = words
  if (!(await open())) return false
  const hasFinger = Boolean(state()?.hello.on)
  if (byFinger && !isShown) {
    try {
      await ask('renewBegin')
    } catch (error) {
      console.error(error)
      say(whyNoFinger(error), { picture: 'triangle-alert' })
      return false
    }
  }
  return askWords({
    title: change.title,
    hint: byFinger ? change.byFinger : change.hint,
    picture: byFinger ? 'fingerprint' : 'key-round',
    labels: [...(byFinger ? [] : [change.old]), change.new, change.again],
    go: change.go,
    other: hasFinger && !byFinger ? [words.forgotten.ask, () => openChange({ byFinger: true })] : null,
    async work(...typed) {
      const [old, next, again] = byFinger ? [null, ...typed] : typed
      const problem = await objection(next, again)
      if (problem) return problem
      if (!(await open())) return words.unlock.locked
      if (!byFinger) await asTyped(old, password => ask('check', { password }))
      await syncFirst()
      try {
        if (byFinger) await ask('renewPassword', { new: next })
        else await asTyped(old, password => ask('changePassword', { old: password, new: next }))
      } catch (error) {
        // They have taken so long that the finger does not count any more.
        if (byFinger && error.wrong === 'locked') return change.tooLate
        throw error
      }
      // What the finger could open was the old one.
      const isFingerBack = hasFinger && (await ask('helloOn', { password: next }).catch(error => (console.error(error), false)))
      say(hasFinger && !isFingerBack ? change.withoutFinger : change.done, { picture: 'circle-check', stays: true, button: [change.sheet, () => openSheet(next)] })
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
  if (isTaken) say({ keys: words.keysTaken(namesOf(fromProgram(keys.which))), ssh: words.sshTaken }[what], { picture: 'triangle-alert', stays: true })
}

/** Theirs is in its place again. What lay there is kept, too, and they can look at it. */
export const sayBack = ({ other }) => say(other ? words.unlock.isBackBeside : words.unlock.isBack, { picture: 'circle-check', ...(other && { button: [words.unlock.seeIt, () => reveal(other)] }) })

/** In its folder, where somebody can copy it. */
export function reveal(path) {
  const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile)
  file.initWithPath(path)
  file.reveal()
}
export const showFile = async () => reveal((await lazy.vault.ask('state')).file)
const showLastCopy = async () => reveal((await lazy.vault.ask('copies')).at(-1).path)
/** The one that still opens with the main password that somebody had before it was changed without that. */
export async function showCopyBefore() {
  const copy = await lazy.vault.ask('copyBefore')
  return copy ? reveal(copy) : showLastCopy()
}

/** The passwords for pages go back into the browser, and the file stays. From then on only the main password opens it, and no finger. So whoever does not
 * know that hears it now, and not on the day when they need what is still in there. */
export async function endVault() {
  if (!(await lazy.vault.open())) return false
  const { end, forgotten } = words
  return askWords({
    title: settingWords.vaultEnd.title,
    hint: end.hint,
    picture: 'undo-2',
    labels: [words.unlock.field],
    go: end.go,
    other: lazy.vault.state()?.hello.on ? [forgotten.ask, () => openChange({ byFinger: true })] : null,
    async work(typed) {
      await asTyped(typed, password => lazy.vault.ask('check', { password }))
      await lazy.signOut()
      await lazy.moveBack()
      say(end.done, { picture: 'circle-check' })
      return ''
    },
  })
}
