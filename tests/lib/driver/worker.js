// An extension that uses a page as Claude and ChatGPT do: everything goes through chrome.debugger.
importScripts('answer.js')

let heard = []
chrome.debugger.onEvent.addListener((source, method, params) => heard.push({ source, method, params }))
chrome.debugger.onDetach.addListener((source, reason) => heard.push({ source, reason }))

/** What went wrong, as somebody reads it who gives a function: in lastError. */
const called = (work, ...how) => new Promise(resolve => work(...how, value => resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : { value: value ?? null })))

serve('worker', {
  attach: (target, version = '1.3') => called(chrome.debugger.attach, target, version),
  detach: target => called(chrome.debugger.detach, target),
  send: (target, method, params) => called(chrome.debugger.sendCommand, target, method, params),
  /** Several at once, without waiting for one another. */
  sendAll: (target, all) => Promise.all(all.map(([method, params]) => called(chrome.debugger.sendCommand, target, method, params))),
  /** Presses the mouse at a point, and lets go of the page so many milliseconds later. */
  async pressAndLeave(target, { x, y }, ms) {
    for (const type of ['mousePressed', 'mouseReleased']) await called(chrome.debugger.sendCommand, target, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    await new Promise(resolve => setTimeout(resolve, ms))
    return called(chrome.debugger.detach, target)
  },
  targets: () => chrome.debugger.getTargets(),
  tabs: async address => (await chrome.tabs.query({})).filter(({ url }) => url.startsWith(address)).map(({ id }) => id),
  /** What it has heard since the last time, or as soon as there is one of this name. */
  async heard(name, ms = 5000) {
    for (const end = Date.now() + ms; name && Date.now() < end && !heard.some(({ method, reason }) => method === name || reason === name); await new Promise(resolve => setTimeout(resolve, 20)));
    return heard.splice(0)
  },
  openTab: async url => (await chrome.tabs.create({ url, active: true })).id,
  openPopup: () => chrome.action.openPopup(),
  /** Any other function of Chrome, by its name after `chrome.`. */
  async api(name, ...how) {
    const [space, work] = name.split('.')
    return (await chrome[space][work](...how)) ?? null
  },
  names: () => ({ functions: Object.keys(chrome.debugger).sort(), reasons: chrome.debugger.DetachReason }),
  /** Runs a text in the world of a page, or of the frame in it that has this path. The page can lie behind others. */
  async inside(tabId, path, code, ...how) {
    const func = async (wanted, text, given) => (location.pathname === wanted ? { value: (await new Function('...args', text)(...given)) ?? null } : null)
    const all = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'MAIN', func, args: [path, code, how] })
    const found = all.find(({ result }) => result)
    if (!found) throw new Error(`There is no frame ${path}`)
    return found.result.value
  },
})
