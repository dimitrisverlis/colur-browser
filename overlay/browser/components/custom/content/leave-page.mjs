/* The way out of a page that frightens somebody or does not let go: full screen with a telephone number, one
 * message after the other, a loud voice. It is gone at once, without a last question, and the person is home. */

import { goHome } from './home.mjs'
import { text } from './texts.mjs'
import { say } from './toast.mjs'

export function leavePage(tab = gBrowser.selectedTab) {
  goHome()
  gBrowser.removeTab(tab, { animate: false, skipPermitUnload: true })
  say(text.left, { picture: 'log-out' })
}
