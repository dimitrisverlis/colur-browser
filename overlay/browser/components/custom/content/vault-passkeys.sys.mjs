/* Passkeys in the locked file (vault.sys.mjs). When a page wants one, the engine asks here before anybody else (patches/passkeys.patch), and somebody
 * chooses: it stays among their passwords, or it goes elsewhere as before, to Windows, to a phone or to a key in a plug. The program makes the
 * keys and signs with them (keys/src/passkey.rs). Nobody here ever sees one. */

import { ask, CHANGED, isOn, isOpen, isThere, ON, open } from './vault.sys.mjs'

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

/** Each window says how it asks (vault-passkey.mjs). */
const askers = new WeakMap()
export const setPasskeyAsker = (window, asker) => askers.set(window, asker)

/* ---- What a page wants, from the moment when it asks until somebody has answered */

/** Only one page can ask at a time: the engine ends the one before it. */
let now = null

class Turn {
  #gone = new AbortController()
  constructor({ tid, contextId, promise, pass }) {
    const browser = BrowsingContext.get(contextId)?.top.embedderElement
    const window = browser?.documentGlobal.browsingContext.topChromeWindow
    Object.assign(this, { tid, promise, pass, browser, asker: window && askers.get(window), isPassed: false })
  }

  get signal() {
    return this.#gone.signal
  }

  end() {
    this.#gone.abort()
    if (now === this) now = null
  }

  /** To Windows, to a phone or to a key in a plug. These have their own questions, and answer the page themselves. */
  elsewhere() {
    if (this.signal.aborted) return
    this.isPassed = true
    this.pass()
  }

  refuse(why = Cr.NS_ERROR_DOM_NOT_ALLOWED_ERR) {
    if (!this.signal.aborted) this.promise.reject(why)
    this.end()
  }

  /** The page has gone, another one asks, or somebody has stopped it. Whoever has it now takes their question away. */
  stop() {
    if (this.isPassed) platform().reset()
    this.refuse()
  }

  /** Nobody can answer twice, and not for a page that has gone. */
  async answer(find, give) {
    const found = await find()
    if (this.signal.aborted) return
    give(found)
    this.end()
  }
}

function begin(turn, work) {
  now?.stop()
  now = turn
  if (!turn.asker) return turn.elsewhere()
  work(turn).catch(error => {
    console.error(error)
    if (turn.signal.aborted) return
    turn.asker.tell(error.wrong ?? 'other')
    turn.refuse()
  })
}

async function make(turn, args) {
  const { rpId: site, userName: user } = args
  const answer = await turn.asker.ask({ browser: turn.browser, signal: turn.signal, kind: 'make', site, user })
  if (answer === 'elsewhere') return turn.elsewhere()
  if (!answer || !(await open())) return turn.refuse()
  if (turn.signal.aborted) return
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
  try {
    await turn.answer(
      () => ask('passkeyMake', { wanted }),
      ({ attestation, credential, more }) => {
        keeping.resolveRegister(turn.promise, toBytes(attestation), toBytes(credential), args.credProps, isMore, (more ?? []).map(toBytes))
        turn.asker.tell('made', site)
      },
    )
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
  const wasOpen = isOpen()
  let all = wasOpen ? await list() : null
  // Nobody is asked for something that is not here. In the list under a field ours stand only while the file is open.
  if (all ? !all.length : isFromList && only.length === 1) return turn.elsewhere()
  // Somebody has chosen this one under a field a moment ago.
  let [chosen] = isFromList && all?.length === 1 && only.length === 1 ? all : []
  const choose = () => turn.asker.ask({ browser: turn.browser, signal: turn.signal, kind: all ? 'use' : 'open', site, all })
  if (!chosen) {
    let answer = await choose()
    if (answer && answer !== 'elsewhere' && !all) {
      if (!(await open())) return turn.refuse()
      all = await list()
      if (turn.signal.aborted) return
      if (!all.length) {
        turn.asker.tell('none', site)
        return turn.elsewhere()
      }
      // Opening it was the yes. Only who has several names there has something left to choose.
      answer = all.length === 1 ? all[0] : await choose()
    }
    if (answer === 'elsewhere') return turn.elsewhere()
    if (!answer) return turn.refuse()
    chosen = answer
  }
  if (turn.signal.aborted) return
  const { credential } = chosen
  await turn.answer(
    () => ask('passkeySign', { site, credential, sum: toLetters(args.clientDataHash), more: args.prf ? moreFor(args, credential) : null }),
    ({ data, signature, handle, more }) => keeping.resolveSign(turn.promise, toBytes(data), toBytes(credential), toBytes(signature), toBytes(handle), (more ?? []).map(toBytes)),
  )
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
    const turn = new Turn({ tid, contextId, promise, pass: () => platform().makeCredential(tid, contextId, args, promise) })
    // Some pages want a key in a plug, or something that only Windows can do.
    const isForOthers = said(() => args.authenticatorAttachment) === 'cross-platform' || args.hints[0] === 'security-key' || said(() => args.largeBlobSupportRequired) || !args.coseAlgs.includes(ES256)
    begin(turn, isForOthers ? async () => turn.elsewhere() : () => make(turn, args))
  },

  getAssertion(tid, contextId, args, promise) {
    begin(new Turn({ tid, contextId, promise, pass: () => platform().getAssertion(tid, contextId, args, promise) }), turn => signIn(turn, args))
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
