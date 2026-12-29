/* The page of a trial that is like any other website: it opens in a tab, where films and calls are at home too. It lies beside the films, and only in the version
 * for trials (scripts/trial.mjs). */

import { wait } from './measure.mjs'

const ACTOR = 'CustomTrial'
/** On a slow computer it takes a while. */
const PATIENCE = 30_000
const { dirsvc, prefs } = Services

/** A test has them somewhere else. */
const folder = () => prefs.getStringPref('custom.trial.films', '') || PathUtils.join(dirsvc.get('GreD', Ci.nsIFile).path, 'trial')
export const addressOf = name => PathUtils.toFileURI(PathUtils.join(folder(), name))

/** Opens it in front of everything and gives back what asks it: stage.play(…), stage.counted() and so on (stage.js). */
export async function openStage(window) {
  try {
    ChromeUtils.registerWindowActor(ACTOR, { child: { esModuleURI: 'resource://custom/actors/TrialChild.sys.mjs' }, matches: ['file:///*'] })
  } catch {
    // The page was only loaded anew.
  }
  const { gBrowser } = window
  const back = gBrowser.selectedTab
  const tab = gBrowser.addTrustedTab(addressOf('stage.html'))
  gBrowser.selectedTab = tab
  const { linkedBrowser: browser } = tab

  const actor = () => browser.browsingContext.currentWindowGlobal.getActor(ACTOR)
  const ask = async (name, ...words) => {
    const { value, error } = JSON.parse(await actor().sendQuery(name, JSON.stringify(words)))
    if (error) throw new Error(error)
    return value
  }
  const leave = () => {
    gBrowser.selectedTab = back
    gBrowser.removeTab(tab, { animate: false })
  }
  for (const end = Date.now() + PATIENCE; ; await wait(200)) {
    try {
      await ask('clear')
      break
    } catch {
      // It is still on its way.
    }
    if (Date.now() < end) continue
    leave()
    throw new Error('The page for the trial did not come')
  }
  const own = { browser, decoder: () => actor().sendQuery('decoder'), leave }
  return new Proxy(own, { get: (_own, name) => own[name] ?? (name === 'then' ? undefined : (...words) => ask(name, ...words)) })
}
