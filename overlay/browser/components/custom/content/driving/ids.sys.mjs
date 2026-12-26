/* The names of pages, frames and loads, as Chrome's protocol wants them: 32 signs, of which the first says what it is and the rest is a number.
 * For tabs and frames that is the engine's own, so nobody has to remember it. Loads and pages that are no tabs get one of ours. */

const idOf = (kind, number) => (kind + number.toString(16).padStart(31, '0')).toUpperCase()

/** A tab keeps its number for as long as it lives. Its BrowsingContext is another one after nearly every page. */
export const frameIdOf = context => (context.parent ? idOf('F', context.id) : idOf('A', context.browserId))

/** The frame of this name, if there is one now. */
export function contextOf(id) {
  if (typeof id !== 'string' || !/^[AF][0-9A-F]{31}$/.test(id)) return null
  const number = parseInt(id.slice(1), 16)
  return (id[0] === 'A' ? BrowsingContext.getCurrentTopByBrowserId(number) : BrowsingContext.get(number)) ?? null
}

/** A tab that sleeps has no number, only that of the extensions. */
export const sleepingIdOf = tabId => idOf('B', tabId)
/** A page of an extension that is no tab, such as its panel. */
export const viewIdOf = number => idOf('E', number)
/** The kind of window or container to which a page belongs. Pages of one kind share their cookies. */
export const browserContextIdOf = ({ originAttributes: { userContextId } }) => idOf('C', userContextId)

let last = 0
export const newLoaderId = () => idOf('D', ++last)

/** Which load a document came from. Also of those that were there before, and of those that come back out of the memory. */
const loaders = new WeakMap()
export const setLoaderId = (windowGlobal, id) => void loaders.set(windowGlobal, id)
export const hasLoaderId = windowGlobal => loaders.has(windowGlobal)
export function loaderIdOf(windowGlobal) {
  if (!windowGlobal) return ''
  if (!loaders.has(windowGlobal)) loaders.set(windowGlobal, newLoaderId())
  return loaders.get(windowGlobal)
}

/** Seconds that only grow. All events have to use the same clock. */
export const now = () => ChromeUtils.now() / 1000
