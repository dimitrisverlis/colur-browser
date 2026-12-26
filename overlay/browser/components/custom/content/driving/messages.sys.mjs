/* What a page says and asks in front of itself (alert, confirm, prompt, the question before leaving), for the extension that uses the page. All
 * of it passes through one function of the engine in the main process, whatever process the page is in. The extension may answer first, in a
 * moment in which nobody has seen anything. After that the window comes as always, and both can answer: the person with its buttons, and the
 * extension with Page.handleJavaScriptDialog. */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { INVALID, ProtocolError, check, refuse } from './errors.sys.mjs'
import { isOpen } from './closed.sys.mjs'
import { frameIdOf } from './ids.sys.mjs'
import { Session } from './session.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { PromptParent: 'resource:///actors/PromptParent.sys.mjs' })

/** For so long nobody sees a window that has just opened. */
const QUIET = 300
/** For so long a command waits for the answer to a message. In Chrome it would wait for ever, and nobody would learn why. */
const PATIENCE = 10_000
/** From its second message on a page has a small box in it, and the engine another name for the window. Windows for a name and a password are
 * none of these. */
const KINDS = { alert: 'alert', alertCheck: 'alert', confirm: 'confirm', confirmCheck: 'confirm', prompt: 'prompt' }

function kindOf({ inPermitUnload, modalType, promptType }) {
  if (modalType !== Ci.nsIPrompt.MODAL_TYPE_CONTENT) return null
  return inPermitUnload ? 'beforeunload' : KINDS[promptType]
}

/** What the extension hears of a message. */
function aboutOf(context, kind, { text, value }) {
  return {
    url: context.currentWindowGlobal.documentURI.spec,
    frameId: frameIdOf(context),
    message: kind === 'beforeunload' ? '' : text,
    type: kind,
    hasBrowserHandler: true,
    defaultPrompt: kind === 'prompt' ? value : '',
  }
}

/** The engine's own function, as long as ours stands in its place. */
let show = null
let listeners = 0

function hear(how) {
  const { browsingContext: context } = this
  const session = context && Session.of(context.top.browserId)
  const kind = kindOf(how)
  const open = () => show.call(this, how)
  // What a frame of another extension asks, or the reader for PDFs, only the person may answer.
  return kind && session?.mayUse(context) ? session.part('messages').meet(context, kind, how, open) : open()
}

/** The engine brings a page to the front that asks whether somebody really wants to leave it (tabbrowser.js). Whoever looks at another one goes on
 * doing so and sees a sign at the tab, unless it is the person who closes it. */
function openBehind({ parts, tab, window }, open) {
  if (!tab || (tab._pendingPermitUnload && !parts.pages?.isClosing)) return open()
  const stay = event => {
    event.stopImmediatePropagation()
    if (!tab.selected) tab.attention = true
  }
  window.addEventListener('DOMWillOpenModalDialog', stay, true)
  try {
    return open()
  } finally {
    window.removeEventListener('DOMWillOpenModalDialog', stay, true)
  }
}

/** It is the person who leaves the page. When a tab or a window closes, the event with which they do that is still under way: the engine waits for
 * the answer in the middle of it. Whoever types an address or presses a button of ours has just pressed something in our window. */
function isLeftByPerson({ parts, tab, window }) {
  if (!tab || parts.pages?.isClosing || parts.frames.asked.size) return false
  if (window.event?.isTrusted) return true
  return tab.selected && !parts.hands?.hasPressed && !tab.closing && window.document.hasValidTransientUserGestureActivation
}

/** The windows with a message in front of a page. */
function windowsAt(browser) {
  const { gBrowser } = browser?.documentGlobal ?? {}
  // The tab can close meanwhile.
  if (!gBrowser?.getTabForBrowser(browser)) return null
  return gBrowser.getTabDialogBox(browser).getContentDialogManager().dialogs
}

/** The buttons of the window that is there. It may still be opening. */
function press(browser, id, accept, words, tries = 40) {
  const dialogs = windowsAt(browser)
  if (!dialogs) return
  const parts = dialogs.find(({ promptID }) => promptID === id)?.frameContentWindow?.Dialog?.ui
  if (!parts?.button0) return void (tries && setTimeout(press, 50, browser, id, accept, words, tries - 1))
  if (accept && words !== undefined) parts.loginTextbox.value = words
  // An alert has only one button.
  ;(accept || parts.button1.hidden ? parts.button0 : parts.button1).click()
}

export default class Messages {
  /** Those that are open now, the last one on top: { kind, gone, about, isTold, isAnswered,
   * answer(accept, words), leaveToPerson() }. Usually there is only one. */
  #open = []
  /** The commands that go to the page and are not done yet: { giveUp, timer }. */
  #waiting = new Set()

  constructor(session) {
    this.session = session
    this.#findOpen()
    if (listeners++) return
    const { prototype } = lazy.PromptParent
    show = prototype.openPromptWithTabDialogBox
    prototype.openPromptWithTabDialogBox = hear
  }

  /** What is still open is there for the person alone from now on. */
  end() {
    for (const one of this.#open) one.leaveToPerson()
    for (const { timer } of this.#waiting) clearTimeout(timer)
    if (!--listeners) lazy.PromptParent.prototype.openPromptWithTabDialogBox = show
  }

  get isOpen() {
    return this.#open.length > 0
  }
  /** In Chrome a page answers nothing while such a window is open. */
  get wait() {
    return this.#open.at(-1)?.gone ?? null
  }

  /** A message can be there already when somebody begins to use the page. */
  #findOpen() {
    const { browser, extension, top } = this.session
    for (const { frameContentWindow: view, promptID } of windowsAt(browser) ?? []) {
      const { args } = view?.Dialog ?? {}
      const kind = args?.inPermitUnload ? 'beforeunload' : KINDS[args?.promptType]
      const context = args?.owningBrowsingContext ?? top
      if (!kind || !isOpen(extension.policy, context)) continue
      const { promise: gone, resolve: leave } = Promise.withResolvers()
      const isAsking = kind === 'prompt'
      const answer = (accept, words) => press(this.session.browser, promptID, accept, isAsking ? (words ?? '') : undefined)
      const one = { gone, kind, about: aboutOf(context, kind, args), isAnswered: false, answer, leaveToPerson() {} }
      this.#open.push(one)
      const closed = () => {
        this.#remove(one)
        const isYes = !args.promptAborted && (kind === 'alert' || Boolean(args.ok))
        const userInput = (isAsking && isYes && args.value) || ''
        this.session.say('Page.javascriptDialogClosed', { frameId: one.about.frameId, result: isYes, userInput })
        leave()
      }
      // By then the window has written down what was pressed.
      view.addEventListener('dialogclosing', () => Services.tm.dispatchToMainThread(closed), { once: true })
    }
  }

  /** Tells of what is open, as soon as the extension wants to hear of it. */
  tellOpen() {
    if (!this.session.on.has('Page')) return
    for (const one of this.#open.filter(({ isTold }) => !isTold)) {
      one.isTold = true
      this.session.say('Page.javascriptDialogOpening', one.about)
    }
  }

  #remove(one) {
    this.#open = this.#open.filter(other => other !== one)
    if (!this.isOpen) for (const { timer } of this.#waiting) clearTimeout(timer)
  }

  async meet(context, kind, how, open) {
    const { session } = this
    const about = aboutOf(context, kind, how)
    const { frameId } = about
    const isAsking = kind === 'prompt'
    const isByPerson = kind === 'beforeunload' && isLeftByPerson(session)
    const { promise: gone, resolve: leave } = Promise.withResolvers()
    const { promise: first, resolve: decide } = Promise.withResolvers()
    const one = { gone, kind, about, isAnswered: false, answer: (accept, words) => decide({ accept, words }), leaveToPerson: decide }
    // The person sees at once what holds them back, and only they can say that they stay.
    if (isByPerson) one.answer = accept => accept && decide({ accept })
    this.#open.push(one)
    for (const waiting of this.#waiting) this.#hurry(waiting)
    this.tellOpen()
    // Without Page.enable the extension does not know of it, and nobody needs to wait for its answer.
    if (session.on.has('Page') && !isByPerson) setTimeout(decide, QUIET)
    else decide()
    try {
      const quick = await first
      if (quick) {
        const { accept, words = '' } = quick
        const value = isAsking && accept ? { value: words } : {}
        return Object.assign(how, { promptAborted: false, ok: accept, buttonNumClicked: accept ? 0 : 1, ...value })
      }
      // The page can have gone away in this moment.
      if (!context.currentWindowGlobal) return Object.assign(how, { promptAborted: true, ok: false })
      // Now everybody sees it.
      one.answer = (accept, words) => (accept || !isByPerson) && press(session.browser, how._remoteId, accept, isAsking ? (words ?? '') : undefined)
      return await (kind === 'beforeunload' ? openBehind(session, open) : open())
    } finally {
      this.#remove(one)
      if (kind === 'beforeunload' && !how.ok && !session.isOver) session.part('frames').stayed()
      // An alert can only be closed.
      const isYes = kind === 'alert' || Boolean(how.ok)
      session.say('Page.javascriptDialogClosed', { frameId, result: isYes && !how.promptAborted, userInput: (isAsking && how.ok && how.value) || '' })
      // Whoever has waited for this begins only when the page has its answer.
      Services.tm.dispatchToMainThread(leave)
    }
  }

  'Page.handleJavaScriptDialog'(params) {
    const { accept, promptText } = check(params, { accept: 'boolean', promptText: 'string?' })
    const one = this.#open.findLast(({ isAnswered }) => !isAnswered)
    // Without Page.enable an extension hears of no message, and cannot answer one.
    if (!one || !this.session.on.has('Page')) refuse('No dialog is showing', INVALID)
    one.isAnswered = true
    one.answer(accept, promptText)
    return one.gone.then(() => {})
  }

  /* ---- Commands that wait */

  #hurry(waiting) {
    clearTimeout(waiting.timer)
    waiting.timer = setTimeout(waiting.giveUp, PATIENCE)
  }

  /** For a command that goes to the page. `late` fails with the reason as soon as a message has kept it waiting for too long. `stop()` has to be
   * called when it is done. */
  patience() {
    const { promise: late, reject } = Promise.withResolvers()
    const waiting = { late, isOver: false, stop: () => (clearTimeout(waiting.timer), this.#waiting.delete(waiting)) }
    waiting.giveUp = () => {
      waiting.isOver = true
      const { kind } = this.#open.at(-1)
      // Not what the message says: a page could put words into it that an extension takes for an error of the browser.
      const words = `The page shows a message (${kind}) and does nothing until somebody has answered it (Page.handleJavaScriptDialog).`
      reject(new ProtocolError(words))
    }
    this.#waiting.add(waiting)
    if (this.isOpen) this.#hurry(waiting)
    return waiting
  }
}
