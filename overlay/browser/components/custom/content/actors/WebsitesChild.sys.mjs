/* What a website finds in Chrome when an extension names it: chrome.runtime with sendMessage and connect, and lastError.
 * The engine wakes this only in the pages in question (webstore-websites.sys.mjs), and it carries the messages as it does
 * between two extensions. */

import { ExtensionCommon } from 'resource://gre/modules/ExtensionCommon.sys.mjs'
import { ExtensionUtils } from 'resource://gre/modules/ExtensionUtils.sys.mjs'
import { Port } from 'resource://gre/modules/ExtensionChild.sys.mjs'
import { WebstorePackage } from '../webstore-package.sys.mjs'
import { WebstoreWebsites } from '../webstore-websites.sys.mjs'

const { getUniqueId } = ExtensionUtils

/** The page's end of a connection. */
class PagePort extends Port {
  sendPortMessage(message) {
    super.sendPortMessage(this.context.plain(message))
  }

  /** As in Chrome, lastError says why it ended while the page hears that it has ended. */
  async recvPortDisconnect({ error }) {
    const { context, onDisconnect } = this
    this.conduit.close()
    if (!context.active) return
    context.lastError = error ? context.normalizeError(error) : null
    await Promise.all(onDisconnect.emit(this.api))
    context.lastError = null
  }
}

/** The page in the place where the engine expects a page or a script of an extension. It has no id, and by that the main
 * process knows it as a website. */
class PageContext extends ExtensionCommon.BaseContext {
  constructor(window) {
    super('content_child', { manifestVersion: 3, canAccessWindow: () => true })
    this.setContentWindow(window)
  }

  get cloneScope() {
    return this.contentWindow
  }

  get principal() {
    return this.contentWindow.document.nodePrincipal
  }

  logActivity() {}

  /** Chrome sends JSON. Whatever does not fit into it stays behind, and nothing becomes null. */
  plain(message) {
    let text
    try {
      text = this.jsonStringify(message ?? null)
    } catch {
      // It goes round in a circle, for example.
    }
    if (text === undefined) throw new this.Error('Could not serialize message.')
    return JSON.parse(text)
  }

  /** The id under which the engine knows an extension. */
  idOf(name, work) {
    if (typeof name !== 'string' || !name) throw new this.Error(`chrome.runtime.${work}() called from a webpage must specify an Extension ID (string) for its first argument.`)
    const id = WebstorePackage.isStoreId(name) ? name : WebstorePackage.idOf(name)
    if (!WebstorePackage.isStoreId(id)) throw new this.Error(`Invalid extension id: '${name}'`)
    return id
  }

  ask(kind, question) {
    const conduit = this.openConduit({}, { query: [kind] })
    return conduit[`query${kind}`](question).finally(() => conduit.close())
  }

  /** The answer comes to a function at the end, or as a promise. */
  sendMessage(name, message, ...rest) {
    const extensionId = this.idOf(name, 'sendMessage')
    const holder = new StructuredCloneHolder('Website/sendMessage', null, this.plain(message))
    const callback = rest.findLast(one => typeof one === 'function')
    return this.wrapPromise(this.ask('RuntimeMessage', { extensionId, holder }), callback)
  }

  connect(name, how) {
    const extensionId = this.idOf(name, 'connect')
    const title = typeof how?.name === 'string' ? how.name : ''
    const portId = getUniqueId()
    const port = new PagePort(this, portId, title)
    this.ask('PortConnect', { extensionId, portId, name: title }).catch(error => port.recvPortDisconnect({ error }))
    return port.api
  }
}

function give(window) {
  const page = Cu.waiveXrays(window)
  // It is here already, or the page has something of its own under this name.
  if (Object.hasOwn(page, 'chrome')) return
  const context = new PageContext(window)
  const runtime = { connect: context.connect.bind(context), sendMessage: context.sendMessage.bind(context) }
  const chrome = Cu.waiveXrays(Cu.cloneInto({ runtime }, window, { cloneFunctions: true }))
  const lastError = () => (context.lastError ? Cu.cloneInto({ message: context.lastError.message }, window) : undefined)
  Object.defineProperty(chrome.runtime, 'lastError', { get: Cu.exportFunction(lastError, window), configurable: true, enumerable: true })
  page.chrome = chrome
}

export class CustomWebsitesChild extends JSWindowActorChild {
  /** Before the scripts of the page (the first event does not happen in every frame, but then the second does), and when
   * somebody goes back to a page from before the extension came. */
  handleEvent() {
    if (WebstoreWebsites.isNamed(this.document)) give(this.document.defaultView)
  }

  /** The page is open, and the extension has just come. */
  receiveMessage() {
    this.handleEvent()
  }
}
