/* Looking after the extensions from the Chrome Web Store that are here. The engine fetches new versions of them once a day,
 * as for all others. Two things need more than that: a new version that wants more than the old one, and one that the store
 * calls bad (webstore-package.sys.mjs). */

import { AddonManager } from 'resource://gre/modules/AddonManager.sys.mjs'
import { WebstorePackage } from './webstore-package.sys.mjs'

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: 'resource:///modules/BrowserWindowTracker.sys.mjs',
  ExtensionData: 'resource://gre/modules/Extension.sys.mjs',
  ExtensionPermissions: 'resource://gre/modules/ExtensionPermissions.sys.mjs',
})

/** The engine calls this when a new version has arrived and before it takes it (AddonManager.updatePromptHandler). By
 * itself it would neither ask about new websites nor give them. */
async function askForMore({ addon, existingAddon, install }) {
  const [before, now] = [existingAddon, addon].map(one => one.installPermissions)
  const more = lazy.ExtensionData.comparePermissions(before, now)
  if (more.origins.length || more.permissions.length) {
    // The window asks (ExtensionsUI), and the new version waits until somebody answers.
    await new Promise((resolve, reject) => Services.obs.notifyObservers({ wrappedJSObject: { addon, existingAddon, install, permissions: more, resolve, reject } }, 'webextension-update-permission-prompt'))
  }
  // Those that it had already can be written in another way now. What the person took away from it stays away.
  const { origins: given } = await lazy.ExtensionPermissions.get(addon.id)
  const allowed = new MatchPatternSet([...given, ...more.origins], { restrictSchemes: false })
  const origins = now.origins.filter(origin => !before.origins.includes(origin) && allowed.subsumesDomain(new MatchPattern(origin, { restrictSchemes: false })))
  await lazy.ExtensionPermissions.add(addon.id, { origins, permissions: [], data_collection: [] })
}

/* ---- What the store has against one that is here. The engine turns it off, and remembers until somebody has seen it. */

const cards = new Map()

/** A card with words from notes.mjs. When it goes, whoever was there has seen it. When its window goes, that says nothing, and
 * the card comes in another one. */
function show(addon, window) {
  const { gNotificationBox: box } = window
  const eventCallback = what => {
    if (what !== 'removed') return
    cards.delete(addon.id)
    addon.blocklistAttentionDismissed = true
  }
  const card = box.appendNotification('webstore-stopped', { label: addon, priority: box.PRIORITY_WARNING_MEDIUM, eventCallback })
  cards.set(addon.id, card)
  const gone = () => {
    if (cards.get(addon.id) !== card) return
    cards.delete(addon.id)
    tell()
  }
  window.addEventListener('unload', gone, { once: true })
}

async function tell() {
  const { addons } = await AddonManager.getBlocklistAttentionInfo()
  const news = addons.filter(({ id }) => WebstorePackage.isStoreId(id))
  for (const [id, card] of cards) if (!news.some(addon => addon.id === id)) card.then(note => note.close())
  // On a Mac there can be no window at all. Then it is said at the next start.
  const window = lazy.BrowserWindowTracker.getTopWindow({ allowFromInactiveWorkspace: true })
  if (window) for (const addon of news) if (!cards.has(addon.id)) show(addon, window)
}

AddonManager.addManagerListener({ onBlocklistAttentionUpdated: tell })
AddonManager.addAddonListener({ onUninstalled: ({ id }) => WebstorePackage.forget(id) })
tell()

export const WebstoreCare = { askForMore }
