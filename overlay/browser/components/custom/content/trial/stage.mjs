/* The page of a trial that is like any other website: it lives in a process of its own, where films and calls are also at home. It lies beside the films,
 * and only in the version for trials (scripts/trial.mjs). */

import { wait } from './measure.mjs'

const ACTOR = 'CustomTrial'
const { dirsvc, prefs } = Services

/** A test has them somewhere else. */
export const folder = () => prefs.getStringPref('custom.trial.films', '') || PathUtils.join(dirsvc.get('GreD', Ci.nsIFile).path, 'trial')
export const addressOf = name => PathUtils.toFileURI(PathUtils.join(folder(), name))

/** Puts it into `place` and gives back what asks it: stage.play(…), stage.counted() and so on (stage.js). */
export async function openStage(place) {
  try {
    ChromeUtils.registerWindowActor(ACTOR, { child: { esModuleURI: 'resource://custom/actors/TrialChild.sys.mjs' }, matches: ['file:///*'] })
  } catch {
    // The page was only loaded anew.
  }
  const browser = document.createXULElement('browser')
  for (const [name, value] of Object.entries({ type: 'content', remote: 'true', remoteType: 'file', disableglobalhistory: 'true', maychangeremoteness: 'true' })) browser.setAttribute(name, value)
  place.replaceChildren(browser)
  browser.fixupAndLoadURIString(addressOf('stage.html'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })

  const actor = () => browser.browsingContext?.currentWindowGlobal?.getActor(ACTOR)
  const ask = async (name, ...words) => {
    const { value, error } = JSON.parse(await actor().sendQuery(name, JSON.stringify(words)))
    if (error) throw new Error(error)
    return value
  }
  for (let turn = 0; ; turn++) {
    try {
      if (browser.currentURI?.spec.endsWith('stage.html')) {
        await ask('clear')
        break
      }
    } catch {
      // It is still on its way.
    }
    if (turn > 200) throw new Error('The page for the trial did not come')
    await wait(100)
  }
  return new Proxy({ place, decoder: () => actor().sendQuery('decoder') }, { get: (own, name) => (name in own ? own[name] : name === 'then' ? undefined : (...words) => ask(name, ...words)) })
}
