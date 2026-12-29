/* The locked file with somebody's passwords, seen from here. A small program beside the browser holds it (keys/), on Windows also when the browser is
 * closed. This is the only place that talks with it, in lines of JSON (keys/src/desk.rs). Each person who uses the browser (people.sys.mjs) has
 * a file and a lock of their own. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: 'resource://gre/modules/AsyncShutdown.sys.mjs',
  BrowserWindowTracker: 'resource:///modules/BrowserWindowTracker.sys.mjs',
  clearInterval: 'resource://gre/modules/Timer.sys.mjs',
  clearTimeout: 'resource://gre/modules/Timer.sys.mjs',
  isReady: 'resource://custom/update-watch.sys.mjs',
  me: 'resource://custom/people.sys.mjs',
  setInterval: 'resource://gre/modules/Timer.sys.mjs',
  setTimeout: 'resource://gre/modules/Timer.sys.mjs',
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
})

const { clipboard, dirsvc, obs, prefs } = Services

/** Whether the program stays when the browser closes. Then it also writes into other programs, begins with the computer, gives keys to ssh and Git, and
 * knows by itself when to lock. Elsewhere it is there for this browser alone, and ends with it (keys/src/program_unix.rs). */
export const stays = Services.appinfo.OS === 'WINNT'

/** Whoever shows something of it hears here that it is different now. */
export const CHANGED = 'custom-vault'
/** Whether somebody wants their passwords there, and not where the engine keeps them. */
export const ON = 'custom.vault.on'
/** Only in tests: another folder for the program. */
const HOME = 'custom.vault.test'
/** Then it also stands for the person's own folder, where ssh and Git keep their things: no test may look into a real one. */
export const homeOf = () => prefs.getStringPref(HOME, '') || dirsvc.get('Home', Ci.nsIFile).path
export const isTrial = () => prefs.prefHasUserValue(HOME)
/** The word by which the program knows this person. It stays with their things, wherever these go. */
const PERSON = 'custom.vault.person'

function person() {
  if (!prefs.prefHasUserValue(PERSON)) prefs.setStringPref(PERSON, Services.uuid.generateUUID().toString().replace(/[^0-9a-f]/g, ''))
  return ['--person', prefs.getStringPref(PERSON)]
}

/** What the picture beside the clock says, and whose window opens from there. */
const whose = () => ({ language: Services.locale.appLocaleAsBCP47, name: lazy.me()?.name ?? '', profile: PathUtils.profileDir })

export const isOn = () => prefs.getBoolPref(ON, false)

/** What the locked file is called among somebody's things when a copy of everything has brought it here (copies.sys.mjs). */
export const BROUGHT = 'passwords.kdbx'

/** It lies beside the browser (scripts/keys.mjs). */
function program() {
  const file = dirsvc.get('GreBinD', Ci.nsIFile)
  file.append(stays ? '{{exe}}-keys.exe' : '{{exe}}-keys')
  return file
}

let isFound = false
/** Not on every computer, and not in every build. Only a yes is remembered: it can be away for a moment, as long as a new version comes in. */
export const isThere = () => (isFound ||= program().exists())
/** Somebody has their passwords there, and the program that opens them has gone. Mostly a program against viruses has taken it away. */
export const isMissing = () => isOn() && !isThere()

/** Why something could not be done: `wrong` is one of the words of the program (keys/src/desk.rs), «gone» when it has ended, or «missing» when it is not
 * on this computer any more. */
export class Trouble extends Error {
  constructor({ wrong, why }) {
    super(`Passwords: ${wrong}${why ? `, ${why}` : ''}`)
    Object.assign(this, { wrong, why })
  }
}

/* ---- The conversation */

let way = null
let now = null

async function begin() {
  const home = prefs.getStringPref(HOME, '')
  const { stdin, stdout, stderr, exitPromise } = await lazy.Subprocess.call({ command: program().path, arguments: ['--talk', ...(home ? ['--home', home] : person())], stderr: 'pipe' })
  const waiting = new Map()
  let last = 0
  let rest = ''

  const hear = line => {
    const said = JSON.parse(line)
    if ('now' in said) return learn(said.now)
    const { resolve, reject } = waiting.get(said.n)
    waiting.delete(said.n)
    return 'is' in said ? resolve(said.is) : reject(new Trouble(said))
  }
  const listen = async () => {
    for (let words; (words = await stdout.readString()); ) {
      const lines = (rest + words).split('\n')
      rest = lines.pop()
      for (const line of lines) if (line) hear(line)
    }
  }
  const close = () => {
    if (way === mine) way = null
    for (const { reject } of waiting.values()) reject(new Trouble({ wrong: 'gone' }))
    learn(null)
  }
  const complain = async () => {
    for (let words; (words = await stderr.readString()); ) console.error(`Passwords: ${words}`)
  }
  complain().catch(console.error)
  const mine = listen().catch(console.error).finally(close)
  const leave = async () => {
    await stdin.close().catch(() => {})
    if (await isNewVersionWaiting()) await end()
  }
  lazy.AsyncShutdown.profileChangeTeardown.addBlocker('Passwords: the conversation ends', leave)
  exitPromise.then(() => lazy.AsyncShutdown.profileChangeTeardown.removeBlocker(leave))

  const say = (what, more) =>
    new Promise((resolve, reject) => {
      const n = ++last
      waiting.set(n, { resolve, reject })
      stdin.write(`${JSON.stringify({ n, do: what, ...more })}\n`).catch(() => reject(new Trouble({ wrong: 'gone' })))
    })
  await say('speak', whose())
  const hangUp = async () => {
    await stdin.close().catch(() => {})
    await exitPromise
  }
  return { mine, say, hangUp }
}

/** After these it is open or locked, or its place is right again. */
const TURNS = ['create', 'take', 'unlock', 'restore', 'followTo', 'look', 'hello', 'lock', 'forget']

/** Whatever else is asked can change what lies there. */
const ONLY_LOOKS = ['state', 'sum', 'check', 'judge', 'renewBegin', 'isProved', 'prove', 'items', 'fields', 'passwords', 'earlier', 'file', 'code', 'password', 'copies', 'copyBefore', 'copy', 'speak', 'lookOver', 'passkeys', 'passkeyPlace', 'passkeySign', 'passkeysBefore', 'cards', 'cardWith', 'addresses', 'search', 'count', 'export', 'share', 'copyLook', 'twinsLook']

/** Asks the program, which begins with the first question. Gives back what it says, or throws a Trouble. */
export async function ask(what, more, tries = 0) {
  // One that runs already can still answer and lock, whatever has become of its file.
  if (!way && !isThere()) throw new Trouble({ wrong: 'missing' })
  let started = false
  if (!way) {
    started = true
    way = begin()
    way.catch(() => (way = null))
  }
  const mine = way
  let isAsked = false
  try {
    const { say } = await mine
    isAsked = true
    const answer = await say(what, more)
    // The news about it comes a moment later, and whoever has changed something looks at once.
    if (!ONLY_LOOKS.includes(what)) known = null
    if (TURNS.includes(what)) learn(await say('state'))
    return answer
  } catch (error) {
    // Whatever the program itself has said is only about the question.
    if ((!(error instanceof Trouble) || error.wrong === 'gone') && !program().exists()) {
      isFound = false
      tell()
      throw new Trouble({ wrong: 'missing' })
    }
    // It was closed for a new version, or by hand, and is there again a moment later. On a computer with much to do it can also take a while until it hears.
    if (error.wrong !== 'gone' || (started && isAsked) || tries === 2) throw error
    if (way === mine) way = null
    return ask(what, more, tries + 1)
  }
}

/** One that was fetched comes in with the next start. The program has to be closed then, or an older one would go on answering until the next
 * question ends it (keys/src/main.rs). */
const isNewVersionWaiting = () => lazy.isReady().catch(() => false)

// Somebody has another name now, or is not alone here any more.
obs.addObserver(() => way && ask('speak', whose()).catch(console.error), 'custom-people')

/** Somebody can have made a picture that keeps whoever reads it busy. */
const PATIENCE = 10_000

/** What stands in the square codes of a picture, whose points come line by line, each as one byte. The same program does that, but another one of it, which
 * knows nothing of anybody and ends right afterwards. */
export async function readSquares(width, height, grey) {
  if (!isThere()) throw new Trouble({ wrong: 'missing' })
  // Without a place for its complaints it does not get the picture either.
  const reader = await lazy.Subprocess.call({ command: program().path, arguments: ['--read-square'], stderr: 'pipe' })
  const { stdin, stdout, stderr } = reader
  const tooLong = lazy.setTimeout(() => reader.kill(0), PATIENCE)
  reader.exitPromise.finally(() => lazy.clearTimeout(tooLong))
  const [answer, complaint] = [stdout, stderr].map(async from => {
    let words = ''
    for (let more; (more = await from.readString()); ) words += more
    return words
  })
  complaint.then(words => words && console.error(words))
  await stdin.write(new Uint32Array([width, height]).buffer)
  await stdin.write(grey.buffer)
  await stdin.close()
  return JSON.parse((await answer) || '[]')
}

/** Ends the program for this person, for example before a new version takes its place. With the next question it is there again. */
export async function end() {
  if (!stays) {
    // It goes by itself when nobody talks with it any more.
    const talk = await way?.catch(() => null)
    return talk?.hangUp()
  }
  if (!isThere() || !(way || prefs.prefHasUserValue(PERSON))) return
  const home = prefs.getStringPref(HOME, '')
  const { exitPromise } = await lazy.Subprocess.call({ command: program().path, arguments: ['--end', ...(home ? ['--home', home] : person())] })
  await exitPromise
}

/** What somebody else here has of all this, whose things lie in `folder` (people.sys.mjs): whether it `isOn`, and `forget` for the moment when
 * they are deleted. Their file with the passwords stays where they have put it. */
export async function vaultOf(folder) {
  const words = await IOUtils.readUTF8(PathUtils.join(folder, 'prefs.js')).catch(() => '')
  const valueOf = name => new RegExp(`^user_pref\\("${name}", (.*)\\);$`, 'm').exec(words)?.[1]
  const [theirs] = /[0-9a-f]{32}/.exec(valueOf(PERSON) ?? '') ?? []
  return {
    isOn: valueOf(ON) === 'true',
    async forget() {
      if (!theirs || !isThere()) return
      const { exitPromise } = await lazy.Subprocess.call({ command: program().path, arguments: ['--forget', '--person', theirs] })
      await exitPromise
    },
  }
}

/** It also says something when only the contents are different, for example after a change on the phone, and then all of this is as it was. */
function learn(state) {
  now = state
  known = null
  if (!stays) lockInTime()
  return tell()
}

const tell = () => obs.notifyObservers(null, CHANGED)

/** How it was when the program last said something: { hasFile, isOpen, file, lockAfter, hello, trouble }, or null before that. With a `trouble` something
 * is wrong with the place of the file, and whatever is new stays here (vault-place.mjs). */
export const state = () => now
export const isOpen = () => Boolean(now?.isOpen)

/** Everything in it, without anything secret. Remembered until something changes. */
let known = null
export function items() {
  if (!isOpen()) return Promise.resolve([])
  if (!known) {
    const mine = (known = ask('items'))
    mine.catch(() => known === mine && (known = null))
  }
  return known
}

/** So that everybody knows from the beginning whether it is open. */
export const wake = () => (isOn() && isThere() ? ask('state').then(learn, console.error) : Promise.resolve())

/* ---- Where the program ends with the browser, it has to hear from here when it is time to lock */

const lockNow = () => way && isOpen() && ask('lock').catch(console.error)
if (!stays) obs.addObserver(lockNow, 'sleep_notification')

/** So often it looks since when nobody has touched the computer. The engine would say by itself when that is long enough. But under GNOME it only knows how it
 * was when it asked the time before, and so it says it up to twice as late. */
const LOOK = 10_000
let looking = null

/** Nobody has touched it for as long as the settings say. */
const look = () => Cc['@mozilla.org/widget/useridleservice;1'].getService(Ci.nsIUserIdleService).idleTime >= now.lockAfter * 60_000 && lockNow()

function lockInTime() {
  const isWanted = isOpen() && now.lockAfter > 0
  if (isWanted) looking ??= lazy.setInterval(look, LOOK)
  else looking = looking && lazy.clearInterval(looking)
}

/* ---- The clipboard, which the browser has to look after there too */

/** So long something secret stays on it. A test does not wait for that. */
const COPIED = 30_000
const COPIED_IN_TESTS = 1500
/** What was copied last and may still lie there: its words, and what says on a Mac whether anybody has copied something else since. */
let copied = null

/** Something secret goes into no history of what was copied. And it is only there for the keys that paste, not also for the middle button of the mouse, which
 * on Linux writes whatever was marked last. */
export function copyHidden(words) {
  const helper = Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper)
  helper.copyStringToClipboard(words, clipboard.kGlobalClipboard, null, helper.Sensitive)
}

/** Copies something out of it: { id, field }, and { at, when } for one of the values before (keys/src/desk.rs). It goes from the clipboard again by itself, or
 * together with the browser, unless something else was copied since. Gives back whether it is there. */
export async function copySecret(what) {
  const answer = await ask('copy', what)
  if (!answer?.words) return answer
  copyHidden(answer.words)
  const mine = (copied = { words: answer.words, sign: onClipboard() })
  lazy.setTimeout(() => forget(mine), isTrial() ? COPIED_IN_TESTS : COPIED)
  return true
}

const onClipboard = () => clipboard.getDataSnapshotSync(['text/plain'], clipboard.kGlobalClipboard)

/** The words that lie there. Nothing when there is no text, or when whoever holds it does not answer. */
function wordsThere() {
  const box = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable)
  box.init(null)
  box.addDataFlavor('text/plain')
  const found = {}
  try {
    onClipboard().getDataSync(box)
    box.getTransferData('text/plain', found)
    return found.value.QueryInterface(Ci.nsISupportsString).data
  } catch {
    return ''
  }
}
/** The engine gives back every end of a line in the way of this system. */
const plain = words => words.replace(/\r\n?/g, '\n')

const isLinux = Services.appinfo.OS === 'Linux'
/** On Wayland only the program in front may look at the clipboard and change it. */
export const reachesOnlyInFront = () => isLinux && Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).windowProtocol === 'wayland'

/** Whether ours still lies there. Nothing when nobody can say. A Mac knows it without anybody looking at what lies there, and asks the person when a program
 * looks. GNOME takes whatever is copied into its own keeping at once, which looks as if somebody else had copied it. So on Linux the words count. */
function isStillThere({ words, sign }) {
  if (sign.valid) return true
  if (!isLinux) return false
  const now = wordsThere()
  return now ? plain(now) === plain(words) : null
}

const AGAIN = 1000
const TRIES = 5

/** Goes on until ours is really gone. */
function forget(mine, tries = TRIES) {
  if (!mine || copied !== mine) return
  let left = tries
  if (!reachesOnlyInFront() || Services.focus.activeWindow) {
    const isStill = isStillThere(mine)
    // An empty text, because under GNOME what is only taken away comes back: it keeps the last words of whoever has gone.
    if (isStill) copyHidden('')
    else left--
    if (isStill === false || left < 0) {
      copied = null
      return
    }
  }
  lazy.setTimeout(() => forget(mine, left), AGAIN)
}
// Together with the browser, and already when that is only asked for: afterwards there is no window of ours any more that would be in front.
if (!stays) for (const topic of ['quit-application-requested', 'quit-application-granted', 'quit-application']) obs.addObserver(() => forget(copied), topic)

/* ---- Opening it when something needs that */

/** Each window says how it asks for the password (vault-open.mjs): a function that resolves with whether it is open afterwards. */
const askers = new WeakMap()
export const setAsker = (window, asker) => askers.set(window, asker)

let asking = null

/** Whether it is open, or somebody has opened it now. Several who need it at once share one question. `head` says there what it is about, as [title, hint],
 * when somebody could take it for the password of something else. */
export function open(head) {
  if (isOpen()) return Promise.resolve(true)
  // Nobody has to type a password for which there is no program.
  if (isMissing()) return Promise.resolve(false)
  const window = lazy.BrowserWindowTracker.getTopWindow()
  const asker = window && askers.get(window)
  if (!asker) return Promise.resolve(false)
  return (asking ??= Promise.resolve(asker(head)).finally(() => (asking = null)))
}
