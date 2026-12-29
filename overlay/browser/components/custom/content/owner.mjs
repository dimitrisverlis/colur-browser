/* Windows asks who is sitting here: before a password is shown, and before something that only its owner may do. */

import { brand, text } from './texts.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, { LoginHelper: 'resource://gre/modules/LoginHelper.sys.mjs' })

const ASK_AGAIN = 5 * 60 * 1000
let trustedUntil = 0

/** Resolves with whether it is their owner. `anew` asks also when they have shown it a moment ago: somebody else can have sat down since. */
export async function isOwner(sentence = text.whoAreYou, { anew = false } = {}) {
  // The engine switches this question off in every new profile (BrowserGlue.sys.mjs).
  lazy.LoginHelper.setOSAuthEnabled(true)
  const { isAuthorized } = await lazy.LoginHelper.requestReauth(gBrowser.selectedBrowser, anew ? 0 : trustedUntil, sentence, brand, 'copy_logins')
  if (isAuthorized) trustedUntil = Date.now() + ASK_AGAIN
  return isAuthorized
}
