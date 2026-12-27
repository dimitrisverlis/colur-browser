/* The page on which somebody gives this browser a permission at Google, Microsoft or Dropbox. It opens in a tab of its own, where they see whose page
 * it is, and closes when the answer is here. */

import { language } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { keepOut: 'resource://custom/driving/closed.sys.mjs' })

const WORDS = {
  el: ['Έτοιμο', 'Μπορείτε να κλείσετε αυτή τη σελίδα και να γυρίσετε στον browser σας.'],
  en: ['Done', 'You can close this page and go back to your browser.'],
}

/** What stands on the page to which they are led in the end. In another browser it stays open. */
export function lastPage() {
  const [title, hint] = WORDS[language]
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>${title}</title>
<style>body { margin: 0; min-height: 100vh; display: grid; place-content: center; text-align: center; font: 17px/1.5 "Segoe UI", system-ui, sans-serif } h1 { margin: 0 0 8px; font-size: 28px }</style>
<div><h1>${title}</h1><p>${hint}</p></div></html>`
}

/** Opens it here. What it leads to in the end holds a key, so nothing of that tab goes into the history. `hear` gets each address to which it goes,
 * and `isOver` (an AbortController) ends when somebody closes it. Gives back what closes it. */
export function openPermission(address, isOver, hear = () => {}) {
  let tab = gBrowser.addTrustedTab('about:blank')
  const { linkedBrowser: browser } = tab
  const keepQuiet = ({ linkedBrowser }) => {
    linkedBrowser.setAttribute('disableglobalhistory', 'true')
    linkedBrowser.browsingContext.useGlobalHistory = false
  }
  keepQuiet(tab)
  lazy.keepOut(browser)
  gBrowser.selectedTab = tab
  const listener = {
    onLocationChange(one, progress, _request, uri) {
      if (one === browser && progress.isTopLevel) hear(uri)
    },
  }
  gBrowser.addTabsProgressListener(listener)
  // Whoever closes it does not want to go on. But it can also go on in another window of the browser, and there it is another page for
  // the engine.
  function closed({ detail }) {
    if (!detail.adoptedBy) return isOver.abort()
    tab = detail.adoptedBy
    tab.addEventListener('TabClose', closed)
    // With a whole window it goes without another word.
    tab.documentGlobal.addEventListener('unload', () => isOver.abort(), { signal: isOver.signal })
    setTimeout(() => tab.isConnected && keepQuiet(tab))
  }
  tab.addEventListener('TabClose', closed)
  browser.fixupAndLoadURIString(address, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) })
  browser.focus()
  return () => {
    gBrowser.removeTabsProgressListener(listener)
    tab.removeEventListener('TabClose', closed)
    // Nor does it lie among the pages that were just closed.
    if (tab.isConnected) tab.documentGlobal.gBrowser.removeTab(tab, { skipSessionStore: true })
  }
}
