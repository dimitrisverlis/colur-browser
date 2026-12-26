/* Several extensions in one go, with one question for all of them. The engine fetches and checks each, and before it takes one in it waits
 * for an answer (`promptHandler`). Usually that is a question about this one alone. Here all of them wait for the same answer, and the
 * window that gives it says of each what it will be able to do (moving-extensions.mjs).
 *
 * One that wants to use pages in the place of the person is asked about on its own, as always: that is worth a question of its own. */

import { AddonManager } from 'resource://gre/modules/AddonManager.sys.mjs'
import { ExtensionsUI } from 'resource:///modules/ExtensionsUI.sys.mjs'
import { bringThings } from './extension-things.sys.mjs'
import { askAbout, lacksOf, onItsWay, refusal, wantsControl } from './webstore.sys.mjs'
// It puts the sentences about what an extension may do into words of ours.
import './extension-notices.sys.mjs'

/** So many are fetched at the same time. */
const AT_ONCE = 4

/** What it will be able to do, as { sentence, sites }, and what it cannot do here, as names of sentences in texts.mjs. One sentence can be
 * about several sites, and then they are named too. */
function aboutOne({ addon }) {
  const { msgs, dataCollectionPermissions: sends, fullDomainsList } = ExtensionsUI._buildStrings({ addon, permissions: addon.installPermissions })
  const may = [...msgs, ...(sends?.msg && !sends.hasNone ? [sends.msg] : [])].map(sentence => ({ sentence }))
  if (fullDomainsList) may[fullDomainsList.msgIdIndex].sites = [...fullDomainsList.domainsSet]
  return { name: addon.name, may, lacks: lacksOf(addon.id) }
}

/** Whether the engine has it now, also when it was removed a moment ago and could still come back. */
const isHere = async id => Boolean(await AddonManager.getAddonByID(id))

/** One of them on its way. Its `state` is
 * - `coming`: it is being fetched
 * - `asks`: it is here and waits for the answer. `about` says what it wants
 * - `apart`: it waits for a question of its own (ask)
 * - `added`: it is in, and `hasThings` says whether its settings came along
 * - `left`: nobody wanted it after all
 * - `failed`: it did not work, and `reason` names a sentence in texts.mjs */
class One {
  state = 'coming'
  about = null
  reason = ''
  hasThings = false
  #answer = Promise.withResolvers()
  #ended = Promise.withResolvers()
  #tell

  constructor(offer, tell) {
    this.offer = offer
    this.#tell = tell
    // Nobody may be waiting for these any more.
    for (const { promise } of [this.#answer, this.#ended]) promise.catch(() => {})
  }

  #be(state, more) {
    Object.assign(this, { state, ...more })
    this.#tell()
  }

  #fail(error) {
    if (this.state === 'failed') return
    console.warn(error)
    this.#be('failed', { reason: error?.reason ?? 'later' })
    this.#ended.resolve()
  }

  /** Somebody has asked for the same one somewhere else, and is asked about it there. */
  skip() {
    this.#be('left')
  }

  /** Until it is there and waits for an answer, or until it has failed. The signal says that nobody wants it any more. */
  async fetch(signal) {
    try {
      const things = await this.offer.fetch(signal)
      if (wantsControl(things.id)) this.#be('apart', { things })
      else await this.#begin(things, signal)
    } catch (error) {
      if (!this.offer.spare || signal.aborted) return this.#fail(error)
      // Without the internet, or when nobody offers it any more, the file from there does as well.
      try {
        await this.#begin(await this.offer.spare(), signal)
      } catch {
        this.#fail(error)
      }
    }
    return undefined
  }

  #begin(things, signal) {
    const { install, tidy } = things
    const { promise, resolve, reject } = Promise.withResolvers()
    const failed = () => {
      tidy()
      const error = refusal(install)
      reject(error)
      if (this.state !== 'coming') this.#fail(error)
    }
    install.promptHandler = info => {
      this.#be('asks', { about: aboutOne(info), things })
      resolve()
      return this.#answer.promise
    }
    install.addListener({
      onDownloadFailed: failed,
      onDownloadCancelled: failed,
      onInstallFailed: failed,
      onInstallCancelled: () => {
        tidy()
        this.#be('left')
        this.#ended.resolve()
      },
      onInstallEnded: () => {
        tidy()
        this.#ended.resolve()
      },
    })
    // Some of them are only fetched now.
    signal.addEventListener('abort', () => this.state === 'coming' && install.cancel())
    install.install()
    return promise
  }

  /** What somebody has said to it. */
  async answer(yes) {
    if (this.state === 'apart' && !yes) {
      this.things.tidy()
      return this.#be('left')
    }
    if (this.state !== 'asks') return undefined
    if (yes) this.#answer.resolve()
    // The engine takes this for a no.
    else this.#answer.reject()
    await this.#ended.promise
    if (this.state !== 'asks') return undefined
    return this.#added()
  }

  async #added() {
    const { id } = this.things
    const hasThings = await bringThings(id, this.offer).catch(error => {
      console.error(error)
      return false
    })
    this.#be('added', { hasThings })
  }

  /** The question of its own, over the page in this `browser`. */
  async ask(browser) {
    if (this.state !== 'apart') return
    try {
      if (await askAbout(this.things, browser)) await this.#added()
      else this.#be((await isHere(this.things.id)) ? 'added' : 'left')
    } catch (error) {
      this.#fail(error)
    }
  }
}

/** Fetches what these offers lead to (old-extensions.sys.mjs), and calls `changed` whenever something about one of them is new. Gives back
 * { all, ready, answer, stop }: `ready` is over when none of them is on its way any more, `answer` says for which of them it is a yes, and
 * `stop` lets go of all that nobody has said anything about. */
export function fetchSeveral(offers, changed) {
  const stopped = new AbortController()
  const { signal } = stopped
  const all = offers.map(offer => new One(offer, () => signal.aborted || changed()))
  const waiting = [...all]
  /** One of a few that take one after the other. While it is on its way no other window fetches the same one. */
  const work = async () => {
    for (let one = waiting.shift(); one && !signal.aborted; one = waiting.shift()) if ((await onItsWay(one.offer.id, () => one.fetch(signal))) === false) one.skip()
  }
  const ready = Promise.all(Array.from({ length: AT_ONCE }, work))
  return {
    all,
    ready,
    /** The others stay out. Those that ask for themselves do so afterwards. */
    answer: wanted => Promise.all(all.filter(({ state }) => state === 'asks').map(one => one.answer(wanted.includes(one)))),
    async stop() {
      stopped.abort()
      await ready.catch(() => {})
      await Promise.all(all.map(one => one.answer(false)))
    },
  }
}
