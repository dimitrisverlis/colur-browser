/* Extensions for Chrome, seen from their pages and from their scripts in web pages. Before any script of theirs runs, both
 * get the functions that Chrome has and the engine has not (webstore-bridge.js). The engine calls this when it has
 * prepared one of its own surroundings for scripts (ExtensionPageChild, ExtensionContent). */

import { WebstoreAddresses } from './webstore-addresses.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  addDebuggerToGlobal: 'resource://gre/modules/jsdebugger.sys.mjs',
  ExtensionStorage: 'resource://gre/modules/ExtensionStorage.sys.mjs',
  WebstoreManifest: 'resource://custom/webstore-manifest.sys.mjs',
})
ChromeUtils.defineLazyGetter(lazy, 'runner', () => {
  lazy.addDebuggerToGlobal(globalThis)
  return new Debugger()
})

WebstoreAddresses.learn()

const BRIDGE = 'resource://custom/webstore-bridge.js'
// It runs in every page and beside it, so every process reads it only once. That takes a moment.
let bridge = null
ChromeUtils.compileScript(BRIDGE, { lazilyParse: true }).then(script => (bridge = script))

/** The page that nobody sees, in which the background script runs. */
const BACKGROUND = '/_generated_background_page.html'

/** The text of a file in the package, at once. */
function read(window, address) {
  const request = new window.XMLHttpRequest()
  request.open('GET', address, false)
  request.overrideMimeType('text/plain; charset=utf-8')
  request.send()
  return request.responseText.replace(/^\uFEFF/, '')
}

/** A worker can load more scripts of its package while it runs, and goes on when they have run. A page cannot: its rules
 * forbid to run a text. So this runs them, and only files of the same package. */
function importScripts(window, base, files) {
  for (const file of files) {
    const address = new URL(file, base)
    if (address.origin !== new URL(base).origin) throw new window.DOMException(`Not a file of this extension: ${file}`, 'NetworkError')
    let text
    try {
      text = read(window, address.href)
    } catch {
      throw new window.DOMException(`Cannot load ${file}`, 'NetworkError')
    }
    const end = lazy.runner.makeGlobalObjectReference(window).executeInGlobal(text, { url: address.href })
    if (end && 'throw' in end) throw end.throw?.unsafeDereference?.() ?? end.throw
  }
}

/** What the bridge can ask the browser itself (webstore-parent.js), and what else it cannot know. */
function help(context) {
  const { childManager, contentWindow, extension } = context
  const ask = (what, ...how) => childManager.callParentAsyncFunction(`webstore.${what}`, how)
  WebstoreAddresses.know(context, ask)
  return {
    id: extension.id,
    manifest: extension.manifest.webstore,
    ask,
    isPressed: () => contentWindow.windowUtils.isHandlingUserInput || contentWindow.document.hasValidTransientUserGestureActivation,
  }
}

/** What is stored for this session. The engine keeps it from scripts in web pages. In Chrome an extension can open it for
 * them. */
function stored(context, scope) {
  const { childManager } = context
  const read = what => lazy.ExtensionStorage.deserializeForContext(context, what)
  const changed = childManager.getParentEvent('webstore.onSession')
  const heard = new Map()
  return {
    session(name, what) {
      const answer = childManager.callParentAsyncFunction(`storage.session.${name}`, what === undefined ? [] : [lazy.ExtensionStorage.serializeForContext(context, what)])
      return name === 'get' ? answer.then(Cu.exportFunction(read, scope)) : answer
    },
    events: {
      onSession: {
        addListener(listener) {
          const hear = changes => listener(Cu.cloneInto(Object.fromEntries(Object.entries(changes).map(([name, change]) => [name, read(change)])), scope))
          heard.set(listener, hear)
          changed.addListener(hear)
        },
        removeListener(listener) {
          changed.removeListener(heard.get(listener))
          heard.delete(listener)
        },
        hasListener: listener => heard.has(listener),
      },
    },
  }
}

/** Hands the bridge what it needs and lets it run. It takes the parcel away before anybody else can see it. */
function build(scope, parcel) {
  try {
    Cu.waiveXrays(scope).__webstore = Cu.cloneInto(parcel, scope, { cloneFunctions: true })
    if (bridge) bridge.executeInGlobal(scope, { reportExceptions: true })
    else Services.scriptloader.loadSubScript(BRIDGE, scope)
  } catch (error) {
    Cu.reportError(error)
  }
}

/** The addresses of pages that live in a box. */
const boxes = new Set()

/** In a box the engine takes a page of an extension for a stranger. It still has to read the files of its extension. */
function letRead(window) {
  const { isNullPrincipal, precursorPrincipal } = window.document.nodePrincipal
  if (!isNullPrincipal || !boxes.has(window.location.href.split(/[?#]/)[0])) return
  const home = precursorPrincipal.addonPolicy.getURL()
  const { fetch: theirs } = Cu.waiveXrays(window)
  const answerOf = async address => {
    const answer = await fetch(address)
    const type = answer.headers.get('content-type')
    return new window.Response(Cu.cloneInto(await answer.arrayBuffer(), window), Cu.cloneInto({ headers: { 'content-type': type } }, window))
  }
  const ours = (what, ...how) => {
    const { href } = new URL(what?.url ?? what, window.document.baseURI)
    if (!href.startsWith(home)) return theirs.call(window, what, ...how)
    return new window.Promise((resolve, reject) => answerOf(href).then(resolve, ({ message }) => reject(new window.TypeError(message))))
  }
  Cu.exportFunction(ours, window, { defineAs: 'fetch' })
}

/** Some pages of an extension may run texts as scripts. In Chrome these live in a box, without the rights of the extension
 * (`sandbox` in the manifest). Here the frame around such a page has to say that before the page begins. So this one runs
 * nothing, and begins once more. */
function isBoxed({ contentWindow, extension }) {
  const { frameElement: frame, location } = contentWindow
  const { content_security_policy: rules, sandbox } = extension.manifest.webstore
  const pages = (sandbox?.pages ?? []).map(page => extension.getURL(page))
  if (pages.length && !boxes.size) Services.obs.addObserver(letRead, 'content-document-global-created')
  pages.forEach(page => boxes.add(page))
  if (!frame || !pages.includes(location.origin + location.pathname)) return false
  const before = frame.getAttribute('sandbox')
  frame.setAttribute('sandbox', /\bsandbox ([^;]*)/.exec(rules?.sandbox)?.[1] ?? 'allow-forms allow-modals allow-popups allow-scripts')
  // The page around it waits as if this one had begun only once.
  const { ownerDocument: around } = frame
  const isWaiting = around.readyState !== 'complete'
  if (isWaiting) around.blockUnblockOnload(true)
  const done = () => {
    if (isWaiting) around.blockUnblockOnload(false)
    // This page stays in its box. The next one in the same frame may be another kind.
    if (before === null) frame.removeAttribute('sandbox')
    else frame.setAttribute('sandbox', before)
  }
  frame.addEventListener('load', done, { once: true })
  Cu.blockScriptForGlobal(contentWindow)
  location.replace(location.href)
  return true
}

export const WebstoreScripts = {
  /** A page of the extension: its small window, its panel, its settings, the one that nobody sees, or its background. */
  page(context) {
    const { childManager, contentWindow, extension, viewType } = context
    if (isBoxed(context)) return
    if (viewType.startsWith('devtools')) return this.frame(context, 'tools')
    const isBackground = contentWindow.location.pathname === BACKGROUND
    const script = extension.manifest.webstore.background?.service_worker
    const worker = script ? extension.getURL(script) : null
    const events = Object.fromEntries(['onButton', 'onPanelClosed', 'onPanelOpened'].map(name => [name, childManager.getParentEvent(`webstore.${name}`)]))
    // For the script this is where it is itself. Whatever it names without a full address lies beside it.
    if (isBackground && worker) contentWindow.history.replaceState(null, '', worker)
    build(contentWindow, {
      ...help(context),
      place: isBackground ? 'background' : viewType === 'offscreen' ? 'offscreen' : 'page',
      worker,
      events,
      importScripts: isBackground && worker ? (...files) => importScripts(contentWindow, worker, files) : null,
      mendRules: rules => Cu.cloneInto(lazy.WebstoreManifest.mendRules(Cu.cloneInto(rules, globalThis)), contentWindow),
    })
  },

  /** Its scripts in a web page. */
  script: context => build(context.sandbox, { ...help(context), ...stored(context, context.sandbox), place: 'script' }),

  /** A page of the extension inside a web page, or in the developer tools. The engine gives it only what it gives to scripts
   * in web pages. */
  frame(context, place = 'frame') {
    if (!isBoxed(context)) build(context.contentWindow, { ...help(context), ...stored(context, context.contentWindow), place })
  },
}
