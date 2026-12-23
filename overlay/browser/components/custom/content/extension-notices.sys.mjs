/* What the engine has to say about extensions: one was added, one changed something, one asks for more than
 * before. It has panels of its own for this. Here it only tells the window, which says it in our way
 * (addons-button.mjs). These parts of the engine are the same for all windows, so this happens once. */

import { AddonManager } from 'resource://gre/modules/AddonManager.sys.mjs'
import { ExtensionControlledPopup } from 'resource:///modules/ExtensionControlledPopup.sys.mjs'
import { ExtensionSettingsStore } from 'resource://gre/modules/ExtensionSettingsStore.sys.mjs'
import { ExtensionsUI } from 'resource:///modules/ExtensionsUI.sys.mjs'
import { setTimeout } from 'resource://gre/modules/Timer.sys.mjs'

const tell = (window, name, detail) => window.dispatchEvent(new window.CustomEvent(name, { detail }))

/** It begins to run a moment after it was added, and only then it has its button. */
async function started({ id }) {
  for (let tries = 0; tries < 60 && !WebExtensionPolicy.getByID(id); tries++) await new Promise(resolve => setTimeout(resolve, 50))
  await WebExtensionPolicy.getByID(id)?.readyPromise
}

ExtensionsUI.showInstallNotification = async (browser, addon) => {
  await started(addon)
  tell(browser.documentGlobal.browsingContext.topChromeWindow, 'ExtensionAdded', { addon })
}

// It would open Firefox's page about extensions first, and ask there.
ExtensionsUI.showAddonsManager = ({ selectedBrowser }, ...question) => ExtensionsUI.showPermissionsPrompt(selectedBrowser, ...question)

ExtensionControlledPopup.prototype.open = async function (window = this.topWindow, id) {
  await ExtensionSettingsStore.initialize()
  this.removeObserver()
  const by = id ?? ExtensionSettingsStore.getSetting(this.settingType, this.settingKey)?.id
  if (!by || this.userHasConfirmed(by) || !WebExtensionPolicy.getByID(by)?.canAccessWindow(window)) return
  // Somebody has to be there to read it.
  try {
    await this._ensureWindowReady(window)
  } catch {
    return
  }
  // Several calls may have waited for that together.
  if (this.userHasConfirmed(by)) return
  // Said once. After that it is as the person left it.
  await this.setConfirmation(by)
  const addon = await AddonManager.getAddonByID(by)
  if (!addon) return
  tell(window, 'ExtensionChanged', {
    name: addon.name,
    // "extension-new-tab-notification" is about new pages, and so on.
    what: this.popupnotificationId.replace(/^extension-|-notification$/g, ''),
    turnOff: async () => {
      // The engine puts an ordinary page in place of the one in front. That is right for the extension's own page. In
      // any other one something may have been written meanwhile.
      if (window.gBrowser.contentPrincipal.addonId === by) await this.beforeDisableAddon?.(this, window)
      await addon.disable()
    },
  })
}
