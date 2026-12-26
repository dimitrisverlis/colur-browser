/* The locked file with everybody's passwords, seen from here. A small program beside the browser holds it (keys/), also when the browser is
 * closed. This is the only place that talks with it, in lines of JSON (keys/src/desk.rs). */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: 'resource://gre/modules/AsyncShutdown.sys.mjs',
  BrowserWindowTracker: 'resource:///modules/BrowserWindowTracker.sys.mjs',
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
})

const { dirsvc, obs, prefs } = Services

/** Whoever shows something of it hears here that it is different now. */
export const CHANGED = 'custom-vault'
/** Whether somebody wants their passwords there, and not where the engine keeps them. */
export const ON = 'custom.vault.on'
/** Only in tests: another folder for the program. */
const HOME = 'custom.vault.test'

export const isOn = () => prefs.getBoolPref(ON, false)

/** It lies beside the browser (scripts/keys.mjs). */
function program() {
  const file = dirsvc.get('GreBinD', Ci.nsIFile)
  file.append('{{exe}}-keys.exe')
  return file
}

let isFound = null
/** Not on every computer, and not in every build. */
export const isThere = () => (isFound ??= program().exists())

/** Why something could not be done: `wrong` is one of the words of the program (keys/src/desk.rs), or «gone» when it has ended. */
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
  const { stdin, stdout, stderr, exitPromise } = await lazy.Subprocess.call({ command: program().path, arguments: ['--talk', ...(home ? ['--home', home] : [])], stderr: 'pipe' })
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
  const end = () => {
    if (way === mine) way = null
    for (const { reject } of waiting.values()) reject(new Trouble({ wrong: 'gone' }))
    learn(null)
  }
  const complain = async () => {
    for (let words; (words = await stderr.readString()); ) console.error(`Passwords: ${words}`)
  }
  complain().catch(console.error)
  const mine = listen().catch(console.error).finally(end)
  const leave = () => stdin.close().catch(() => {})
  lazy.AsyncShutdown.profileChangeTeardown.addBlocker('Passwords: the conversation ends', leave)
  exitPromise.then(() => lazy.AsyncShutdown.profileChangeTeardown.removeBlocker(leave))

  const say = (what, more) =>
    new Promise((resolve, reject) => {
      const n = ++last
      waiting.set(n, { resolve, reject })
      stdin.write(`${JSON.stringify({ n, do: what, ...more })}\n`).catch(() => reject(new Trouble({ wrong: 'gone' })))
    })
  await say('speak', { language: Services.locale.appLocaleAsBCP47 })
  return { mine, say }
}

/** Whatever else is asked can change what lies there. */
const ONLY_LOOKS = ['state', 'items', 'fields', 'passwords', 'earlier', 'file', 'code', 'password', 'copies', 'copy', 'speak']

/** Asks the program, which begins with the first question. Gives back what it says, or throws a Trouble. */
export async function ask(what, more) {
  if (!isThere()) throw new Trouble({ wrong: 'gone' })
  let started = false
  if (!way) {
    started = true
    way = begin()
    way.catch(() => (way = null))
  }
  const mine = way
  try {
    const { say } = await mine
    const answer = await say(what, more)
    // The news about it comes a moment later, and whoever has changed something looks at once.
    if (!ONLY_LOOKS.includes(what)) known = null
    return answer
  } catch (error) {
    // It was closed for a new version, or by hand, and is there again a moment later.
    if (error.wrong !== 'gone' || started) throw error
    if (way === mine) way = null
    return ask(what, more)
  }
}

function learn(state) {
  if (JSON.stringify(state) === JSON.stringify(now)) return tell()
  now = state
  known = null
  return tell()
}

const tell = () => obs.notifyObservers(null, CHANGED)

/** How it was when the program last said something: { hasFile, isOpen, file, lockAfter, hello }, or null before that. */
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

/* ---- Opening it when something needs that */

/** Each window says how it asks for the password (vault-open.mjs): a function that resolves with whether it is open afterwards. */
const askers = new WeakMap()
export const setAsker = (window, asker) => askers.set(window, asker)

let asking = null

/** Whether it is open, or somebody has opened it now. Several who need it at once share one question. */
export function open() {
  if (isOpen()) return Promise.resolve(true)
  const window = lazy.BrowserWindowTracker.getTopWindow()
  const asker = window && askers.get(window)
  if (!asker) return Promise.resolve(false)
  return (asking ??= Promise.resolve(asker()).finally(() => (asking = null)))
}
