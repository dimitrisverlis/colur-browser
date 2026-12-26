/* What a page writes into its console, and the errors that nobody caught there (Runtime.consoleAPICalled and Runtime.exceptionThrown of Chrome's
 * protocol). The engine keeps the last of both, so an extension also hears what was said before it came. */

import { addressFor, remoteOf, thrownOf } from './values.sys.mjs'

const { infoFlag, warningFlag } = Ci.nsIScriptError
const storage = Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage)
/** Extensions can let go of everything that came with these lines. This is Chrome's name for it. */
const GROUP = 'console'
/** The engine keeps so many lines of a document. Nobody has to go on using what stood in older ones. */
const MOST = 1000

/** Chrome calls these otherwise. What is null it does not tell. */
const TYPES = {
  countReset: null,
  exception: 'error',
  group: 'startGroup',
  groupCollapsed: 'startGroupCollapsed',
  groupEnd: 'endGroup',
  profile: null,
  profileEnd: null,
  time: null,
  timeLog: 'log',
  timeStamp: null,
  warn: 'warning',
}
/** Lines that carry a text of Chrome's own. */
const TEXTS = {
  clear: () => 'console.clear',
  count: ({ counter }) => `${counter.label}: ${counter.count}`,
  groupEnd: () => 'console.groupEnd',
  timeEnd: ({ timer }) => `${timer.name}: ${timer.duration} ms`,
  timeLog: ({ timer }) => `${timer.name}: ${timer.duration} ms`,
}
/** Scripts of other extensions in the page. */
const isForeign = address => /^moz-extension:/.test(address)

const frameOf = ({ columnNumber, filename, functionName, lineNumber, sourceId = 0 }) => ({
  functionName: functionName ?? '',
  scriptId: String(sourceId),
  url: addressFor(filename),
  lineNumber: Math.max(0, lineNumber - 1),
  columnNumber: Math.max(0, columnNumber - 1),
})

/** One call of a function of `console`. `as` says how much an object in it tells of itself (values.sys.mjs). */
function lineOf(scripts, event, as) {
  const { counter, filename, level, microSecondTimeStamp, stacktrace, timer } = event
  const type = level in TYPES ? TYPES[level] : level
  if (type === null || counter?.error || timer?.error || event.addonId || isForeign(filename)) return null
  const given = [...(event.arguments ?? [])]
  const show = one => {
    const world = scripts.worldFor(one)
    return remoteOf(world, world.refTo(one), { as, group: GROUP })
  }
  const text = TEXTS[level]?.(event)
  // Only with some of its functions the engine writes down where they were called from, and with the others the last place alone.
  const frames = stacktrace?.length ? [...stacktrace] : filename ? [event] : []
  return {
    type,
    args: text === undefined ? given.map(show) : [{ type: 'string', value: text }, ...(level === 'timeLog' ? given.slice(1).map(show) : [])],
    executionContextId: (scripts.running ?? scripts.worldFor(...given)).contextId,
    timestamp: microSecondTimeStamp / 1000,
    ...(frames.length ? { stackTrace: { callFrames: frames.map(frameOf) } } : {}),
  }
}

/** One error. Not the warnings of the engine, nor what is wrong with a style, and nothing of the browser itself. Of some the engine does not know
 * where they were made. Chrome names the page then, and Claude throws away all lines of a page when one names no website. */
function errorOf(scripts, error) {
  const { category, exception, flags, hasException, isPromiseRejection, microSecondTimeStamp, sourceName: filename, stack } = error
  if (flags & (warningFlag | infoFlag) || category !== 'content javascript' || isForeign(filename)) return null
  const world = scripts.worldFor(hasException ? exception : null)
  const { columnNumber, lineNumber, sourceId } = error
  const { functionName, url, ...place } = frameOf({ columnNumber, filename, lineNumber, sourceId })
  const text = isPromiseRejection ? 'Uncaught (in promise)' : 'Uncaught'
  // Of some the engine has kept only the words.
  const about = hasException
    ? thrownOf(world, world.refTo(exception), { stack, text, group: GROUP }).exceptionDetails
    : { exceptionId: 0, text: `${text} ${error.errorMessage}` }
  const exceptionDetails = { ...about, ...place, url: url || scripts.actor.doc.documentURI, executionContextId: world.contextId }
  return { timestamp: microSecondTimeStamp / 1000, exceptionDetails }
}

/** The same for a script that was not run by the page: `end` is what came out of it, and `code` its text. */
export function uncaught(scripts, world, { stack, throw: thrown }, code) {
  const { exceptionDetails } = thrownOf(world, thrown, { code, group: GROUP, stack })
  const url = exceptionDetails.stackTrace?.callFrames[0].url || scripts.actor.doc.documentURI
  return { timestamp: Date.now(), exceptionDetails: { ...exceptionDetails, url, executionContextId: world.contextId } }
}

/* ---- The engine calls each of its listeners for every line of every page in the process, so there is one for all of them */

const listeners = new Map()
const hearLine = event => {
  const { wrappedJSObject: line = event } = event
  listeners.get(line.innerID)?.line(line)
}
const hearError = {
  QueryInterface: ChromeUtils.generateQI(['nsIConsoleListener']),
  observe: error => error instanceof Ci.nsIScriptError && listeners.get(error.innerWindowID)?.error(error),
}

/** Tells what happens in the document of `scripts` from now on, as tell('logged' or 'thrown', what). Gives back { past, end }: a list of the
 * same for what was before, and what ends it. */
export function follow(scripts, tell) {
  const { page } = scripts
  const lines = storage.getEvents(String(page)).map(one => ['logged', lineOf(scripts, one.wrappedJSObject ?? one, 'handle')])
  const isOfPage = one => one instanceof Ci.nsIScriptError && one.innerWindowID === page
  const errors = Services.console.getMessageArray().filter(isOfPage).map(one => ['thrown', errorOf(scripts, one)])
  const past = [...lines, ...errors].filter(([, what]) => what).sort(([, one], [, other]) => one.timestamp - other.timestamp)
  if (!listeners.size) {
    storage.addLogEventListener(hearLine, Services.scriptSecurityManager.getSystemPrincipal())
    Services.console.registerListener(hearError)
  }
  let count = 0
  const pass = (what, found) => {
    if (!found) return
    tell(what, found)
    if (++count % MOST === 0) scripts.letGoOld(GROUP, MOST)
  }
  listeners.set(page, { line: event => pass('logged', lineOf(scripts, event, 'preview')), error: event => pass('thrown', errorOf(scripts, event)) })
  return {
    // Whoever clears the console clears what was before.
    past: past.slice(Math.max(0, past.findLastIndex(([, { type }]) => type === 'clear'))),
    end() {
      if (!listeners.delete(page) || listeners.size) return
      storage.removeLogEventListener(hearLine)
      Services.console.unregisterListener(hearError)
    },
  }
}
