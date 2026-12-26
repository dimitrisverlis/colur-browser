/* Extensions for Chrome, seen from their pages and from their scripts in web pages. Before any script of theirs runs, both
 * get the functions that Chrome has and the engine has not (webstore-bridge.js). The engine calls this when it has
 * prepared one of its own surroundings for scripts (ExtensionPageChild, ExtensionContent). */

import { WebstoreAddresses } from './webstore-addresses.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  addDebuggerToGlobal: 'resource://gre/modules/jsdebugger.sys.mjs',
  errorTextOf: 'resource://custom/driving/failures.sys.mjs',
  ExtensionStorage: 'resource://gre/modules/ExtensionStorage.sys.mjs',
  WebstoreManifest: 'resource://custom/webstore-manifest.sys.mjs',
})
ChromeUtils.defineLazyGetter(lazy, 'runner', () => {
  lazy.addDebuggerToGlobal(globalThis)
  return new Debugger()
})

WebstoreAddresses.learn()

const BESIDE = 'resource://custom/webstore-beside.js'
const BRIDGE = 'resource://custom/webstore-bridge.js'
const WORKER = 'resource://custom/webstore-worker.js'
/** These run in every page and beside it, so every process reads them only once. That takes a moment. */
const ready = new Map()
for (const address of [BESIDE, BRIDGE]) ChromeUtils.compileScript(address, { lazilyParse: true }).then(script => ready.set(address, script))
function runIn(scope, address) {
  try {
    if (ready.has(address)) ready.get(address).executeInGlobal(scope, { reportExceptions: true })
    else Services.scriptloader.loadSubScript(address, scope)
  } catch (error) {
    Cu.reportError(error)
  }
}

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

/** Something that a page of the extension can listen to in the browser itself. */
const events = ({ childManager }, ...names) => Object.fromEntries(names.map(name => [name, childManager.getParentEvent(`webstore.${name}`)]))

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
  Cu.waiveXrays(scope).__webstore = Cu.cloneInto(parcel, scope, { cloneFunctions: true })
  runIn(scope, BRIDGE)
}

/** Mends what is different in a web page itself (webstore-beside.js). `help` is there for a world of driving/ alone. */
function mendBeside(scope, help = null) {
  Cu.waiveXrays(scope).__beside = help && Cu.cloneInto(help, scope, { cloneFunctions: true })
  runIn(scope, BESIDE)
}

/** The field of a window that has the keyboard, with the selection that the engine keeps for it alone. */
function focusedField(window) {
  const element = window && Services.focus.getFocusedElementForWindow(window, false, {})
  const { selection } = element?.editor ?? {}
  return selection ? { element, selection } : null
}

/** What a world can ask about the field that has the keyboard. In Chrome the selection of the whole document is there, until a script takes it to
 * another place. */
function helpWithFields(scope) {
  /** The field from which a script has taken it away. */
  let left = null
  const fieldOf = document => {
    const field = focusedField(document.documentGlobal)
    return field?.element === left ? null : field
  }
  return {
    /** Which element of these trees is the field, or has it in its shadow, and what is marked there. */
    fieldIn(...trees) {
      const { element: field, selection } = fieldOf(trees[0]) ?? {}
      let element = field
      while (element && !trees.includes(element.getRootNode())) element = element.getRootNode().host
      if (!element) return null
      const words = selection.toString()
      // Of a password nobody hears more than how long it is.
      const text = field.type === 'password' ? '\u2022'.repeat(words.length) : words
      // After three presses the engine knows no direction. In Chrome it goes forward then.
      const direction = !text ? 'none' : selection.direction === 'backward' ? 'backward' : 'forward'
      return Cu.cloneInto({ element, text, direction }, scope, { wrapReflectors: true })
    },
    moveInField(document, alter, direction, granularity) {
      const { selection } = fieldOf(document)
      // Something marked has two ends. In Chrome the first step only leads to one of them.
      if (alter !== 'move' || granularity !== 'character' || selection.isCollapsed) selection.modify(alter, direction, granularity)
      else if (/forward|right/.test(direction)) selection.collapseToEnd()
      else selection.collapseToStart()
    },
    /** It is there again as soon as something else is marked in the field, or when the field gets the keyboard anew. */
    leaveField(document) {
      const { element, selection } = fieldOf(document) ?? {}
      if (!element) return
      const comeBack = () => {
        left = null
        element.removeEventListener('blur', comeBack, { mozSystemGroup: true })
        selection.removeSelectionListener(listener)
      }
      const listener = { QueryInterface: ChromeUtils.generateQI(['nsISelectionListener']), notifySelectionChanged: comeBack }
      left = element
      element.addEventListener('blur', comeBack, { mozSystemGroup: true })
      selection.addSelectionListener(listener)
    },
  }
}

/** document.open and what belongs to it. The engine wants the very owner of the page for that (Document::Open), and a world has a list of owners. */
function writeInto(window, document, name, text) {
  const box = new Cu.Sandbox(window, { sandboxPrototype: window, sameZoneAs: window, wantComponents: false, wantXrays: true })
  try {
    Cu.evalInSandbox('(document, name, text) => void Document.prototype[name].call(document, text)', box)(document, name, text)
  } finally {
    Cu.nukeSandbox(box)
  }
}

/** The addresses of pages that live in a box. */
const boxes = new Set()

/** In a box the engine takes a page of an extension for a stranger. It still has to read the files of its extension, and to run its modules. */
function letRead(window) {
  const { isNullPrincipal, precursorPrincipal } = window.document.nodePrincipal
  if (!isNullPrincipal || !boxes.has(window.location.href.split(/[?#]/)[0])) return
  const home = precursorPrincipal.addonPolicy.getURL()
  // An ordinary script runs there, but a module is refused (ModuleLoader). So it runs once more, from an address that belongs to the page itself.
  // One that needs other modules cannot find them from there. ChatGPT runs its tools in such a page, with one module that needs no other.
  const runAgain = async ({ target: script }) => {
    if (script?.localName !== 'script' || script.type !== 'module' || !script.src.startsWith(home)) return
    const answer = await fetch(script.src).catch(() => null)
    // It is not there, so what the page has heard is right.
    if (!answer) return
    const { URL, Blob } = window
    const address = URL.createObjectURL(new Blob([await answer.text()], { type: 'text/javascript' }))
    const again = window.document.createElement('script')
    Object.assign(again, { type: 'module', src: address })
    again.addEventListener('load', () => URL.revokeObjectURL(address), { once: true })
    script.after(again)
  }
  window.addEventListener('error', runAgain, true)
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
    const { contentWindow, extension, viewType } = context
    if (isBoxed(context)) return
    if (viewType.startsWith('devtools')) return this.frame(context, 'tools')
    const isBackground = contentWindow.location.pathname === BACKGROUND
    const script = extension.manifest.webstore.background?.service_worker
    const worker = script ? extension.getURL(script) : null
    // For the script this is where it is itself. Whatever it names without a full address lies beside it.
    if (isBackground && worker) contentWindow.history.replaceState(null, '', worker)
    build(contentWindow, {
      ...help(context),
      place: isBackground ? 'background' : viewType === 'offscreen' ? 'offscreen' : 'page',
      worker,
      events: events(context, 'onButton', 'onNothing', 'onPageEnd', 'onPageEvent', 'onPanelClosed', 'onPanelOpened'),
      failureOf: status => lazy.errorTextOf(status),
      importScripts: isBackground && worker ? (...files) => importScripts(contentWindow, worker, files) : null,
      mendRules: rules => Cu.cloneInto(lazy.WebstoreManifest.mendRules(Cu.cloneInto(rules, globalThis)), contentWindow),
    })
    if (isBackground && worker) runIn(contentWindow, WORKER)
  },

  /** Its scripts in a web page. */
  script(context) {
    const { sandbox } = context
    mendBeside(sandbox)
    build(sandbox, { ...help(context), ...stored(context, sandbox), place: 'script' })
  },

  /** A page of the extension inside a web page, or in the developer tools. The engine gives it only what it gives to scripts
   * in web pages. */
  frame(context, place = 'frame') {
    if (isBoxed(context)) return
    const parcel = { ...help(context), ...stored(context, context.contentWindow), place }
    if (place === 'tools') Object.assign(parcel.events, events(context, 'onPageEnd', 'onPageEvent'))
    build(context.contentWindow, parcel)
  },

  /** A world of its own beside a web page, for an extension that uses the page (driving/). It has none of the functions for extensions in it, only
   * what makes the page look as in Chrome. `isFeigned` and `moved` are about the keyboard (driving/in-page/scripts.sys.mjs). */
  world(scope, { isFeigned, moved, window }) {
    const write = (...how) => writeInto(window, ...how)
    mendBeside(scope, { ...helpWithFields(scope), isFeigned, moved, write })
  },
}
