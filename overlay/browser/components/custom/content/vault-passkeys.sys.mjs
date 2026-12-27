/* Passkeys in the locked file (vault.sys.mjs). When a page wants one, the engine asks here before anybody else (patches/passkeys.patch), and somebody
 * chooses: it stays among their passwords, or it goes elsewhere as before, to Windows, to a phone or to a key in a plug. The program makes the
 * keys and signs with them (keys/src/passkey.rs). Nobody here ever sees one. */

import { ask, CHANGED, isOn, isOpen, isThere, ON, open, state } from './vault.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { clearTimeout: 'resource://gre/modules/Timer.sys.mjs', setTimeout: 'resource://gre/modules/Timer.sys.mjs' })

const { obs, prefs } = Services

/** Whether passkeys can lie there, too. */
export const PASSKEYS = 'custom.vault.passkeys'

/** NS_ERROR_DOM_INVALID_STATE_ERR, which scripts do not know by its name. To a page it says that there is one already. */
const THERE_ALREADY = 0x8053000b

/** The number in the rules for passkeys for the only kind of key that the program makes. Every site takes it. */
const ES256 = -7

const HOW = { alphabet: 'base64url' }
/** Bytes for the engine are letters for the program. */
const toLetters = bytes => Uint8Array.from(bytes).toBase64({ ...HOW, omitPadding: true })
const toBytes = letters => Array.from(Uint8Array.fromBase64(letters, HOW))

/** What a page has not said, the engine does not have. */
function said(read) {
  try {
    return read()
  } catch {
    return undefined
  }
}

/** An engine without our part of it has no place for this. */
const keeping = said(() => Cc['@mozilla.org/webauthn/service;1'].getService(Ci.nsIWebAuthnKeeping).QueryInterface(Ci.nsIWebAuthnKeeping)) ?? null
export const canKeep = Boolean(keeping)

/** Two words of the page out of which it gets keys for its own locks. The second one can be missing. */
const wordsFor = (first, second) => (first ? [first, second].filter(Boolean).map(toLetters) : undefined)

/* ---- Asking somebody */

/** Each window says how it does that (vault-passkey.mjs): `takeFrom` before anything else, `ask` with a question, `prove` for somebody to show who
 * they are, and `tell`. */
const askers = new WeakMap()
export const setPasskeyAsker = (window, asker) => askers.set(window, asker)

/* ---- What a page wants, from the moment when it asks until somebody has answered */

/** For so long a question waits, and then once more for a password. The rules for passkeys recommend that much, so that there is time for
 * everybody. What the page says about it the engine has cut to two minutes already. */
const WAIT = 'custom.vault.passkeys.wait'
const LONGEST = 5 * 60_000

/** Only one page can ask at a time: the engine ends the one before it. */
let now = null

class Turn {
  #gone = new AbortController()
  #waiting = 0
  /** How the page gets the keyboard again. */
  #giveBack = null
  constructor({ tid, contextId, args, promise, pass }) {
    const browser = BrowsingContext.get(contextId)?.top.embedderElement
    const window = browser?.documentGlobal.browsingContext.topChromeWindow
    // Our question hangs from the name of a page. The small window of an extension has none.
    const asker = window?.gBrowser?.getTabForBrowser(browser) && askers.get(window)
    Object.assign(this, { tid, origin: args.origin, promise, pass, browser, asker, isPassed: false })
  }

  get signal() {
    return this.#gone.signal
  }

  /** Whether nobody waits here any more, because the page has gone or has got its answer from somewhere. */
  get isOver() {
    return this.signal.aborted || this.isPassed
  }

  /** Before anybody looks whether something is here. Whatever comes next, up to there each page sees the same, and cannot tell whose browser this is. */
  begin() {
    this.#giveBack = this.asker.takeFrom(this.browser)
    this.wait()
  }

  /** From now on there is so much time again. */
  wait() {
    lazy.clearTimeout(this.#waiting)
    if (!this.isOver) this.#waiting = lazy.setTimeout(() => this.refuse(), prefs.getIntPref(WAIT, LONGEST))
  }

  /** What somebody says to it: «elsewhere», nothing, or with a yes the one that they have chosen. */
  async ask(kind, more) {
    this.wait()
    const answer = await this.asker.ask({ browser: this.browser, signal: this.signal, origin: this.origin, kind, ...more })
    this.wait()
    return answer
  }

  end(isByPage = false) {
    // Whoever is in the middle of something here hears that it is over, and ends it once more.
    if (this.signal.aborted) return
    lazy.clearTimeout(this.#waiting)
    this.#gone.abort()
    this.#giveBack?.(!isByPage)
    if (now === this) now = null
  }

  /** To Windows, to a phone or to a key in a plug. These have their own questions and limits, and answer the page themselves. */
  elsewhere() {
    if (this.isOver) return
    lazy.clearTimeout(this.#waiting)
    this.isPassed = true
    this.#giveBack?.(false)
    this.pass()
  }

  refuse(why = Cr.NS_ERROR_DOM_NOT_ALLOWED_ERR, isByPage = false) {
    if (!this.signal.aborted) this.promise.reject(why)
    this.end(isByPage)
  }

  /** The page has gone, another one asks, or somebody has stopped it. Whoever has it now takes their question away. */
  stop() {
    if (this.isPassed) platform().reset()
    this.refuse(undefined, true)
  }
}

function begin(turn, work) {
  now?.stop()
  now = turn
  if (!turn.asker) return turn.elsewhere()
  turn.begin()
  work(turn).catch(error => {
    console.error(error)
    if (turn.isOver) return
    turn.asker.tell(error.wrong ?? 'other')
    turn.refuse()
  })
}

/** Whether what we say to the site about it is true: some want to hear that this person has just shown who they are. Opening the file counts for
 * five minutes (keys/src/keeper.rs). Later Windows Hello is asked, and without that the main password, but only for a site that insists. The
 * others hear that nobody has shown it. */
async function prove(turn, { rpId: site, userVerification: wish }) {
  if (wish === 'discouraged' || (await ask('isProved'))) return true
  turn.wait()
  if (state()?.hello.on) {
    try {
      return await ask('prove')
    } catch (error) {
      // There somebody has said no.
      if (error.wrong === 'locked') return false
      console.error(error)
    }
  }
  return wish !== 'required' || turn.asker.prove(site, turn.signal)
}

async function make(turn, args) {
  const { rpId: site, userName: user } = args
  const isMore = args.prf
  const wanted = {
    site,
    user,
    title: args.rpName,
    handle: toLetters(args.userId),
    kinds: args.coseAlgs,
    not: args.excludeList.map(toLetters),
    more: isMore ? (wordsFor(said(() => args.prfEvalFirst), said(() => args.prfEvalSecond)) ?? []) : null,
  }
  /** Somebody can have one for this account already, with which they would not get in any more. Only an open file says so. */
  const kindNow = async () => (isOpen() && (await ask('passkeyPlace', { wanted })) ? 'replace' : 'make')
  const agree = async kind => {
    const answer = await turn.ask(kind, { site, user })
    if (answer === 'elsewhere') turn.elsewhere()
    else if (!answer || !(await open())) turn.refuse()
    return !turn.isOver
  }
  const kind = await kindNow()
  if (!(await agree(kind))) return
  if (kind === 'make' && (await kindNow()) === 'replace' && !(await agree('replace'))) return
  if (!(await prove(turn, args))) return turn.refuse()
  if (turn.isOver) return
  try {
    const { id, attestation, credential, more } = await ask('passkeyMake', { wanted })
    // The page has gone meanwhile. The site does not know this one, and somebody would lose the one that it knows.
    if (turn.isOver) return void (await ask('passkeyTakeBack', { id, credential }))
    keeping.resolveRegister(turn.promise, toBytes(attestation), toBytes(credential), args.credProps, isMore, (more ?? []).map(toBytes))
    turn.asker.tell('made', site)
    turn.end()
  } catch (error) {
    if (error.wrong !== 'exists') throw error
    turn.asker.tell('exists', site)
    turn.refuse(THERE_ALREADY)
  }
}

async function signIn(turn, args) {
  const { rpId: site, conditionallyMediated: isFromList } = args
  const only = args.allowList.map(toLetters)
  const list = () => ask('passkeys', { site, only })
  let all = isOpen() ? await list() : null
  // Nobody is asked for something that is not here. In the list under a field ours stand only while the file is open.
  if (all ? !all.length : isFromList && only.length === 1) return turn.elsewhere()
  // A page can bring that list under a mouse that is just pressing something else. So nobody signs in without a yes to our own question, also not
  // whoever has chosen a line there.
  let chosen = await turn.ask(all ? 'use' : 'open', { site, all })
  if (chosen && chosen !== 'elsewhere' && !all) {
    if (!(await open())) return turn.refuse()
    all = await list()
    if (turn.isOver) return
    if (!all.length) {
      turn.asker.tell('none', site)
      return turn.elsewhere()
    }
    // Opening it was the yes. Only who has several names there has something left to choose.
    chosen = all.length === 1 ? all[0] : await turn.ask('use', { site, all })
  }
  if (chosen === 'elsewhere') return turn.elsewhere()
  if (!chosen || !(await prove(turn, args))) return turn.refuse()
  if (turn.isOver) return
  const { credential } = chosen
  const { data, signature, handle, more } = await ask('passkeySign', { site, credential, sum: toLetters(args.clientDataHash), more: args.prf ? moreFor(args, credential) : null })
  if (turn.isOver) return
  keeping.resolveSign(turn.promise, toBytes(data), toBytes(credential), toBytes(signature), toBytes(handle), (more ?? []).map(toBytes))
  turn.end()
}

/** A page can have its own words for each passkey, or the same for all. */
function moreFor(args, credential) {
  const at = said(() => args.prfEvalByCredentialCredentialId)?.findIndex(id => toLetters(id) === credential) ?? -1
  if (at < 0) return wordsFor(said(() => args.prfEvalFirst), said(() => args.prfEvalSecond)) ?? null
  return wordsFor(args.prfEvalByCredentialEvalFirst[at], args.prfEvalByCredentialEvalSecondMaybe[at] && args.prfEvalByCredentialEvalSecond[at])
}

/* ---- What the engine asks */

const platform = () => keeping.platform

const keeper = {
  QueryInterface: ChromeUtils.generateQI(['nsIWebAuthnService']),

  makeCredential(tid, contextId, args, promise) {
    const turn = new Turn({ tid, contextId, args, promise, pass: () => platform().makeCredential(tid, contextId, args, promise) })
    // Some pages want a key in a plug, or something that only Windows can do.
    const isForOthers = said(() => args.authenticatorAttachment) === 'cross-platform' || args.hints[0] === 'security-key' || said(() => args.largeBlobSupportRequired) || said(() => args.enforceCredentialProtectionPolicy) || !args.coseAlgs.includes(ES256)
    begin(turn, isForOthers ? async () => turn.elsewhere() : () => make(turn, args))
  },

  getAssertion(tid, contextId, args, promise) {
    begin(new Turn({ tid, contextId, args, promise, pass: () => platform().getAssertion(tid, contextId, args, promise) }), turn => signIn(turn, args))
  },

  /** For the list under a field: ours, and then those that Windows knows. */
  getAutoFillEntriesForRpId(site, allowList, callback) {
    const ours = async () => {
      if (!isOpen()) return []
      const all = await ask('passkeys', { site, only: allowList.map(toLetters) })
      return all.map(({ user, credential }) => ({ QueryInterface: ChromeUtils.generateQI(['nsIWebAuthnAutoFillEntry']), provider: 0, userName: user, rpId: site, credentialId: toBytes(credential) }))
    }
    const theirs = new Promise(resolve => platform().getAutoFillEntriesForRpId(site, allowList, { QueryInterface: ChromeUtils.generateQI(['nsIWebAuthnAutoFillEntriesCallback']), resolve, reject: () => resolve([]) }))
    Promise.all([ours().catch(() => []), theirs.catch(() => [])]).then(all => callback.resolve(all.flat()))
  },

  reset() {
    now?.stop()
  },

  cancel(tid) {
    if (now?.tid === tid) now.stop()
  },

  // What the engine asks about a key in a plug.
  pinCallback: (tid, pin) => platform().pinCallback(tid, pin),
  selectionCallback: (tid, index) => platform().selectionCallback(tid, index),
}

/** From now on the engine asks here, or it does as before. */
export function usePasskeys() {
  if (!keeping) return
  const isWanted = isOn() && isThere() && prefs.getBoolPref(PASSKEYS, true)
  if (Boolean(keeping.keeper) !== isWanted) keeping.keeper = isWanted ? keeper : null
}

if (keeping) {
  obs.addObserver(usePasskeys, CHANGED)
  for (const name of [ON, PASSKEYS]) prefs.addObserver(name, usePasskeys)
  // The engine's part lives longer than this one.
  obs.addObserver(() => (keeping.keeper = null), 'xpcom-will-shutdown')
}
