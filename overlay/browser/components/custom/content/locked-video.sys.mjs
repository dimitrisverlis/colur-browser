/* A film is locked, and its page got the lock from the engine. Firefox shows a sign about that. Here the window
 * only hears it, because on some sites the film may still not play (notes.mjs). */

import { EncryptedMediaParent } from 'resource:///actors/EncryptedMediaParent.sys.mjs'

EncryptedMediaParent.prototype.showPopupNotificationForSuccess = async browser => {
  const window = browser.documentGlobal
  window.dispatchEvent(new window.CustomEvent('LockedVideo', { detail: browser }))
}
