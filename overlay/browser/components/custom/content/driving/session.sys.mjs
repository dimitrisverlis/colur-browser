/* One extension that uses one page (chrome.debugger). It hears the commands that Chrome's developer tools know, hands each of them to the
 * part that can do it, and keeps them in their order. What has to happen in the page itself happens in its own process
 * (actors/DrivenChild.sys.mjs).
 *
 * A part is a class with one method for each command, for example 'Page.navigate'({ url }). It is made when somebody first needs it:
 *   constructor(session)    hears of the page and tells the extension what happens with session.say(method, params)
 *   'Domain.command'(params) gives back the answer, or nothing for an empty one. What goes wrong is told with refuse() (errors.sys.mjs)
 *   get wait()              a promise, as long as nothing else may go to the page
 *   hear(what, data, context)  what its other half in a document tells or asks
 *   arrived(context)        another document is there, and the extension has heard of it (frames.sys.mjs)
 *   before(method, params), after(method, params)  right before and after the extension hears of something
 *   end()                   puts everything back as it was */

import { isOpen } from './closed.sys.mjs'
import { Drivers } from './drivers.sys.mjs'
import { GONE, refuse } from './errors.sys.mjs'

/** Which part knows a command. The first line that fits counts. */
const PARTS = [
  [/^Page\.(captureScreenshot|getLayoutMetrics|screencastFrameAck|startScreencast|stopScreencast)$/, 'pictures'],
  [/^Page\.printToPDF$|^IO\./, 'paper'],
  [/^Page\.(addScriptToEvaluateOnNewDocument|createIsolatedWorld|removeScriptToEvaluateOnNewDocument)$/, 'scripts'],
  [/^Page\.(handleFileChooser|setInterceptFileChooserDialog)$|^DOM\.(getFileInfo|setFileInputFiles)$/, 'files'],
  [/^Page\.handleJavaScriptDialog$/, 'messages'],
  [/^(Page|Target|Browser|Inspector)\./, 'pages'],
  [/^(Runtime|Console|Log)\./, 'scripts'],
  [/^(DOM|DOMDebugger|DOMSnapshot|Accessibility|CSS|Overlay)\./, 'document'],
  [/^Input\./, 'hands'],
  [/^(Network|Fetch|Storage)\./, 'network'],
  [/^Emulation\.setFocusEmulationEnabled$/, 'awake'],
  [/^(Emulation|Audits|Performance)\./, 'device'],
]

/** What the browser itself does. It begins at once, also while the page cannot hear. (Page.enable begins at once too, but waits with its
 * answer.) */
const AT_ONCE =
  /^(Audits|Browser|Emulation|Fetch|Network|Performance|Storage|Target)\.|^Page\.(bringToFront|close|disable|enable|getNavigationHistory|handleFileChooser|handleJavaScriptDialog|navigate|navigateToHistoryEntry|reload|resetNavigationHistory|setBypassCSP|setDownloadBehavior|setInterceptFileChooserDialog|setLifecycleEventsEnabled|stopLoading|stopScreencast|screencastFrameAck)$/
const isInput = method => method.startsWith('Input.')
/** These do not wait for the next page while the tab is on its way there: the page that is still here can be seen and pressed. */
const canUseLastPage = method => isInput(method) || /^Page\.(captureScreenshot|startScreencast)$/.test(method)

const ACTOR = 'CustomDriven'
const NOTES = 'custom:driven'

/** The number of a tab → its session. A page has only one driver at a time. */
const sessions = new Map()

/** What new documents of a tab have to know before their first script. Each tab has an entry of its own, so that no other page has to read it. */
function publish(browserId) {
  const { sharedData } = Services.ppmm
  const session = sessions.get(browserId)
  if (session) sharedData.set(`${NOTES}:${browserId}`, session.notes)
  else sharedData.delete(`${NOTES}:${browserId}`)
  sharedData.flush()
}

export class Session {
  /** The one that uses this tab now. */
  static of = browserId => sessions.get(browserId) ?? null

  /** What the extension has turned on: 'Page', 'Runtime' … */
  on = new Set()
  /** For every document of the tab, by the name of the part that wrote it (note). */
  notes = {}
  parts = {}
  isOver = false
  /** Done when all commands so far have begun, and when each of them has begun or waits for the next page. */
  #begun = Promise.resolve()
  #passed = Promise.resolve()

  constructor({ browser, extension, tell }) {
    this.browserId = browser.browserId
    this.extension = extension
    this.tellExtension = tell
  }

  /** The tab as it is now. Never keep any of these: they change with the page, and when the tab goes to another window. */
  get top() {
    return BrowsingContext.getCurrentTopByBrowserId(this.browserId)
  }
  get browser() {
    return this.top?.embedderElement ?? null
  }
  get window() {
    return this.browser?.documentGlobal ?? null
  }
  get tab() {
    return this.window?.gBrowser.getTabForBrowser(this.browser) ?? null
  }
  /** The page and all frames in it, of all processes. */
  get contexts() {
    return this.top?.getAllBrowsingContextsInSubtree() ?? []
  }

  part(name) {
    return (this.parts[name] ??= new (ChromeUtils.importESModule(`resource://custom/driving/${name}.sys.mjs`).default)(this))
  }

  begin() {
    sessions.set(this.browserId, this)
    if (sessions.size === 1) {
      const capture = { capture: true, mozSystemGroup: true }
      ChromeUtils.registerWindowActor(ACTOR, {
        parent: { esModuleURI: 'resource://custom/actors/DrivenParent.sys.mjs' },
        child: {
          esModuleURI: 'resource://custom/actors/DrivenChild.sys.mjs',
          events: { DOMWindowCreated: {}, DOMDocElementInserted: {}, DOMContentLoaded: capture, load: capture, pageshow: capture },
        },
        // Never without this: in pages of the browser itself a script of an extension would have the rights of the browser.
        remoteTypes: ['web', 'file'],
        messageManagerGroups: ['browsers'],
        allFrames: true,
      })
    }
    this.note('own', this.extension.id)
    for (const name of ['frames', 'messages']) this.part(name)
    this.#empty()
    this.toAll('begin')
    // A page that comes back out of the memory would not be told of anything that has changed meanwhile.
    this.top.sessionHistory?.evictAllDocumentViewers()
  }

  /** What the browser has filled in before is taken out again (actors/DrivenChild.sys.mjs), also in other tabs that the page can reach: one that
   * has opened the other, or was opened by it. Where an extension has been already nothing was filled in since (drivers.sys.mjs). What stands there
   * has come from the person. */
  #empty() {
    for (const top of this.top.group.getToplevels()) {
      for (const { currentWindowGlobal: page } of top.getAllBrowsingContextsInSubtree()) {
        try {
          if (!Drivers.hasBeenIn(page)) page.getActor(ACTOR).sendAsyncMessage('empty')
        } catch {
          // Nothing of ours is in there, or it is just going away.
        }
      }
    }
  }

  end() {
    if (this.isOver) return
    // For the page its last press would still count, and nobody would hold it back any more (beside-person.sys.mjs).
    const isPressed = Boolean(this.parts.hands?.hasPressed)
    this.isOver = true
    for (const part of Object.values(this.parts).reverse()) {
      try {
        part.end?.()
      } catch (error) {
        Cu.reportError(error)
      }
    }
    this.toAll('end', { isPressed })
    sessions.delete(this.browserId)
    publish(this.browserId)
    if (!sessions.size) ChromeUtils.unregisterWindowActor(ACTOR)
  }

  /* ---- To the extension */

  /** Something has happened. Only for what the extension has turned on. */
  say(method, params = {}) {
    const parts = Object.values(this.parts)
    for (const part of parts) part.before?.(method, params)
    if (this.on.has(method.split('.')[0])) this.tell(method, params)
    for (const part of parts) part.after?.(method, params)
  }
  /** The same for what comes without being asked for. */
  tell(method, params = {}) {
    if (!this.isOver) this.tellExtension(method, params)
  }

  /* ---- To the page */

  /** Whether scripts, presses and keys may go into this frame. */
  mayUse = context => context?.top.browserId === this.browserId && isOpen(this.extension.policy, context)

  /** Our half in a document, or nothing when the document is closed to the extension or gone. */
  inside(context) {
    if (!this.mayUse(context)) return null
    try {
      return context.currentWindowGlobal.getActor(ACTOR)
    } catch {
      return null
    }
  }

  /** Asks a part in a document: ask(context, 'scripts.evaluate', data). */
  async ask(context, what, data) {
    const actor = this.inside(context) ?? refuse('Not attached to an active page')
    let answer
    try {
      answer = await actor.sendQuery(what, data)
    } catch (error) {
      // The document has gone meanwhile.
      if (['AbortError', 'InvalidStateError'].includes(error.name)) refuse(GONE)
      throw error
    }
    if (answer?.refused) refuse(answer.refused.message, answer.refused.code, answer.refused.data)
    return answer
  }

  /** Tells all documents of the tab. */
  toAll(what, data) {
    for (const context of this.contexts) this.inside(context)?.sendAsyncMessage(what, data)
  }

  /** What every document of the tab has to know before its first script. In the page it is this.notes[name]. */
  note(name, value) {
    this.notes[name] = value
    publish(this.browserId)
  }

  /* ---- Commands */

  #find(method) {
    const name = PARTS.find(([which]) => which.test(method))?.[1]
    const part = name && this.part(name)
    if (typeof part?.[method] !== 'function') refuse(`'${method}' wasn't found`, -32601)
    return params => part[method](params)
  }

  /** The page gets one thing after the other, and nothing while it goes to another page or shows a message. */
  quiet() {
    return this.#quietFor()
  }
  /** `held()` is called when the next page is what it waits for. */
  async #quietFor({ isFree = false, held } = {}) {
    for (;;) {
      const { frames, ...others } = this.parts
      const next = isFree ? null : frames.wait
      if (next) held?.()
      const wait = next ?? Object.values(others).map(part => part.wait).find(Boolean)
      if (!wait) return
      await wait
    }
  }

  /** Does what the extension wants. Commands begin in the order in which they came. */
  async run(method, params = {}) {
    const work = this.#find(method)
    // While a message is open the engine of Chrome says yes to all presses and drops them.
    if (AT_ONCE.test(method) || (isInput(method) && this.parts.messages.isOpen)) {
      const answer = work(params)
      // It can have turned on what they are told with.
      this.parts.messages.tellOpen()
      return (await answer) ?? {}
    }
    const isFree = canUseLastPage(method)
    const [before, passed] = [this.#begun, this.#passed]
    const { promise: begun, resolve: begin } = Promise.withResolvers()
    const { promise: passes, resolve: pass } = Promise.withResolvers()
    this.#begun = Promise.all([before, begun])
    this.#passed = passes
    const patience = this.parts.messages.patience()
    const start = async () => {
      try {
        await passed
        if (!isFree) {
          if (this.parts.frames.wait) pass()
          await before
        }
        if (!isInput(method)) await this.#quietFor({ isFree, held: pass })
        // Whoever has given up has heard why, and does not want it any more. In a list, so that nobody waits here for its end.
        return this.isOver || patience.isOver ? [] : [work(params)]
      } finally {
        begin()
        pass()
      }
    }
    try {
      const [answer] = await Promise.race([start(), patience.late])
      return (await Promise.race([answer, patience.late])) ?? {}
    } finally {
      patience.stop()
    }
  }
}
